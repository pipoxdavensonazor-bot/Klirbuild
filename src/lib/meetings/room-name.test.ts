import { describe, expect, it } from "vitest";
import { jitsiRoomUrl, secureRoomSuffix, slugifyRoom } from "@/lib/meetings/daily-service";

describe("noms de salle sécurisés", () => {
  it("génère un suffixe de 128 bits (32 caractères hex)", () => {
    expect(secureRoomSuffix()).toMatch(/^[0-9a-f]{32}$/);
  });

  it("ne produit pas deux fois le même nom", () => {
    const names = new Set(Array.from({ length: 200 }, () => slugifyRoom("Réunion chantier")));
    expect(names.size).toBe(200);
  });

  it("garde un préfixe lisible et un suffixe aléatoire long", () => {
    const name = slugifyRoom("Réunion de chantier — Tour Nord, étage 12, coulage béton");
    expect(name).toMatch(/^[a-z0-9-]{1,30}-[0-9a-f]{32}$/);
    expect(name.startsWith("r-union-de-chantier")).toBe(true);
    expect(slugifyRoom("!!!")).toMatch(/^room-[0-9a-f]{32}$/);
  });

  it("reste un segment Jitsi valide (≤ 80 caractères)", () => {
    const name = slugifyRoom("x".repeat(200));
    const segment = new URL(jitsiRoomUrl(name)).pathname.slice(1);
    expect(segment.length).toBeLessThanOrEqual(80);
    expect(segment).toMatch(/^[A-Za-z0-9-]{1,80}$/);
  });
});
