import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { isPublicPath } from "@/lib/marketing/public-paths";
import { PRICING_FAQ, pricingCards } from "@/lib/marketing/pricing";

describe("tarifs publics", () => {
  it("reprend les prix CAD de subscriptionPlans", () => {
    const norm = (s: string | null) => (s === null ? null : s.replace(/[\u00a0\u202f]/g, " "));
    const cards = pricingCards().map((c) => ({ ...c, monthly: norm(c.monthly) as string, yearly: norm(c.yearly) }));
    expect(cards.map((c) => c.monthly)).toEqual([
      "79 $ / mois",
      "149 $ / mois",
      "299 $ / mois",
      "Sur devis",
    ]);
    expect(cards[0].yearly).toBe("ou 790 $ / an");
    expect(cards[1].yearly).toBe("ou 1 490 $ / an");
    expect(cards[2].yearly).toBe("ou 2 990 $ / an");
    expect(cards[3].yearly).toBeNull();
  });

  it("Starter indique ses exclusions", () => {
    expect(pricingCards()[0].excluded).toEqual([
      "Carte des sites",
      "Réunions et lives",
      "Scanner de dépenses",
    ]);
  });

  it("FAQ honnête : 6 questions, pas de Google Play ni d'app iOS native présentés comme disponibles", () => {
    expect(PRICING_FAQ).toHaveLength(6);
    const text = PRICING_FAQ.map((f) => f.a).join(" ");
    expect(text).toContain("pas encore offert sur Google Play");
    expect(text).not.toMatch(/TCA/);
  });
});

describe("/pricing public, sitemap et robots", () => {
  it("/pricing est accessible sans session", () => {
    expect(isPublicPath("/pricing")).toBe(true);
  });

  it("le sitemap liste les pages publiques en URL absolues", () => {
    const urls = sitemap().map((e) => e.url);
    for (const p of ["/", "/pricing", "/login", "/privacy", "/terms", "/contact"]) {
      expect(urls).toContain(p === "/" ? "https://klirline.app/" : `https://klirline.app${p}`);
    }
    expect(sitemap().every((e) => Boolean(e.lastModified))).toBe(true);
  });

  it("robots.txt déclare le sitemap", () => {
    expect(robots().sitemap).toBe("https://klirline.app/sitemap.xml");
  });
});
