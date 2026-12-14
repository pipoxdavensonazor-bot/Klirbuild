import { describe, expect, it } from "vitest";
import {
  buildThreadHeaders,
  normalizeMessageId,
  quoteOriginalText,
  replyHtml,
  replyRecipient,
  replySubject,
  threadOf,
} from "@/lib/email/reply";

describe("replySubject", () => {
  it("ajoute Re: une seule fois", () => {
    expect(replySubject("Soumission S-001")).toBe("Re: Soumission S-001");
    expect(replySubject("Re: Soumission S-001")).toBe("Re: Soumission S-001");
    expect(replySubject("RE: re: Soumission S-001")).toBe("Re: Soumission S-001");
    expect(replySubject("TR: Re[2]: Devis")).toBe("Re: Devis");
    expect(replySubject("")).toBe("Re: (sans objet)");
    expect(replySubject(undefined)).toBe("Re: (sans objet)");
  });
});

describe("replyRecipient", () => {
  const own = ["adm-klirbuild@inbox.klirline.ca", "billing@klirline.ca"];
  it("utilise le Reply-To valide de l'expéditeur", () => {
    expect(replyRecipient({ fromEmail: "Pip <a@hotmail.com>", replyTo: ["Client <reponse@x.ca>"], ownAddresses: own })).toBe("reponse@x.ca");
  });
  it("sinon l'adresse From", () => {
    expect(replyRecipient({ fromEmail: "Pip <A@Hotmail.com>", replyTo: [], ownAddresses: own })).toBe("a@hotmail.com");
    expect(replyRecipient({ fromEmail: "a@hotmail.com", replyTo: "pas valide", ownAddresses: own })).toBe("a@hotmail.com");
  });
  it("jamais une adresse de l'entreprise ni système (boucle)", () => {
    expect(replyRecipient({ fromEmail: "x@y.ca", replyTo: ["adm-klirbuild@inbox.klirline.ca"], ownAddresses: own })).toBe("x@y.ca");
    expect(replyRecipient({ fromEmail: "billing@klirline.ca", ownAddresses: own })).toBeNull();
    expect(replyRecipient({ fromEmail: "mailer-daemon@x.com" })).toBeNull();
    expect(replyRecipient({ fromEmail: "noreply@x.com" })).toBeNull();
    expect(replyRecipient({ fromEmail: "n'importe quoi" })).toBeNull();
  });
});

describe("quoteOriginalText / replyHtml", () => {
  it("cite l'original avec « > »", () => {
    const q = quoteOriginalText({ fromEmail: "a@x.ca", date: "2026-12-14T00:43:00Z", bodyText: "Bonjour\n\nMerci" });
    expect(q).toContain("a@x.ca a écrit :");
    expect(q).toContain("> Bonjour\n>\n> Merci");
  });
  it("échappe le HTML et regroupe les citations", () => {
    const html = replyHtml("Salut <b>x</b>\n\nLe 1er, a@x.ca a écrit :\n> ligne <script>\n> deux");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("<blockquote");
    expect(html.match(/<blockquote/g)).toHaveLength(1);
    expect(html).toContain("ligne &lt;script&gt;<br/>deux");
  });
});

describe("en-têtes de fil", () => {
  it("normalizeMessageId", () => {
    expect(normalizeMessageId("abc@mail.x.com")).toBe("<abc@mail.x.com>");
    expect(normalizeMessageId("<abc@mail.x.com>")).toBe("<abc@mail.x.com>");
    expect(normalizeMessageId("abc")).toBeNull();
    expect(normalizeMessageId("<a@b>\r\nBcc: x@y.z")).toBeNull();
    expect(normalizeMessageId(null)).toBeNull();
  });
  it("In-Reply-To et References", () => {
    expect(buildThreadHeaders("<2@x.ca>", "<0@x.ca> <1@x.ca>")).toEqual({
      "In-Reply-To": "<2@x.ca>",
      References: "<0@x.ca> <1@x.ca> <2@x.ca>",
    });
    expect(buildThreadHeaders("2@x.ca")).toEqual({ "In-Reply-To": "<2@x.ca>", References: "<2@x.ca>" });
  });
  it("pas d'en-têtes sans Message-ID valide ; références invalides ignorées", () => {
    expect(buildThreadHeaders(undefined)).toBeUndefined();
    expect(buildThreadHeaders("nope")).toBeUndefined();
    expect(buildThreadHeaders("<2@x.ca>", "garbage <1@x.ca>")?.References).toBe("<1@x.ca> <2@x.ca>");
  });
});

describe("threadOf", () => {
  const mk = (id: string, direction: string, from: string, to: string, subject: string, at: string) => ({
    id, direction, fromEmail: from, toEmail: to, subject, createdAt: at,
  });
  const emails = [
    mk("3", "inbound", "Pip <p@x.ca>", "adm@inbox.klirline.ca", "Re: Soumission", "2026-12-14T01:00:00Z"),
    mk("1", "outbound", "adm@inbox.klirline.ca", "p@x.ca", "Soumission", "2026-12-14T00:00:00Z"),
    mk("2", "inbound", "autre@x.ca", "adm@inbox.klirline.ca", "Soumission", "2026-12-14T00:30:00Z"),
    mk("4", "inbound", "p@x.ca", "adm@inbox.klirline.ca", "Autre sujet", "2026-12-14T02:00:00Z"),
  ];
  it("regroupe la conversation, du plus ancien au plus récent", () => {
    expect(threadOf(emails, emails[0]).map((m) => m.id)).toEqual(["1", "3"]);
  });
});
