import { describe, expect, it } from "vitest";
import {
  buildCompanyEmailContext,
  isReservedInboxPrefix,
  normalizeCompanyInboxInput,
  RESERVED_INBOX_LOCAL_PARTS,
} from "@/lib/email/company-email";
import { companyFromDomain, inboxPrefixOf, resolveCompanySenderEmail } from "@/lib/email/format-from";

const adm = {
  name: "Adm Klirbuild",
  email: "owner@gmail.com",
  emailFrom: "owner@gmail.com",
  inboxEmail: "adm-klirbuild@inbox.klirline.ca",
  emailSenderName: "klirline",
};
const koba = {
  name: "Koba",
  email: "koba@gmail.com",
  emailFrom: "koba@gmail.com",
  inboxEmail: "koba@gmail.com",
  emailSenderName: "Koba",
};
const ENV = { EMAIL_FROM: "KlirBuild <billing@klirline.ca>" };

describe("companyFromDomain", () => {
  it("absent → klirline.ca par défaut", () => {
    expect(companyFromDomain({})).toBe("klirline.ca");
    expect(companyFromDomain({ COMPANY_FROM_DOMAIN: "  " })).toBe("klirline.ca");
  });
  it("valeur explicite / désactivation / invalide", () => {
    expect(companyFromDomain({ COMPANY_FROM_DOMAIN: "@Inbox.Klirline.CA" })).toBe("inbox.klirline.ca");
    expect(companyFromDomain({ COMPANY_FROM_DOMAIN: "off" })).toBeNull();
    expect(companyFromDomain({ COMPANY_FROM_DOMAIN: "pas un domaine" })).toBe("klirline.ca");
  });
});

describe("inboxPrefixOf / resolveCompanySenderEmail", () => {
  it("extrait le préfixe d'une adresse générée", () => {
    expect(inboxPrefixOf("Adm-Klirbuild@inbox.klirline.ca", "inbox.klirline.ca")).toBe("adm-klirbuild");
    expect(inboxPrefixOf("koba@gmail.com", "inbox.klirline.ca")).toBeNull();
    expect(inboxPrefixOf(null, "inbox.klirline.ca")).toBeNull();
  });
  it("From = prefixe@klirline.ca par défaut", () => {
    expect(resolveCompanySenderEmail(adm.inboxEmail, ENV)).toBe("adm-klirbuild@klirline.ca");
    expect(resolveCompanySenderEmail(adm.inboxEmail, { ...ENV, COMPANY_FROM_DOMAIN: "inbox.klirline.ca" })).toBe(
      "adm-klirbuild@inbox.klirline.ca"
    );
  });
  it("repli si adresse non générée, préfixe réservé, invalide ou désactivé", () => {
    expect(resolveCompanySenderEmail(koba.inboxEmail, ENV)).toBeNull();
    expect(resolveCompanySenderEmail("", ENV)).toBeNull();
    expect(resolveCompanySenderEmail("contact@inbox.klirline.ca", ENV, isReservedInboxPrefix)).toBeNull();
    expect(resolveCompanySenderEmail("billing@inbox.klirline.ca", ENV, isReservedInboxPrefix)).toBeNull();
    expect(resolveCompanySenderEmail(adm.inboxEmail, { ...ENV, COMPANY_FROM_DOMAIN: "off" })).toBeNull();
  });
});

describe("préfixes réservés", () => {
  const expected = [
    "contact", "support", "ceo", "info", "promotion", "philippedavensonazor", "billing",
    "noreply", "no-reply", "admin", "postmaster", "abuse", "hostmaster", "webmaster",
    "security", "privacy", "legal", "sales", "hello", "team", "mail", "root", "dmarc",
    "send", "bounce",
  ];
  it("liste complète", () => {
    for (const p of expected) expect(RESERVED_INBOX_LOCAL_PARTS.has(p)).toBe(true);
  });
  it("refusés à l'enregistrement avec un message clair", () => {
    for (const p of expected) {
      const r = normalizeCompanyInboxInput(p);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("réservé");
    }
    expect(normalizeCompanyInboxInput("Contact@inbox.klirline.ca").ok).toBe(false);
    expect(normalizeCompanyInboxInput("adm-klirbuild").ok).toBe(true);
  });
});

describe("buildCompanyEmailContext", () => {
  it("Adm Klirbuild : From prefixe@klirline.ca, Reply-To et journal = prefixe@inbox", () => {
    const ctx = buildCompanyEmailContext("c1", adm, ENV);
    expect(ctx.displayFrom).toBe("klirline <adm-klirbuild@klirline.ca>");
    expect(ctx.replyTo).toBe("adm-klirbuild@inbox.klirline.ca");
    expect(ctx.logicalFrom).toBe("adm-klirbuild@inbox.klirline.ca");
    expect(ctx.usesCompanyAddress).toBe(true);
  });
  it("Koba : pas d'adresse générée → expéditeur plateforme", () => {
    const ctx = buildCompanyEmailContext("c2", koba, ENV);
    expect(ctx.displayFrom).toBe("Koba <billing@klirline.ca>");
    expect(ctx.replyTo).toBe("koba@gmail.com");
    expect(ctx.usesCompanyAddress).toBe(false);
  });
  it("préfixe réservé stocké en base → repli EMAIL_FROM", () => {
    const ctx = buildCompanyEmailContext("c3", { ...adm, inboxEmail: "support@inbox.klirline.ca" }, ENV);
    expect(ctx.displayFrom).toBe("klirline <billing@klirline.ca>");
    expect(ctx.replyTo).toBe("support@inbox.klirline.ca");
  });
  it("COMPANY_FROM_DOMAIN=off → comportement plateforme", () => {
    const ctx = buildCompanyEmailContext("c1", adm, { ...ENV, COMPANY_FROM_DOMAIN: "off" });
    expect(ctx.displayFrom).toBe("klirline <billing@klirline.ca>");
    expect(ctx.replyTo).toBe("adm-klirbuild@inbox.klirline.ca");
  });
  it("nom avec accents / virgule cité", () => {
    const ctx = buildCompanyEmailContext("c4", { ...adm, emailSenderName: "Rénovations Dupont, Fils" }, ENV);
    expect(ctx.displayFrom).toBe('"Rénovations Dupont, Fils" <adm-klirbuild@klirline.ca>');
  });
});
