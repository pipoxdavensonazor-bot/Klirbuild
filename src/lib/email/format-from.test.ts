import { describe, expect, it } from "vitest";
import {
  buildFromHeader,
  buildInboxAddress,
  DEFAULT_PLATFORM_FROM_EMAIL,
  firstValidEmail,
  formatDisplayName,
  isValidEmailAddress,
  parseMailbox,
  resolvePlatformFromEmail,
  resolvePlatformFromName,
  sanitizeDisplayName,
} from "@/lib/email/format-from";
import { buildDisplayFrom } from "@/lib/email/company-email";

/** Format accepté par Resend : `email` ou `Nom <email>` avec un seul chevron. */
function expectResendValid(from: string) {
  expect(from).not.toMatch(/undefined|null/i);
  expect(from).not.toMatch(/[\r\n]/);
  const bare = from.match(/^[^<>]*<([^<>]+)>$/)?.[1] ?? from;
  expect(isValidEmailAddress(bare)).toBe(true);
}

describe("isValidEmailAddress", () => {
  it("accepte / refuse", () => {
    expect(isValidEmailAddress("a@b.ca")).toBe(true);
    expect(isValidEmailAddress("adm-klirbuild@inbox.klirline.ca")).toBe(true);
    expect(isValidEmailAddress("")).toBe(false);
    expect(isValidEmailAddress(undefined)).toBe(false);
    expect(isValidEmailAddress("a b@c.ca")).toBe(false);
    expect(isValidEmailAddress("KlirBuild <a@b.ca>")).toBe(false);
    expect(isValidEmailAddress("a@b")).toBe(false);
  });
});

describe("parseMailbox", () => {
  it("adresse simple", () => {
    expect(parseMailbox(" billing@klirline.ca ")).toEqual({ email: "billing@klirline.ca" });
  });
  it("« Nom <email> » (EMAIL_FROM déjà formaté)", () => {
    expect(parseMailbox("KlirBuild <billing@klirline.ca>")).toEqual({
      name: "KlirBuild",
      email: "billing@klirline.ca",
    });
  });
  it("valeur entre guillemets (secret mal saisi)", () => {
    expect(parseMailbox('"KlirBuild <billing@klirline.ca>"')).toEqual({
      name: "KlirBuild",
      email: "billing@klirline.ca",
    });
    expect(parseMailbox("<billing@klirline.ca>")).toEqual({ email: "billing@klirline.ca" });
  });
  it("valeurs invalides", () => {
    expect(parseMailbox("")).toBeNull();
    expect(parseMailbox(undefined)).toBeNull();
    expect(parseMailbox("undefined")).toBeNull();
    expect(parseMailbox("pas une adresse")).toBeNull();
    expect(parseMailbox("Nom <>")).toBeNull();
  });
});

describe("sanitizeDisplayName / formatDisplayName", () => {
  it("retire <>\" et retours ligne, réduit les espaces", () => {
    expect(sanitizeDisplayName('  A <b> "C"\r\n  D  ')).toBe("A b C D");
    expect(sanitizeDisplayName("")).toBe("");
    expect(sanitizeDisplayName(null)).toBe("");
  });
  it("laisse tel quel un nom simple, cite sinon", () => {
    expect(formatDisplayName("Koba")).toBe("Koba");
    expect(formatDisplayName("Dupont, Fils")).toBe('"Dupont, Fils"');
    expect(formatDisplayName("Kréyol Inc.")).toBe('"Kréyol Inc."');
    expect(formatDisplayName("O'Brien")).toBe("O'Brien");
    expect(formatDisplayName("A; B (Québec)")).toBe('"A; B (Québec)"');
    expect(formatDisplayName("a@b")).toBe('"a@b"');
    expect(formatDisplayName("<>")).toBe("");
  });
  it("tronque les noms très longs", () => {
    expect(sanitizeDisplayName("x".repeat(500)).length).toBe(80);
  });
});

