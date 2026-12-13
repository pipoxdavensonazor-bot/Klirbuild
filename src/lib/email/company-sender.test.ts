import { describe, expect, it } from "vitest";
import { buildCompanyEmailContext } from "@/lib/email/company-email";
import { companyFromDomain, resolveCompanySenderEmail } from "@/lib/email/format-from";

const company = {
  name: "Adm Klirbuild",
  email: "owner@gmail.com",
  emailFrom: "owner@gmail.com",
  inboxEmail: "adm-klirbuild@inbox.klirline.ca",
  emailSenderName: "klirline",
};
const ON = { COMPANY_FROM_DOMAIN: "inbox.klirline.ca", EMAIL_FROM: "KlirBuild <billing@klirline.ca>" };
const OFF = { EMAIL_FROM: "KlirBuild <billing@klirline.ca>" };

describe("companyFromDomain", () => {
  it("absent / invalide → null", () => {
    expect(companyFromDomain({})).toBeNull();
    expect(companyFromDomain({ COMPANY_FROM_DOMAIN: "  " })).toBeNull();
    expect(companyFromDomain({ COMPANY_FROM_DOMAIN: "pas un domaine" })).toBeNull();
  });
  it("normalise", () => {
    expect(companyFromDomain({ COMPANY_FROM_DOMAIN: " @Inbox.Klirline.CA " })).toBe("inbox.klirline.ca");
  });
});

describe("resolveCompanySenderEmail", () => {
  it("adresse générée sur le domaine activé", () => {
    expect(resolveCompanySenderEmail("Adm-Klirbuild@inbox.klirline.ca", ON)).toBe("adm-klirbuild@inbox.klirline.ca");
  });
  it("refuse autre domaine, vide, invalide ou désactivé", () => {
    expect(resolveCompanySenderEmail("owner@gmail.com", ON)).toBeNull();
    expect(resolveCompanySenderEmail("", ON)).toBeNull();
    expect(resolveCompanySenderEmail(null, ON)).toBeNull();
    expect(resolveCompanySenderEmail("a b@inbox.klirline.ca", ON)).toBeNull();
    expect(resolveCompanySenderEmail("adm-klirbuild@inbox.klirline.ca", OFF)).toBeNull();
  });
});

describe("buildCompanyEmailContext", () => {
  it("COMPANY_FROM_DOMAIN actif : From = adresse générée, Reply-To identique", () => {
    const ctx = buildCompanyEmailContext("c1", company, ON);
    expect(ctx.displayFrom).toBe("klirline <adm-klirbuild@inbox.klirline.ca>");
    expect(ctx.replyTo).toBe("adm-klirbuild@inbox.klirline.ca");
    expect(ctx.senderEmail).toBe("adm-klirbuild@inbox.klirline.ca");
    expect(ctx.logicalFrom).toBe("adm-klirbuild@inbox.klirline.ca");
    expect(ctx.usesCompanyAddress).toBe(true);
  });
  it("désactivé : repli sur l'expéditeur plateforme (comportement actuel)", () => {
    const ctx = buildCompanyEmailContext("c1", company, OFF);
    expect(ctx.displayFrom).toBe("klirline <billing@klirline.ca>");
    expect(ctx.replyTo).toBe("adm-klirbuild@inbox.klirline.ca");
    expect(ctx.usesCompanyAddress).toBe(false);
  });
  it("entreprise sans adresse générée : repli plateforme même si actif", () => {
    const ctx = buildCompanyEmailContext("c2", { ...company, name: "Koba", emailSenderName: "Koba", inboxEmail: "koba@gmail.com" }, ON);
    expect(ctx.displayFrom).toBe("Koba <billing@klirline.ca>");
    expect(ctx.replyTo).toBe("koba@gmail.com");
  });
  it("nom avec accents / virgule cité", () => {
    const ctx = buildCompanyEmailContext("c3", { ...company, emailSenderName: "Rénovations Dupont, Fils" }, ON);
    expect(ctx.displayFrom).toBe('"Rénovations Dupont, Fils" <adm-klirbuild@inbox.klirline.ca>');
  });
});
