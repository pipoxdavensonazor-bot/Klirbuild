import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requirePermission = vi.fn();
const requireSession = vi.fn();

vi.mock("@/lib/auth/require-permission", () => ({
  requirePermission: (...args: unknown[]) => requirePermission(...args),
  hasPermission: () => true,
  forbiddenResponse: (message = "Permission refusée.") =>
    NextResponse.json({ error: message }, { status: 403 }),
}));
vi.mock("@/lib/auth/auth-service", () => ({
  requireSession: (...args: unknown[]) => requireSession(...args),
  hasDatabase: () => true,
}));
vi.mock("@/lib/email/company-email", () => ({
  ensureCompanyInboxEmail: async () => undefined,
  inboundEmailDomain: () => "inbox.klirline.ca",
  normalizeCompanyInboxInput: () => ({ ok: false, error: "x" }),
}));

const company = { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() };
vi.mock("@/lib/db", () => ({ prisma: { company } }));

const { PATCH } = await import("@/app/api/company/route");

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/company", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  requirePermission.mockResolvedValue({ companyId: "co_1", session: {} });
  company.findUnique.mockResolvedValue({ id: "co_1", inboxEmail: "a@inbox.klirline.ca", marketRegion: "CA-QC" });
  company.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "co_1",
    ...data,
  }));
});

describe("PATCH /api/company — marketRegion", () => {
  it.each([
    "CA-QC", "CA-ON", "US-FL", "US-NY", "US-TX", "US-CA", "US-GA",
    "CB-HT", "CB-DO", "CB-JM", "CB-TT", "CB-BB", "CB-GD", "CB-LC", "CB-VC",
  ])("persiste le marché %s", async (marketRegion) => {
    const res = await patch({ marketRegion });
    expect(res.status).toBe(200);
    expect(company.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "co_1" },
        data: expect.objectContaining({ marketRegion }),
      })
    );
  });

  it.each(["CA-AB", "FR", "", "us-fl", 12, { id: "US-FL" }])(
    "rejette un marché invalide (%j)",
    async (marketRegion) => {
      const res = await patch({ marketRegion });
      expect(res.status).toBe(400);
      expect(company.update).not.toHaveBeenCalled();
    }
  );
});
