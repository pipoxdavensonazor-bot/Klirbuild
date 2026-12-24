import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  localeCookieString,
  localeLabels,
  normalizeLocale,
  parseLocale,
  readLocaleFromCookieString,
} from "@/lib/i18n/locales";
import { dictionaries, fr } from "@/lib/i18n/messages";
import { translate, translateRole } from "@/lib/i18n/translate";
import { localeLabels as legacyLabels, t as legacyT } from "@/lib/markets/i18n";
import { marketProfiles } from "@/lib/markets/regions";
import { marketingCopy, resolveMarketingLang } from "@/lib/marketing/copy";
import {
  PRICING_FAQ,
  localizedPricingCards,
  localizedPricingFaq,
  pricingCards,
  pricingStrings,
} from "@/lib/marketing/pricing";

const norm = (s: string | null) => (s === null ? null : s.replace(/[\u00a0\u202f]/g, " "));

describe("LocaleCode", () => {
  it("supporte fr, en, es, ht", () => {
    expect([...SUPPORTED_LOCALES]).toEqual(["fr", "en", "es", "ht"]);
    expect(DEFAULT_LOCALE).toBe("fr");
    for (const l of SUPPORTED_LOCALES) expect(normalizeLocale(l)).toBe(l);
  });

  it("normalise la casse et les variantes régionales", () => {
    expect(normalizeLocale("ES")).toBe("es");
    expect(normalizeLocale(" es-DO ")).toBe("es");
    expect(normalizeLocale("ht_HT")).toBe("ht");
    expect(normalizeLocale("fr-CA")).toBe("fr");
    expect(normalizeLocale("EN-us")).toBe("en");
  });

  it("retombe sur fr pour une valeur invalide ou absente", () => {
    for (const bad of ["de", "", "  ", null, undefined, 42, {}, "xx-YY"]) {
      expect(normalizeLocale(bad)).toBe("fr");
    }
    expect(normalizeLocale("de", "en")).toBe("en");
    expect(parseLocale("de")).toBeNull();
    expect(parseLocale(null)).toBeNull();
    expect(parseLocale("ht")).toBe("ht");
  });

  it("cookie klirbuild_locale : SameSite=Lax, Path=/, lecture tolérante", () => {
    const c = localeCookieString("ht");
    expect(c).toContain("klirbuild_locale=ht");
    expect(c).toContain("SameSite=Lax");
    expect(c).toContain("Path=/");
    expect(readLocaleFromCookieString("a=1; klirbuild_locale=es; b=2")).toBe("es");
    expect(readLocaleFromCookieString("klirbuild_locale=zz")).toBeNull();
    expect(readLocaleFromCookieString("")).toBeNull();
    expect(readLocaleFromCookieString(undefined)).toBeNull();
  });

  it("libellés des 4 langues", () => {
    expect(localeLabels).toEqual({ fr: "Français", en: "English", es: "Español", ht: "Kreyòl ayisyen" });
    expect(legacyLabels.ht).toBe("Kreyòl ayisyen");
  });
});

describe("marchés et langues", () => {
  it("Haïti propose le créole, la Géorgie l'espagnol, sans retirer les langues existantes", () => {
    const ht = marketProfiles.find((m) => m.id === "CB-HT")!;
    expect(ht.locales).toContain("ht");
    expect(ht.locales).toContain("fr");
    const ga = marketProfiles.find((m) => m.id === "US-GA")!;
    expect(ga.locales).toContain("es");
    expect(marketProfiles.find((m) => m.id === "CB-DO")!.locales).toContain("es");
  });
});

describe("parité des dictionnaires", () => {
  const refKeys = Object.keys(fr).sort();

  it("les 4 dictionnaires ont exactement les mêmes clés, toutes non vides", () => {
    expect(refKeys.length).toBeGreaterThan(200);
    for (const locale of SUPPORTED_LOCALES) {
      const dict = dictionaries[locale] as Record<string, string>;
      expect(Object.keys(dict).sort(), locale).toEqual(refKeys);
      for (const key of refKeys) {
        expect(typeof dict[key], locale + ":" + key).toBe("string");
        expect(dict[key].trim(), locale + ":" + key).not.toBe("");
      }
    }
  });

  it("les variables {x} sont identiques dans les 4 langues", () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of refKeys) {
      for (const locale of SUPPORTED_LOCALES) {
        expect(vars((dictionaries[locale] as Record<string, string>)[key]), locale + ":" + key).toEqual(
          vars((fr as Record<string, string>)[key])
        );
      }
    }
  });

  it("traduit le dictionnaire historique (marchés) en créole avec repli français", () => {
    expect(legacyT("ht", "dashboard")).toBe("Tablo bò");
    expect(legacyT("es", "markets")).toBe("Mercados");
    expect(legacyT("de" as never, "settings")).toBe("Paramètres");
  });
});

