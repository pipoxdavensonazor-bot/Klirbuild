import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requirePermission = vi.fn();
const hasPermission = vi.fn(() => true);
const hasDatabase = vi.fn(() => true);

vi.mock("@/lib/auth/require-permission", () => ({
  requirePermission: (...a: unknown[]) => requirePermission(...a),
  hasPermission: (...a: unknown[]) => hasPermission(...(a as [])),
}));
vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => hasDatabase() }));

// Faux stockage en mémoire, indexé par companyId comme la vraie table (unique).
const store = new Map<string, Record<string, unknown>>();
const upsert = vi.fn(async ({ where, create, update }: { where: { companyId: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
  const existing = store.get(where.companyId);
  const row = existing ? { ...existing, ...update } : { ...create };
  store.set(where.companyId, row);
  return row;
});
const findUnique = vi.fn(async ({ where }: { where: { companyId: string } }) => store.get(where.companyId) ?? null);
vi.mock("@/lib/db", () => ({
  prisma: { companyPaymentSettings: { upsert: (...a: unknown[]) => upsert(...(a as [never])), findUnique: (...a: unknown[]) => findUnique(...(a as [never])) } },
}));

const { GET, PUT } = await import("@/app/api/company/payment-settings/route");

const ctx = (companyId: string) => ({ session: { companyId, role: "COMPANY_ADMIN" }, companyId });
function put(body: unknown) {
  return PUT(
    new Request("http://localhost/api/company/payment-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

const validBody = {
  interacEmail: "paie@a.ca",
  interacAutodeposit: true,
  bankBeneficiary: "A inc.",
  bankInstitutionNumber: "006",
  bankTransitNumber: "12345",
  bankAccountNumber: "1234567",
};

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  delete process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS;
  hasDatabase.mockReturnValue(true);
  hasPermission.mockReturnValue(true);
  requirePermission.mockResolvedValue(ctx("co_a"));
});

describe("PUT /api/company/payment-settings", () => {
  it("exige company:manage", async () => {
    requirePermission.mockResolvedValue(NextResponse.json({ error: "Permission refusée." }, { status: 403 }));
    const res = await put(validBody);
    expect(res.status).toBe(403);
    expect(requirePermission).toHaveBeenCalledWith("company:manage");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("enregistre avec le companyId de la session, jamais celui du corps", async () => {
    const res = await put({ ...validBody, companyId: "co_b" });
    expect(res.status).toBe(200);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0][0].where).toEqual({ companyId: "co_a" });
    expect(upsert.mock.calls[0][0].create.companyId).toBe("co_a");
    expect(store.has("co_b")).toBe(false);
  });

  it("refuse des données invalides avec 400 et le détail par champ", async () => {
    const res = await put({ ...validBody, bankTransitNumber: "12" });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.errors.bankTransitNumber).toBeTruthy();
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("GET /api/company/payment-settings — isolation entre entreprises", () => {
  it("l'entreprise B ne voit jamais les coordonnées de l'entreprise A", async () => {
    await put(validBody); // A enregistre

    requirePermission.mockResolvedValue(ctx("co_b"));
    const resB = await GET();
    const dataB = await resB.json();
    expect(dataB.settings.bankAccountNumber).toBeNull();
    expect(dataB.settings.interacEmail).toBeNull();
    expect(findUnique).toHaveBeenLastCalledWith(expect.objectContaining({ where: { companyId: "co_b" } }));

    requirePermission.mockResolvedValue(ctx("co_a"));
    const dataA = await (await GET()).json();
    expect(dataA.settings.bankAccountNumber).toBe("1234567"); // en clair pour l'entreprise elle-même
    expect(dataA.canEdit).toBe(true);
  });

  it("expose stripeInvoiceCheckout selon la liste blanche (faux par défaut)", async () => {
    expect((await (await GET()).json()).stripeInvoiceCheckout).toBe(false);
    process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS = "co_a";
    expect((await (await GET()).json()).stripeInvoiceCheckout).toBe(true);
    requirePermission.mockResolvedValue(ctx("co_b"));
    expect((await (await GET()).json()).stripeInvoiceCheckout).toBe(false);
  });
});