describe("buildFromHeader", () => {
  const email = "billing@klirline.ca";
  it("cas nominal", () => {
    expect(buildFromHeader("Koba", email)).toBe("Koba <billing@klirline.ca>");
  });
  it("accents, apostrophe, virgule, chevrons", () => {
    for (const name of ["Éclairage Québec", "L'Atelier d'Émilie", "Dupont, Fils & Cie", "<script>Evil</script>", 'A "quoted" <x@y.z>', "Ligne1\r\nBcc: x@y.z"]) {
      const from = buildFromHeader(name, email);
      expectResendValid(from);
      expect(from.endsWith(" <billing@klirline.ca>")).toBe(true);
    }
    expect(buildFromHeader("Dupont, Fils", email)).toBe('"Dupont, Fils" <billing@klirline.ca>');
    expect(buildFromHeader("Ligne1\r\nBcc: x@y.z", email)).not.toMatch(/[\r\n]/);
  });
  it("EMAIL_FROM déjà au format « Nom <email> » : pas de double chevron (cause du bug)", () => {
    const from = buildFromHeader("klirline", "KlirBuild <billing@klirline.ca>");
    expect(from).toBe("klirline <billing@klirline.ca>");
    expectResendValid(from);
  });
  it("nom vide : utilise le nom intégré ou l'adresse seule", () => {
    expect(buildFromHeader("", "KlirBuild <billing@klirline.ca>")).toBe("KlirBuild <billing@klirline.ca>");
    expect(buildFromHeader("", email)).toBe(email);
    expect(buildFromHeader("<>", email)).toBe(email);
    expect(buildFromHeader(undefined, email)).toBe(email);
  });
  it("adresse invalide ou absente : repli sûr, jamais « undefined »", () => {
    expect(buildFromHeader("Koba", undefined)).toBe(`Koba <${DEFAULT_PLATFORM_FROM_EMAIL}>`);
    expect(buildFromHeader("Koba", "n'importe quoi")).toBe(`Koba <${DEFAULT_PLATFORM_FROM_EMAIL}>`);
    expect(buildFromHeader("Koba", "")).toBe(`Koba <${DEFAULT_PLATFORM_FROM_EMAIL}>`);
    expect(buildFromHeader("Koba", "bad", "contact@klirline.ca")).toBe("Koba <contact@klirline.ca>");
  });
});

describe("buildDisplayFrom (compat company-email)", () => {
  it("reste valide avec un EMAIL_FROM nom + adresse", () => {
    expectResendValid(buildDisplayFrom("Adm Klirbuild", "KlirBuild <billing@klirline.ca>"));
    expectResendValid(buildDisplayFrom("", "billing@klirline.ca"));
  });
});

describe("resolvePlatformFromEmail / Name", () => {
  it("variable absente, vide ou invalide → défaut", () => {
    expect(resolvePlatformFromEmail({})).toBe(DEFAULT_PLATFORM_FROM_EMAIL);
    expect(resolvePlatformFromEmail({ EMAIL_FROM: "   " })).toBe(DEFAULT_PLATFORM_FROM_EMAIL);
    expect(resolvePlatformFromEmail({ EMAIL_FROM: "undefined" })).toBe(DEFAULT_PLATFORM_FROM_EMAIL);
    expect(resolvePlatformFromEmail({ EMAIL_FROM: "klirbuild" })).toBe(DEFAULT_PLATFORM_FROM_EMAIL);
  });
  it("extrait l'adresse de « Nom <email> »", () => {
    expect(resolvePlatformFromEmail({ EMAIL_FROM: "KlirBuild <billing@klirline.ca>" })).toBe("billing@klirline.ca");
    expect(resolvePlatformFromName({ EMAIL_FROM: "KlirBuild <billing@klirline.ca>" })).toBe("KlirBuild");
    expect(resolvePlatformFromName({ EMAIL_FROM: "billing@klirline.ca" })).toBeUndefined();
  });
  it("COMPANY_INBOX_EMAIL en repli", () => {
    expect(resolvePlatformFromEmail({ EMAIL_FROM: "", COMPANY_INBOX_EMAIL: "ops@klirline.ca" })).toBe("ops@klirline.ca");
  });
});

describe("buildInboxAddress", () => {
  const d = "inbox.klirline.ca";
  it("préfixe valide", () => {
    expect(buildInboxAddress("Adm-Klirbuild", d)).toBe("adm-klirbuild@inbox.klirline.ca");
    expect(buildInboxAddress("a.b_c-d", d)).toBe("a.b_c-d@inbox.klirline.ca");
  });
  it("vide / invalide → null", () => {
    expect(buildInboxAddress("", d)).toBeNull();
    expect(buildInboxAddress("   ", d)).toBeNull();
    expect(buildInboxAddress(undefined, d)).toBeNull();
    expect(buildInboxAddress("a b", d)).toBeNull();
    expect(buildInboxAddress("é", d)).toBeNull();
    expect(buildInboxAddress("a@b", d)).toBeNull();
    expect(buildInboxAddress("-a", d)).toBeNull();
    expect(buildInboxAddress("a..b", d)).toBeNull();
  });
});

describe("firstValidEmail", () => {
  it("saute les valeurs vides ou invalides", () => {
    expect(firstValidEmail([null, "", "pas valide", "Ok <ok@klirline.ca>"], "x@klirline.ca")).toBe("ok@klirline.ca");
    expect(firstValidEmail([undefined, "bad"], "x@klirline.ca")).toBe("x@klirline.ca");
  });
});
