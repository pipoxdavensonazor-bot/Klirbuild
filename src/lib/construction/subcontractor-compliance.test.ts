import { describe, expect, it } from "vitest";
import {
  assessCompliance,
  documentCompliance,
  summarizeCompliance,
  type ComplianceDateInput,
} from "@/lib/construction/subcontractor-compliance";

const TODAY = new Date(Date.UTC(2026, 5, 15));

function utc(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function dates(overrides: Partial<ComplianceDateInput> = {}): ComplianceDateInput {
  return {
    rbqExpiryDate: utc("2027-01-01"),
    insuranceExpiryDate: utc("2027-01-01"),
    cnesstExpiryDate: utc("2027-01-01"),
    revenuQuebecExpiryDate: utc("2027-01-01"),
    status: "active",
    ...overrides,
  };
}

describe("documentCompliance", () => {
  it("marque une date absente comme manquante", () => {
    expect(documentCompliance(null, TODAY)).toBe("missing");
  });

  it("marque la veille comme expirée et le jour même comme bientôt", () => {
    expect(documentCompliance(utc("2026-06-14"), TODAY)).toBe("expired");
    expect(documentCompliance(utc("2026-06-15"), TODAY)).toBe("expiring_soon");
  });

  it("reste bientôt jusqu'au 30e jour, puis conforme", () => {
    expect(documentCompliance(utc("2026-07-15"), TODAY)).toBe("expiring_soon");
    expect(documentCompliance(utc("2026-07-16"), TODAY)).toBe("compliant");
  });
});

describe("assessCompliance", () => {
  it("est conforme quand les quatre documents dépassent 30 jours", () => {
    const result = assessCompliance(dates(), TODAY);
    expect(result.overall).toBe("compliant");
    expect(result.blocksPayment).toBe(false);
    expect(result.blockingReasons).toEqual([]);
  });

  it("fait primer l'expiration sur un document manquant", () => {
    const result = assessCompliance(
      dates({
        rbqExpiryDate: utc("2026-01-01"),
        insuranceExpiryDate: null,
        cnesstExpiryDate: utc("2026-07-01"),
      }),
      TODAY
    );
    expect(result.overall).toBe("expired");
    expect(result.documents.insurance).toBe("missing");
    expect(result.documents.cnesst).toBe("expiring_soon");
    expect(result.blocksPayment).toBe(true);
    expect(result.blockingReasons.some((reason) => reason.includes("RBQ"))).toBe(true);
    expect(result.cautionReasons.some((reason) => reason.includes("CNESST"))).toBe(true);
  });

  it("bloque le paiement d'un sous-traitant suspendu même si les documents sont valides", () => {
    const result = assessCompliance(dates({ status: "suspended" }), TODAY);
    expect(result.overall).toBe("compliant");
    expect(result.blocksPayment).toBe(true);
    expect(result.blockingReasons).toContain("Sous-traitant suspendu.");
  });
});

describe("summarizeCompliance", () => {
  it("regroupe les alertes expirées avant les renouvellements", () => {
    const summary = summarizeCompliance(
      [
        {
          id: "sub_ok",
          companyName: "Alpha",
          trade: "Peintre",
          ...dates(),
        },
        {
          id: "sub_late",
          companyName: "Zéphyr",
          trade: "Électricien",
          ...dates({ rbqExpiryDate: utc("2026-06-01") }),
        },
      ],
      TODAY
    );
    expect(summary.total).toBe(2);
    expect(summary.compliant).toBe(1);
    expect(summary.expired).toBe(1);
    expect(summary.blocked).toBe(1);
    expect(summary.alerts[0]?.severity).toBe("block");
    expect(summary.alerts[0]?.companyName).toBe("Zéphyr");
    expect(summary.alerts.some((alert) => alert.severity === "caution")).toBe(false);
  });
});
