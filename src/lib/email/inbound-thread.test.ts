import { describe, expect, it } from "vitest";
import { extractAddresses, matchThread, normalizeThreadSubject } from "@/lib/email/inbound-thread";

describe("normalizeThreadSubject", () => {
  it("retire RE/TR/Fwd en cascade", () => {
    expect(normalizeThreadSubject("RE: TR: Soumission S-001 — Koba")).toBe("Soumission S-001 — Koba");
    expect(normalizeThreadSubject("Fwd: Re:  Facture F-12")).toBe("Facture F-12");
    expect(normalizeThreadSubject("Réf : Devis")).toBe("Devis");
    expect(normalizeThreadSubject("Re[2]: Devis")).toBe("Devis");
    expect(normalizeThreadSubject("Rendez-vous chantier")).toBe("Rendez-vous chantier");
    expect(normalizeThreadSubject(undefined)).toBe("");
  });
});

describe("matchThread", () => {
  const candidates = [
    { toEmail: "client@ex.com", subject: "Facture F-12 — Koba", invoiceId: "inv1", clientId: "cl1" },
    { toEmail: "client@ex.com", subject: "Soumission S-001 — Koba", quoteId: "q1", clientId: "cl1" },
    { toEmail: "autre@ex.com", subject: "Soumission S-001 — Koba", quoteId: "q2" },
  ];
  it("relie la réponse au bon envoi", () => {
    expect(matchThread(candidates, "Client@Ex.com", "RE: Soumission S-001 — Koba")?.quoteId).toBe("q1");
    expect(matchThread(candidates, "client@ex.com", "re: facture f-12 — koba")?.invoiceId).toBe("inv1");
  });
  it("aucun fil si objet ou expéditeur différent", () => {
    expect(matchThread(candidates, "client@ex.com", "Nouvelle demande")).toBeNull();
    expect(matchThread(candidates, "inconnu@ex.com", "RE: Soumission S-001 — Koba")).toBeNull();
    expect(matchThread(candidates, "", "x")).toBeNull();
  });
});

describe("extractAddresses", () => {
  it("listes, chevrons, doublons", () => {
    expect(extractAddresses(["Koba <Adm-Klirbuild@inbox.klirline.ca>, b@x.ca", "b@x.ca", null, "pas-une-adresse"])).toEqual([
      "adm-klirbuild@inbox.klirline.ca",
      "b@x.ca",
    ]);
  });
});
