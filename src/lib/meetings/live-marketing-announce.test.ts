import { describe, expect, it } from "vitest";
import {
  buildMarketingLiveAnnouncement,
  liveAutoAnnounceRecordName,
  marketingLiveShareUrl,
  summarizeMarketingAnnounce,
  emptyMarketingAnnounceSummary,
} from "@/lib/meetings/live-marketing-announce";
import { planHasFeature, routeAllowedForPlan } from "@/lib/billing/plans";

describe("social_ads reste réservé à Business / Enterprise", () => {
  it("refuse Starter et Growth", () => {
    expect(planHasFeature("starter", "social_ads")).toBe(false);
    expect(planHasFeature("growth", "social_ads")).toBe(false);
    expect(routeAllowedForPlan("starter", "/social-ads")).toBe(false);
    expect(routeAllowedForPlan("growth", "/social-ads")).toBe(false);
  });
  it("autorise Business et Enterprise", () => {
    expect(planHasFeature("business", "social_ads")).toBe(true);
    expect(planHasFeature("enterprise", "social_ads")).toBe(true);
    expect(routeAllowedForPlan("business", "/social-ads")).toBe(true);
    expect(routeAllowedForPlan("enterprise", "/social-ads")).toBe(true);
  });
});

describe("live marketing announce (pur)", () => {
  it("utilise le lien public /live/{slug} pour un live public", () => {
    expect(marketingLiveShareUrl({ audience: "public", slug: "visite", shareToken: "tok" })).toBe(
      "https://klirline.app/live/visite"
    );
  });
  it("utilise le lien client pour un live clients et rien pour l'équipe", () => {
    expect(marketingLiveShareUrl({ audience: "clients", slug: "v", shareToken: "tok" })).toBe(
      "https://klirline.app/client-live/tok"
    );
    expect(marketingLiveShareUrl({ audience: "company", slug: "v", shareToken: "tok" })).toBeNull();
  });
  it("construit un texte d'annonce propre avec le lien", () => {
    const text = buildMarketingLiveAnnouncement({
      title: "Visite de chantier",
      liveUrl: "https://klirline.app/live/visite",
      companyName: "Constructions ABC",
    });
    expect(text).toContain("Visite de chantier");
    expect(text).toContain("https://klirline.app/live/visite");
    expect(text).toContain("Constructions ABC");
  });
  it("clé d'idempotence stable par live", () => {
    expect(liveAutoAnnounceRecordName("l1")).toBe(liveAutoAnnounceRecordName("l1"));
    expect(liveAutoAnnounceRecordName("l1")).not.toBe(liveAutoAnnounceRecordName("l2"));
  });
  it("résume l'état par plateforme", () => {
    const s = emptyMarketingAnnounceSummary({
      connectedCount: 2,
      announcedCount: 2,
      items: [
        { platform: "facebook", label: "Facebook", accountId: "a", status: "published", duplicate: false },
        { platform: "linkedin", label: "LinkedIn", accountId: "b", status: "ready", duplicate: false },
      ],
    });
    const text = summarizeMarketingAnnounce(s);
    expect(text).toContain("Annoncé sur 2 compte(s) connecté(s)");
    expect(text).toContain("Facebook");
    expect(text).toContain("LinkedIn");
  });
});
