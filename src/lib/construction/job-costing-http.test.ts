import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireCompanyContext = vi.fn();
const requireCompanyPlanFeature = vi.fn();

vi.mock("@/lib/auth/require-company", () => ({
  requireCompanyContext: (...args: unknown[]) => requireCompanyContext(...args),
}));

vi.mock("@/lib/billing/require-plan-server", () => ({
  requireCompanyPlanFeature: (...args: unknown[]) => requireCompanyPlanFeature(...args),
}));

import {
  constructionErrorStatus,
  requireConstructionCompany,
} from "@/lib/construction/job-costing-http";

describe("construction job costing http gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns the session failure without checking the plan", async () => {
    const unauthorized = NextResponse.json({ error: "Connexion requise" }, { status: 401 });
    requireCompanyContext.mockResolvedValue(unauthorized);
    const result = await requireConstructionCompany();
    expect(result).toBe(unauthorized);
    expect(requireCompanyPlanFeature).not.toHaveBeenCalled();
  });

  it("returns the plan denial for the session company", async () => {
    const denied = NextResponse.json({ error: "plan" }, { status: 403 });
    requireCompanyContext.mockResolvedValue({
      companyId: "company_a",
      session: { companyId: "company_a", email: "a@b.co", role: "COMPANY_ADMIN" },
    });
    requireCompanyPlanFeature.mockResolvedValue(denied);
    const result = await requireConstructionCompany();
    expect(result).toBe(denied);
    expect(requireCompanyPlanFeature).toHaveBeenCalledWith("company_a", "construction_os");
  });

  it("returns the company id when the plan includes construction", async () => {
    requireCompanyContext.mockResolvedValue({
      companyId: "company_a",
      session: { companyId: "company_a", email: "a@b.co", role: "COMPANY_ADMIN" },
    });
    requireCompanyPlanFeature.mockResolvedValue(null);
    await expect(requireConstructionCompany()).resolves.toEqual({ companyId: "company_a" });
  });

  it("maps not-found and conflicts to the right status", () => {
    expect(constructionErrorStatus("Fournisseur introuvable.")).toBe(404);
    expect(constructionErrorStatus("Ce numéro de bon de commande existe déjà.")).toBe(409);
    expect(constructionErrorStatus("DATABASE_URL requis.")).toBe(503);
    expect(constructionErrorStatus("Montant de dépense invalide.")).toBe(400);
  });
});
