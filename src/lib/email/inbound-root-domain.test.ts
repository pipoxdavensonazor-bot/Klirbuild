import { describe, expect, it } from "vitest";
import { isReservedInboxPrefix } from "@/lib/email/company-email";
import { companyInboxCandidates, pickCompanyRecipient } from "@/lib/email/inbound-thread";

const IN = "inbox.klirline.ca";
const FROM = "klirline.ca";

describe("companyInboxCandidates", () => {
  it("prefixe@inbox → inchangé", () => {
    expect(companyInboxCandidates(["adm-klirbuild@inbox.klirline.ca"], IN, FROM, isReservedInboxPrefix)).toEqual([
      "adm-klirbuild@inbox.klirline.ca",
    ]);
  });
  it("prefixe@klirline.ca → prefixe@inbox.klirline.ca", () => {
    expect(companyInboxCandidates(["Adm-Klirbuild@Klirline.ca"], IN, FROM, isReservedInboxPrefix)).toEqual([
      "adm-klirbuild@inbox.klirline.ca",
    ]);
  });
  it("priorité à l'adresse inbox, sans doublon", () => {
    expect(
      companyInboxCandidates(
        ["klirbuild@estabronae.resend.app", "adm-klirbuild@klirline.ca", "adm-klirbuild@inbox.klirline.ca"],
        IN, FROM, isReservedInboxPrefix
      )
    ).toEqual(["adm-klirbuild@inbox.klirline.ca"]);
  });
  it("préfixes réservés sur klirline.ca ignorés", () => {
    for (const p of ["contact", "support", "billing", "ceo", "info", "noreply"]) {
      expect(companyInboxCandidates([`${p}@klirline.ca`], IN, FROM, isReservedInboxPrefix)).toEqual([]);
    }
  });
  it("domaine d'envoi désactivé ou autre domaine → pas de correspondance racine", () => {
    expect(companyInboxCandidates(["adm-klirbuild@klirline.ca"], IN, null, isReservedInboxPrefix)).toEqual([]);
    expect(companyInboxCandidates(["adm-klirbuild@example.com"], IN, FROM, isReservedInboxPrefix)).toEqual([]);
  });
});

describe("pickCompanyRecipient", () => {
  it("garde l'adresse inbox si présente", () => {
    expect(
      pickCompanyRecipient([["adm-klirbuild@inbox.klirline.ca", "adm-klirbuild@klirline.ca"]], IN, FROM, isReservedInboxPrefix)
    ).toBe("adm-klirbuild@inbox.klirline.ca");
  });
  it("sinon l'adresse d'origine sur klirline.ca", () => {
    expect(
      pickCompanyRecipient(
        [["klirbuild@estabronae.resend.app", "adm-klirbuild@klirline.ca"], "Adm <adm-klirbuild@klirline.ca>"],
        IN, FROM, isReservedInboxPrefix
      )
    ).toBe("adm-klirbuild@klirline.ca");
  });
  it("ignore le relais et les préfixes réservés", () => {
    expect(pickCompanyRecipient(["klirbuild@estabronae.resend.app"], IN, FROM, isReservedInboxPrefix)).toBeNull();
    expect(pickCompanyRecipient(["contact@klirline.ca"], IN, FROM, isReservedInboxPrefix)).toBeNull();
  });
});
