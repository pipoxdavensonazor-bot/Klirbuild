import { describe, expect, it } from "vitest";
import {
  MARKET_REGION_IDS,
  getMarket,
  isCcqMarket,
  isMarketRegionId,
  marketProfiles,
  normalizeMarketRegion,
} from "@/lib/markets/regions";
import {
  complianceDescriptionForRegion,
  complianceForRegion,
  compliancePackMeta,
  compliancePacksForRegion,
  compliancePacksMetaForRegion,
} from "@/lib/markets/compliance";
import {
  constructionNavForMarket,
  constructionSubnavSubtitle,
} from "@/modules/construction-os/mock-data";
import { recipesForRegion } from "@/lib/markets/automations";

const ALL = [
  "CA-QC",
  "CA-ON",
  "US-FL",
  "US-NY",
  "US-TX",
  "US-CA",
  "US-GA",
  "CB-HT",
  "CB-DO",
  "CB-JM",
  "CB-TT",
  "CB-BB",
  "CB-GD",
  "CB-LC",
  "CB-VC",
] as const;

const mentionsCcq = (value: unknown) => /ccq/i.test(JSON.stringify(value));

describe("marchés", () => {
  it("expose exactement les 15 marchés", () => {
    expect([...MARKET_REGION_IDS].sort()).toEqual([...ALL].sort());
    expect(marketProfiles).toHaveLength(15);
  });

  it("valide marketRegion contre les 15 codes", () => {
    for (const id of ALL) expect(isMarketRegionId(id)).toBe(true);
    for (const bad of ["", "CA-AB", "ca-qc", "FR", "CA-QC; DROP", 42, null, undefined, {}]) {
      expect(isMarketRegionId(bad)).toBe(false);
    }
    expect(normalizeMarketRegion("US-FL")).toBe("US-FL");
    expect(normalizeMarketRegion("nope")).toBe("CA-QC");
    expect(normalizeMarketRegion(undefined, "CA-ON")).toBe("CA-ON");
  });

  it("la CCQ n'est active qu'au Québec", () => {
    expect(isCcqMarket("CA-QC")).toBe(true);
    for (const id of ALL.filter((m) => m !== "CA-QC")) {
      expect(isCcqMarket(id)).toBe(false);
    }
  });
});

describe("conformité par marché", () => {
  it("CA-QC : CCQ + T4 / Relevé 1 + RBQ/CNESST", () => {
    const packs = compliancePacksForRegion("CA-QC");
    expect(packs).toEqual(expect.arrayContaining(["ccq", "t4", "rbq_cnesst"]));
    const names = compliancePacksMetaForRegion("CA-QC").map((p) => p.name);
    expect(names).toContain("CCQ (Québec)");
    expect(names).toContain("T4 / Relevé 1 (Québec)");
    expect(complianceDescriptionForRegion("CA-QC")).toMatch(/CCQ/);
  });

  it("CA-ON : WSIB / OHSA + T4 + holdback 10 %", () => {
    expect(compliancePacksForRegion("CA-ON")).toEqual(["wsib", "t4", "holdback_ca"]);
    const names = compliancePacksMetaForRegion("CA-ON").map((p) => p.name).join(" ");
    expect(names).toMatch(/WSIB/);
    expect(names).toMatch(/OHSA/);
    expect(names).toMatch(/T4/);
    expect(names).toMatch(/10 %/);
  });

  it.each(["US-FL", "US-NY", "US-TX", "US-CA", "US-GA"] as const)(
    "%s : OSHA + lien waivers + W-2/1099 + règles de l'État",
    (id) => {
      const packs = compliancePacksForRegion(id);
      expect(packs).toEqual(expect.arrayContaining(["osha", "lien_us", "w2_1099", "state_rules"]));
      expect(compliancePackMeta("lien_us", id).name).toMatch(/lien waiver/i);
    }
  );

  it("US-FL inclut Florida Building Code / ouragans", () => {
    expect(compliancePacksForRegion("US-FL")).toContain("hurricane");
    expect(compliancePackMeta("hurricane", "US-FL").name).toMatch(/Florida Building Code/);
  });

  it.each(["CB-HT", "CB-DO", "CB-JM", "CB-TT", "CB-BB", "CB-GD", "CB-LC", "CB-VC"] as const)(
    "%s : taxes locales + ouragans/parasismique + permis locaux",
    (id) => {
      expect(compliancePacksForRegion(id)).toEqual(["vat_caribbean", "hurricane", "work_permit"]);
      // Libellés adaptés au pays / à l'île (différents du libellé générique).
      expect(compliancePackMeta("vat_caribbean", id).name).not.toBe("Taxes locales / TVA Caraïbes");
      expect(compliancePackMeta("work_permit", id).name).not.toBe("Permis de travail / chantier local");
    }
  );

  it.each(ALL)("%s retourne ses propres règles de conformité", (id) => {
    const items = complianceForRegion(id);
    expect(items.length).toBeGreaterThan(0);
    const packs = compliancePacksForRegion(id);
    for (const item of items) expect(packs).toContain(item.pack);
    expect(getMarket(id).id).toBe(id);
  });

  it.each(ALL.filter((m) => m !== "CA-QC"))(
    "%s ne mentionne jamais la CCQ",
    (id) => {
      expect(mentionsCcq(compliancePacksForRegion(id))).toBe(false);
      expect(mentionsCcq(compliancePacksMetaForRegion(id))).toBe(false);
      expect(mentionsCcq(complianceForRegion(id))).toBe(false);
      expect(mentionsCcq(complianceDescriptionForRegion(id))).toBe(false);
      expect(mentionsCcq(getMarket(id).highlights)).toBe(false);
      expect(mentionsCcq(recipesForRegion(id))).toBe(false);
    }
  );

  it("l'automatisation CCQ reste disponible au Québec", () => {
    expect(recipesForRegion("CA-QC").some((r) => r.id === "auto_ccq_expiry")).toBe(true);
  });
});

describe("Construction OS — navigation", () => {
  it("Québec : onglet CCQ conservé", () => {
    const nav = constructionNavForMarket("CA-QC");
    expect(nav.some((n) => n.href === "/construction/ccq" && n.label === "CCQ")).toBe(true);
    expect(constructionSubnavSubtitle("CA-QC")).toMatch(/CCQ/);
  });

  it.each(ALL.filter((m) => m !== "CA-QC"))(
    "%s : CCQ remplacé par Conformité → /compliance",
    (id) => {
      const nav = constructionNavForMarket(id);
      expect(nav.some((n) => n.href === "/construction/ccq")).toBe(false);
      expect(nav.some((n) => n.href === "/compliance" && n.label === "Conformité")).toBe(true);
      expect(mentionsCcq(nav)).toBe(false);
      expect(constructionSubnavSubtitle(id)).not.toMatch(/CCQ/);
      expect(constructionSubnavSubtitle(id)).toMatch(/Conformité/);
    }
  );
});