describe("translate / t()", () => {
  it("traduit dans chaque langue", () => {
    expect(translate("fr", "common.save")).toBe("Enregistrer");
    expect(translate("en", "common.save")).toBe("Save");
    expect(translate("es", "common.save")).toBe("Guardar");
    expect(translate("ht", "common.save")).toBe("Anrejistre");
  });

  it("interpole les variables", () => {
    expect(translate("fr", "sidebar.locked", { count: 3 })).toBe("Verrouillé (3)");
    expect(translate("es", "sidebar.locked", { count: 3 })).toBe("Bloqueado (3)");
    expect(translate("ht", "register.joinCompany", { company: "ACME" })).toBe("Vin jwenn ACME sou KlirBuild.");
    // variable absente : le gabarit reste lisible, pas de crash
    expect(translate("en", "sidebar.locked")).toBe("Locked ({count})");
  });

  it("langue invalide → français ; clé inconnue → chaîne vide (jamais la clé brute)", () => {
    expect(translate("klingon", "common.cancel")).toBe("Annuler");
    expect(translate(undefined, "common.cancel")).toBe("Annuler");
    expect(translate("es", "clé.inexistante")).toBe("");
    expect(translate("ht", "")).toBe("");
  });

  it("replis français si une traduction manque ou est vide", () => {
    const es = dictionaries.es as Record<string, string>;
    const saved = es["common.copy"];
    try {
      es["common.copy"] = "";
      expect(translate("es", "common.copy")).toBe("Copier");
      delete es["common.copy"];
      expect(translate("es", "common.copy")).toBe("Copier");
    } finally {
      es["common.copy"] = saved;
    }
  });

  it("libellés de rôles traduits", () => {
    expect(translateRole("es", "FOREMAN")).toBe("Capataz");
    expect(translateRole("ht", "ACCOUNTANT")).toBe("Kontab");
    expect(translateRole("en", "UNKNOWN_ROLE", "Fallback")).toBe("Fallback");
  });
});

describe("landing publique dans les 4 langues", () => {
  it("résout ?lang= et le cookie", () => {
    expect(resolveMarketingLang("es")).toBe("es");
    expect(resolveMarketingLang("ht")).toBe("ht");
    expect(resolveMarketingLang("en")).toBe("en");
    expect(resolveMarketingLang(null)).toBe("fr");
    expect(resolveMarketingLang(null, "ht")).toBe("ht");
    expect(resolveMarketingLang("de", "es")).toBe("es");
    expect(resolveMarketingLang("de", "zz")).toBe("fr");
  });

  it("mêmes clés et contenus non vides en fr/en/es/ht", () => {
    const keys = Object.keys(marketingCopy.fr).sort();
    for (const locale of SUPPORTED_LOCALES) {
      const copy = marketingCopy[locale] as Record<string, unknown>;
      expect(Object.keys(copy).sort(), locale).toEqual(keys);
      expect(copy.htmlLang).toBe(locale);
      for (const k of keys) {
        const v = copy[k];
        if (typeof v === "string") expect(v.trim(), locale + ":" + k).not.toBe("");
        else if (Array.isArray(v)) expect(v.length, locale + ":" + k).toBeGreaterThan(0);
      }
      expect(copy.features as unknown[]).toHaveLength(marketingCopy.fr.features.length);
      expect(copy.problems as unknown[]).toHaveLength(3);
    }
    expect(marketingCopy.es.heroTitle).not.toBe(marketingCopy.fr.heroTitle);
    expect(marketingCopy.ht.heroTitle).not.toBe(marketingCopy.fr.heroTitle);
  });

  it("garde la mention légale CCQ dans les 4 langues", () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(marketingCopy[locale].legalCcq).toContain("Commission de la construction du Québec");
    }
  });
});

