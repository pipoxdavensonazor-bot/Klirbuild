import { describe, expect, it } from "vitest";
import { buildShareTargets, normalizeShareUrl, shareMessage } from "@/lib/share/share-links";

describe("normalizeShareUrl", () => {
  it("accepte https et résout un chemin relatif sur l'origine", () => {
    expect(normalizeShareUrl("https://klirline.app/live/demo?x=1")).toBe(
      "https://klirline.app/live/demo?x=1"
    );
    expect(normalizeShareUrl("/portal/construction/abc", "https://klirline.app")).toBe(
      "https://klirline.app/portal/construction/abc"
    );
  });

  it("refuse les schémas dangereux, les identifiants et les URL protocol-relative", () => {
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//evil.example/x",
      "https://user:pass@klirline.app/",
      "https://klirline.app/a b",
      "/\\evil.example",
      "ftp://klirline.app/",
      "",
      null,
    ]) {
      expect(normalizeShareUrl(bad as string | null, "https://klirline.app")).toBeNull();
    }
    expect(normalizeShareUrl("/live/x")).toBeNull();
  });
});

describe("buildShareTargets", () => {
  const url = "https://klirline.app/live/visite?a=1&b=2";

  it("construit les liens WhatsApp, Facebook, LinkedIn, X et courriel encodés", () => {
    const targets = buildShareTargets(url, { text: "Suivez le live :", subject: "Live" });
    const byId = Object.fromEntries(targets.map((t) => [t.id, t]));
    expect(targets.map((t) => t.id)).toEqual(["whatsapp", "facebook", "linkedin", "x", "email"]);
    expect(byId.whatsapp.href).toBe(
      `https://wa.me/?text=${encodeURIComponent(`Suivez le live : ${url}`)}`
    );
    expect(byId.facebook.href).toBe(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`
    );
    expect(byId.linkedin.href).toBe(
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`
    );
    expect(byId.x.href).toContain(`url=${encodeURIComponent(url)}`);
    expect(byId.email.href.startsWith("mailto:?subject=Live&body=")).toBe(true);
    for (const t of targets) {
      if (t.external) expect(t.href.startsWith("https://")).toBe(true);
      expect(t.href).not.toMatch(/[<>"\s]/);
    }
  });

  it("ne produit aucun lien pour une URL non sûre", () => {
    expect(buildShareTargets("javascript:alert(1)")).toEqual([]);
  });

  it("nettoie le texte (caractères de contrôle)", () => {
    expect(shareMessage(url, "Bonjour\n<script>")).toBe(`Bonjour <script> ${url}`);
  });
});
