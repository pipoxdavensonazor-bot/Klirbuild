import { describe, expect, it } from "vitest";
import {
  computeHoldback,
  parseHoldbackRate,
  parseMoney,
  planHoldbackRelease,
} from "@/lib/construction/subcontractor-holdback";
import { parseSubcontractorInput } from "@/lib/construction/subcontractor-input";

describe("retenue contractuelle 10 %", () => {
  it("calcule 100 $ de retenue et 900 $ nets sur 1 000 $", () => {
    expect(computeHoldback(1000, 10)).toEqual({
      grossAmount: 1000,
      holdbackRate: 10,
      holdbackAmount: 100,
      netPayable: 900,
    });
  });

  it("arrondit au cent et conserve brut = retenue + net", () => {
    const result = computeHoldback(1234.56, 10.25);
    expect(result).toEqual({
      grossAmount: 1234.56,
      holdbackRate: 10.25,
      holdbackAmount: 126.54,
      netPayable: 1108.02,
    });
    if (!result) throw new Error("calcul attendu");
    expect(result.holdbackAmount + result.netPayable).toBeCloseTo(result.grossAmount, 2);
  });

  it("traite 0 % et 100 % sans reste", () => {
    expect(computeHoldback(50, 0)?.netPayable).toBe(50);
    expect(computeHoldback(50, 0)?.holdbackAmount).toBe(0);
    expect(computeHoldback(50, 100)).toEqual({
      grossAmount: 50,
      holdbackRate: 100,
      holdbackAmount: 50,
      netPayable: 0,
    });
  });

  it("refuse un taux ou un montant hors plage", () => {
    expect(parseHoldbackRate(10.555)).toBeNull();
    expect(parseHoldbackRate(-1)).toBeNull();
    expect(parseHoldbackRate(101)).toBeNull();
    expect(parseMoney(-5)).toBeNull();
    expect(computeHoldback(1000, -10)).toBeNull();
  });
});

describe("libération de retenue", () => {
  const releasedAt = new Date("2026-12-01T15:00:00.000Z");

  it("refuse de libérer une facture encore en attente", () => {
    expect(planHoldbackRelease({ status: "pending", holdbackReleasedAt: null })).toEqual({
      action: "reject",
      error: "Approuvez ou payez la facture avant de libérer la retenue.",
    });
  });

  it("autorise une seule libération et ne réécrit pas la date", () => {
    expect(planHoldbackRelease({ status: "paid", holdbackReleasedAt: null })).toEqual({
      action: "release",
    });
    expect(
      planHoldbackRelease({ status: "paid", holdbackReleasedAt: releasedAt })
    ).toEqual({ action: "already_released" });
    expect(
      planHoldbackRelease({ status: "approved", holdbackReleasedAt: releasedAt })
    ).toEqual({ action: "already_released" });
  });
});

describe("saisie sous-traitant", () => {
  it("rejette un courriel ou un téléphone qui n'est pas une adresse", () => {
    const email = parseSubcontractorInput({
      companyName: "Voltige",
      trade: "Électricien",
      email: "javascript:alert(1)",
      phone: "514-555-0100",
    });
    expect(email).toEqual({ error: "Courriel invalide." });

    const phone = parseSubcontractorInput({
      companyName: "Voltige",
      trade: "Électricien",
      phone: "javascript:alert(1)",
    });
    expect(phone).toEqual({ error: "Téléphone invalide." });
  });

  it("retire les caractères de contrôle des notes", () => {
    const parsed = parseSubcontractorInput({
      companyName: "Voltige",
      trade: "Électricien",
      notes: "Bon\u0000sous-traitant",
      holdbackRate: 10,
    });
    expect("notes" in parsed && parsed.notes).toBe("Bonsous-traitant");
  });
});
