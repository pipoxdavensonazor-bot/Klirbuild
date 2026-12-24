import { beforeEach, describe, expect, it, vi } from "vitest";

const requireCompanyContext = vi.fn();
const requireCompanyPlanFeature = vi.fn();
const upsertConstructionEntity = vi.fn();
const deleteConstructionEntity = vi.fn();
const getConstructionWorkspace = vi.fn();

vi.mock("@/lib/auth/require-company", () => ({
  requireCompanyContext: () => requireCompanyContext(),
}));
vi.mock("@/lib/billing/require-plan-server", () => ({
  requireCompanyPlanFeature: (...args: unknown[]) => requireCompanyPlanFeature(...args),
}));
vi.mock("@/lib/construction/construction-service", () => ({
  upsertConstructionEntity: (...args: unknown[]) => upsertConstructionEntity(...args),
  deleteConstructionEntity: (...args: unknown[]) => deleteConstructionEntity(...args),
  getConstructionWorkspace: (...args: unknown[]) => getConstructionWorkspace(...args),
  saveAiSuggestions: vi.fn(),
}));

const company = { findUnique: vi.fn() };
vi.mock("@/lib/db", () => ({ prisma: { company } }));

const { POST } = await import("@/app/api/construction/route");

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/construction", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  requireCompanyContext.mockResolvedValue({ companyId: "co_1", session: {} });
  requireCompanyPlanFeature.mockResolvedValue(null);
  upsertConstructionEntity.mockResolvedValue({ item: {}, workspace: {} });
  deleteConstructionEntity.mockResolvedValue({ ok: true, workspace: {} });
});

describe("POST /api/construction — CCQ réservée au Québec", () => {
  it.each(["ccqWorkers", "ccqDeclarations"])(
    "autorise l'écriture %s sur CA-QC",
    async (entity) => {
      company.findUnique.mockResolvedValue({ marketRegion: "CA-QC" });
      const res = await post({ entity, data: { name: "Test" } });
      expect(res.status).toBe(200);
      expect(upsertConstructionEntity).toHaveBeenCalled();
    }
  );

  it.each(["US-FL", "CA-ON", "CB-HT", "US-NY"])(
    "rejette (403) les écritures CCQ sur %s",
    async (marketRegion) => {
      company.findUnique.mockResolvedValue({ marketRegion });
      for (const entity of ["ccqWorkers", "ccqDeclarations"]) {
        const res = await post({ entity, data: { name: "Test" } });
        expect(res.status).toBe(403);
        const json = await res.json();
        expect(json.error).toMatch(/CCQ.*Québec/);
        const del = await post({ entity, action: "delete", id: "x" });
        expect(del.status).toBe(403);
      }
      expect(upsertConstructionEntity).not.toHaveBeenCalled();
      expect(deleteConstructionEntity).not.toHaveBeenCalled();
    }
  );

  it("n'affecte pas les autres entités hors Québec", async () => {
    company.findUnique.mockResolvedValue({ marketRegion: "US-FL" });
    const res = await post({ entity: "jobs", data: { name: "Job" } });
    expect(res.status).toBe(200);
    expect(upsertConstructionEntity).toHaveBeenCalled();
  });
});
