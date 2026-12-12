import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth-service", () => ({
  hasDatabase: () => false,
}));

vi.mock("@/lib/db", () => ({
  prisma: {},
}));

import { sendEmail } from "@/lib/email/email-service";

describe("sendEmail attachments", () => {
  const originalKey = process.env.RESEND_API_KEY;

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ id: "email_1" }),
      }))
    );
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalKey;
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("envoie le PDF en base64 à Resend", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const content = Buffer.from("%PDF-1.4 payslip").toString("base64");
    const result = await sendEmail({
      companyId: "co_1",
      to: "sam@example.com",
      subject: "Fiche de paie",
      html: "<p>Bonjour</p>",
      text: "Bonjour",
      attachments: [
        {
          filename: "fiche-paie-sam.pdf",
          content,
          contentType: "application/pdf",
        },
      ],
    });

    expect(result).toMatchObject({ providerId: "email_1", delivered: true });
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1];
    const body = JSON.parse(String(init && "body" in init ? init.body : "{}"));
    expect(body.attachments).toEqual([
      {
        filename: "fiche-paie-sam.pdf",
        content,
        content_type: "application/pdf",
      },
    ]);
    expect(body.to).toEqual(["sam@example.com"]);
  });

  it("n'ajoute pas de pièce jointe quand aucune n'est fournie", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    await sendEmail({
      companyId: "co_1",
      to: "sam@example.com",
      subject: "Note",
      html: "<p>Note</p>",
    });
    const init = vi.mocked(fetch).mock.calls[0]?.[1];
    const body = JSON.parse(String(init && "body" in init ? init.body : "{}"));
    expect(body.attachments).toBeUndefined();
  });

  it("refuse une pièce jointe qui n'est pas du base64", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const result = await sendEmail({
      companyId: "co_1",
      to: "sam@example.com",
      subject: "Fiche",
      html: "<p>x</p>",
      attachments: [{ filename: "a.pdf", content: "<script>", contentType: "application/pdf" }],
    });
    expect(result).toEqual({ error: "Pièce jointe invalide." });
    expect(fetch).not.toHaveBeenCalled();
  });
});