describe("page /pricing dans les 4 langues", () => {
  it("garde les prix CAD exacts (79 $, 149 $, 299 $, sur devis)", () => {
    const expected = ["79", "149", "299"];
    for (const locale of SUPPORTED_LOCALES) {
      const cards = localizedPricingCards(locale);
      expect(cards).toHaveLength(4);
      cards.slice(0, 3).forEach((c, i) => {
        expect(norm(c.monthly), locale).toMatch(new RegExp("^" + expected[i] + " \\$ / "));
      });
      expect(norm(cards[0].yearly)).toContain("790 $");
      expect(norm(cards[1].yearly)).toContain("1 490 $");
      expect(norm(cards[2].yearly)).toContain("2 990 $");
      expect(cards[3].yearly).toBeNull();
    }
    expect(localizedPricingCards("es")[3].monthly).toBe("A cotizar");
    expect(localizedPricingCards("ht")[3].monthly).toBe("Sou devi");
    expect(localizedPricingCards("en")[3].monthly).toBe("Custom quote");
  });

  it("le français reste identique à l'existant", () => {
    expect(localizedPricingCards("fr")).toEqual(pricingCards());
    expect(localizedPricingFaq("fr")).toEqual(PRICING_FAQ);
    expect(localizedPricingCards("xx")).toEqual(pricingCards());
  });

  it("Starter garde ses 3 exclusions, FAQ de 6 questions, rigueur mobile et CCQ", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const cards = localizedPricingCards(locale);
      expect(cards[0].excluded, locale).toHaveLength(3);
      expect(cards.map((c) => c.features.length), locale).toEqual(
        pricingCards().map((c) => c.features.length)
      );
      const faq = localizedPricingFaq(locale);
      expect(faq, locale).toHaveLength(6);
      const text = faq.map((f) => f.q + " " + f.a).join(" ");
      expect(text).toContain("Google Play");
      expect(text).toContain("APK");
      expect(text).toContain("Commission de la construction du Québec");
      expect(text).toContain("Contact@klirline.ca");
      for (const f of faq) {
        expect(f.q.trim()).not.toBe("");
        expect(f.a.trim()).not.toBe("");
      }
    }
  });

  it("mentions taxes / essai traduites, jamais de TCA 10 %", () => {
    expect(pricingStrings("fr").taxNote).toBe("Taxes applicables en sus");
    expect(pricingStrings("es").taxNote).toBe("Impuestos aplicables no incluidos");
    expect(pricingStrings("ht").trialNote).toBe("Esè gratis 14 jou");
    expect(pricingStrings("en").trialNote).toBe("14-day free trial");
    const all = SUPPORTED_LOCALES.flatMap((l) => [
      JSON.stringify(localizedPricingCards(l)),
      JSON.stringify(localizedPricingFaq(l)),
      JSON.stringify(pricingStrings(l)),
      JSON.stringify(marketingCopy[l]),
    ]).join(" ");
    expect(all).not.toMatch(/TCA/);
  });
});

describe("i18n — Vague 2 — options internes & Construction OS", () => {
  it("toutes les 4 locales ont exactement le même ensemble de clés et aucune chaîne vide", () => {
    const refKeys = Object.keys(dictionaries.fr).sort();
    expect(refKeys.length).toBeGreaterThanOrEqual(750);
    for (const locale of SUPPORTED_LOCALES) {
      const table = dictionaries[locale] as Record<string, string>;
      expect(Object.keys(table).sort(), locale).toEqual(refKeys);
      for (const key of refKeys) {
        expect(typeof table[key], `${locale}:${key}`).toBe("string");
        expect(table[key].trim(), `${locale}:${key}`).not.toBe("");
      }
    }
  });

  it("les clés Wave 2 (settings, billing, compliance, Construction OS) sont traduites en es et ht sans TCA", () => {
    expect(translate("es", "settingsCompany.save")).toBe("Guardar empresa");
    expect(translate("ht", "settingsCompany.save")).toBe("Anrejistre antrepriz la");
    expect(translate("es", "billing.title")).toBe("Suscripciones KlirBuild");
    expect(translate("ht", "billing.title")).toBe("Abònman KlirBuild");
    expect(translate("es", "cos.subnav.dailyLogs")).toBe("Diario de obra");
    expect(translate("ht", "cos.subnav.dailyLogs")).toBe("Jounal chantye");
    expect(translate("es", "cos.portal.sendEmail")).toBe("Enviar por correo");
    expect(translate("ht", "cos.portal.sendEmail")).toBe("Voye pa imèl");
    for (const locale of SUPPORTED_LOCALES) {
      const billingEntries = Object.entries(dictionaries[locale]).filter(([k]) => k.startsWith("billing."));
      expect(JSON.stringify(billingEntries), locale).not.toMatch(/TCA/);
    }
  });
});

describe("Vague 3 — modules restants (es / ht)", () => {
  it("traduit CRM, facturation, paie, opérations, live, marketing et IA en espagnol et créole haïtien", () => {
    expect(translate("es", "quotes.title")).toBe("Cotizaciones");
    expect(translate("ht", "quotes.title")).toBe("Soumisyon");
    expect(translate("es", "payroll.title")).toBe("Nómina y personal");
    expect(translate("ht", "payroll.title")).toBe("Peye ak pèsonèl");
    expect(translate("es", "expenses.title")).toBe("Gastos y Compras");
    expect(translate("ht", "expenses.title")).toBe("Depans ak Acha");
    expect(translate("es", "timeclock.title")).toBe("Reloj de obra");
    expect(translate("ht", "timeclock.title")).toBe("Kwonomèt chantye");
    expect(translate("es", "meetings.title")).toBe("Reuniones");
    expect(translate("ht", "meetings.title")).toBe("Reyinyon");
    expect(translate("es", "mkt.title")).toBe("Marketing y promoción");
    expect(translate("ht", "mkt.title")).toBe("Maketing ak pwomosyon");
    expect(translate("es", "help.title")).toBe("Centro de ayuda");
    expect(translate("ht", "help.title")).toBe("Sant èd");
  });
});
