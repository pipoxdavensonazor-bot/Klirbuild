import { afterEach, describe, expect, it } from "vitest";
import { normalizeCompanyInboxInput } from "@/lib/email/company-email";

const originalDomain = process.env.INBOUND_EMAIL_DOMAIN;

afterEach(() => {
  if (originalDomain === undefined) delete process.env.INBOUND_EMAIL_DOMAIN;
  else process.env.INBOUND_EMAIL_DOMAIN = originalDomain;
});

describe("normalizeCompanyInboxInput", () => {
  it("accepte un préfixe seul", () => {
    expect(normalizeCompanyInboxInput("adm-klirbuild")).toEqual({
      ok: true,
      localPart: "adm-klirbuild",
      inboxEmail: "adm-klirbuild@inbox.klirline.ca",
    });
  });

  it("accepte l'adresse complète et normalise casse / espaces", () => {
    expect(normalizeCompanyInboxInput("  Adm-KlirBuild@Inbox.Klirline.CA ")).toEqual({
      ok: true,
      localPart: "adm-klirbuild",
      inboxEmail: "adm-klirbuild@inbox.klirline.ca",
    });
  });

  it("respecte INBOUND_EMAIL_DOMAIN", () => {
    process.env.INBOUND_EMAIL_DOMAIN = "mail.example.test";
    expect(normalizeCompanyInboxInput("dave@mail.example.test")).toMatchObject({ ok: true });
    expect(normalizeCompanyInboxInput("dave@inbox.klirline.ca")).toMatchObject({ ok: false });
  });

  it("refuse un autre domaine", () => {
    const r = normalizeCompanyInboxInput("dave@gmail.com");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("@inbox.klirline.ca");
    expect(normalizeCompanyInboxInput("dave@inbox.klirline.ca.evil.com").ok).toBe(false);
    expect(normalizeCompanyInboxInput("a@b@inbox.klirline.ca").ok).toBe(false);
  });

  it("refuse les préfixes réservés", () => {
    for (const name of [
      "postmaster",
      "abuse",
      "hostmaster",
      "mailer-daemon",
      "noreply",
      "no-reply",
      "security",
    ]) {
      const r = normalizeCompanyInboxInput(name);
      expect(r.ok, name).toBe(false);
      if (!r.ok) expect(r.error).toContain("réservé");
    }
    expect(normalizeCompanyInboxInput("POSTMASTER@inbox.klirline.ca").ok).toBe(false);
  });

  it("refuse les caractères invalides et les longueurs hors limites", () => {
    for (const bad of [
      "",
      "   ",
      "a",
      "-dave",
      "dave-",
      "da--ve",
      "dave klir",
      "davé",
      "dave_klir",
      "dave.klir",
      "a".repeat(49),
    ]) {
      expect(normalizeCompanyInboxInput(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("accepte les bornes de longueur (2 et 48)", () => {
    expect(normalizeCompanyInboxInput("ab").ok).toBe(true);
    expect(normalizeCompanyInboxInput("a".repeat(48)).ok).toBe(true);
    expect(normalizeCompanyInboxInput("a1-b2").ok).toBe(true);
  });
});
