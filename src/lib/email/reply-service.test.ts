import { beforeEach, describe, expect, it, vi } from "vitest";

const emailMessage = { findFirst: vi.fn() };
vi.mock("@/lib/db", () => ({ prisma: { emailMessage } }));
vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));

const sendEmail = vi.fn();
const logEmail = vi.fn();
vi.mock("@/lib/email/email-service", () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
  logEmail: (...a: unknown[]) => logEmail(...a),
}));

vi.mock("@/lib/email/company-email", () => ({
  getCompanyEmailContext: async () => ({
    inboxEmail: "adm-klirbuild@inbox.klirline.ca",
    replyTo: "adm-klirbuild@inbox.klirline.ca",
    senderEmail: "adm-klirbuild@klirline.ca",
    platformFrom: "billing@klirline.ca",
    logicalFrom: "adm-klirbuild@inbox.klirline.ca",
    displayFrom: "klirline <adm-klirbuild@klirline.ca>",
  }),
}));

const { prepareReply, replyToEmail } = await import("@/lib/email/reply-service");

const original = {
  id: "em1",
  companyId: "co_1",
  fromEmail: "Pip <pip@hotmail.com>",
  toEmail: "adm-klirbuild@inbox.klirline.ca",
  subject: "Re: Soumission S-1",
  bodyText: "Bonjour\nMerci",
  bodyHtml: null,
  clientId: "cl1",
  quoteId: "q1",
  invoiceId: null,
  providerId: "prov_1",
  createdAt: new Date("2026-12-14T00:43:00Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_API_KEY = "re_test";
  emailMessage.findFirst.mockResolvedValue(original);
  sendEmail.mockResolvedValue({ providerId: "out_1", delivered: true });
  logEmail.mockImplementation(async (r: unknown) => ({ id: "new", ...(r as object) }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(
        JSON.stringify({ message_id: "<mid-1@mail.hotmail.com>", reply_to: [], headers: { references: "<r0@x.com>" } }),
        { status: 200 }
      )
    )
  );
});

describe("isolation par entreprise", () => {
  it("la recherche est toujours filtrée par companyId et direction inbound", async () => {
    await prepareReply("co_1", "em1");
    expect(emailMessage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "em1", companyId: "co_1", direction: "inbound" } })
    );
  });
  it("message d'une autre entreprise → introuvable, rien n'est envoyé", async () => {
    emailMessage.findFirst.mockResolvedValue(null);
    const r = await replyToEmail({ companyId: "co_2", emailId: "em1", body: "Salut" });
    expect(r).toMatchObject({ error: "Message introuvable.", notFound: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(logEmail).not.toHaveBeenCalled();
  });
});

describe("prepareReply", () => {
  it("préremplit destinataire, objet sans double Re: et citation", async () => {
    const r = await prepareReply("co_1", "em1");
    expect(r).toMatchObject({ to: "pip@hotmail.com", subject: "Re: Soumission S-1" });
    expect((r as { body: string }).body).toContain("> Bonjour");
  });
});

describe("replyToEmail", () => {
  it("envoie via le chemin entreprise avec en-têtes de fil et journalise le lien", async () => {
    const r = await replyToEmail({ companyId: "co_1", emailId: "em1", body: "Merci !\n\n> Bonjour" });
    expect(r).toMatchObject({ ok: true, to: "pip@hotmail.com", subject: "Re: Soumission S-1", threaded: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "co_1",
        to: "pip@hotmail.com",
        headers: { "In-Reply-To": "<mid-1@mail.hotmail.com>", References: "<r0@x.com> <mid-1@mail.hotmail.com>" },
      })
    );
    expect(logEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "co_1",
        direction: "outbound",
        toEmail: "pip@hotmail.com",
        clientId: "cl1",
        quoteId: "q1",
        fromEmail: "adm-klirbuild@inbox.klirline.ca",
      })
    );
  });
  it("sans Message-ID : envoi sans en-têtes de fil", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    await replyToEmail({ companyId: "co_1", emailId: "em1", body: "Merci" });
    expect(sendEmail.mock.calls[0][0].headers).toBeUndefined();
  });
  it("Reply-To de l'expéditeur prioritaire", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ reply_to: ["Bureau <bureau@client.ca>"] }), { status: 200 })));
    const r = await replyToEmail({ companyId: "co_1", emailId: "em1", body: "Merci" });
    expect(r).toMatchObject({ to: "bureau@client.ca" });
  });
  it("refuse un message vide ou trop long et propage l'erreur d'envoi", async () => {
    expect(await replyToEmail({ companyId: "co_1", emailId: "em1", body: "   " })).toMatchObject({ error: "Message requis." });
    expect(await replyToEmail({ companyId: "co_1", emailId: "em1", body: "x".repeat(20_001) })).toMatchObject({ error: "Message trop long." });
    sendEmail.mockResolvedValue({ error: "Resend a refusé" });
    expect(await replyToEmail({ companyId: "co_1", emailId: "em1", body: "ok" })).toMatchObject({ error: "Resend a refusé" });
    expect(logEmail).not.toHaveBeenCalled();
  });
});
