import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requirePermission = vi.fn();
const svc = {
  getConnectStatus: vi.fn(async () => ({ status: "not_connected" })),
  refreshConnectStatus: vi.fn(async () => ({ status: "active" })),
  disconnectConnectAccount: vi.fn(async () => ({ status: "not_connected" })),
  startConnectOnboarding: vi.fn(async () => ({ url: "https://connect.stripe.test/x" })),
  createConnectLoginLink: vi.fn(async () => ({ url: "https://connect.stripe.test/login" })),
};

vi.mock("@/lib/auth/require-permission", () => ({
  requirePermission: (...a: unknown[]) => requirePermission(...a),
}));
vi.mock("@/lib/payments/stripe-connect-service", () => svc);
vi.mock("@/lib/stripe", () => ({ appUrl: () => "https://klirline.app" }));

const main = await import("@/app/api/stripe/connect/route");
const onboard = await import("@/app/api/stripe/connect/onboard/route");
const refresh = await import("@/app/api/stripe/connect/refresh/route");
const login = await import("@/app/api/stripe/connect/login-link/route");

const ctx = { session: { companyId: "co_b", role: "COMPANY_ADMIN" }, companyId: "co_b" };

beforeEach(() => {
  vi.clearAllMocks();
  requirePermission.mockResolvedValue(ctx);
});

describe("routes Stripe Connect", () => {
  it("exigent company:manage (403 sinon)", async () => {
    requirePermission.mockResolvedValue(NextResponse.json({ error: "Permission refusée." }, { status: 403 }));
    expect((await onboard.POST()).status).toBe(403);
    expect((await main.DELETE()).status).toBe(403);
    expect((await login.POST()).status).toBe(403);
    expect((await main.GET(new Request("http://localhost/api/stripe/connect"))).status).toBe(403);
    expect(requirePermission).toHaveBeenCalledWith("company:manage");
    expect(svc.startConnectOnboarding).not.toHaveBeenCalled();
    expect(svc.disconnectConnectAccount).not.toHaveBeenCalled();
  });

  it("utilisent toujours le companyId de la session", async () => {
    await onboard.POST();
    await main.DELETE();
    await login.POST();
    await main.GET(new Request("http://localhost/api/stripe/connect?refresh=1"));
    expect(svc.startConnectOnboarding).toHaveBeenCalledWith("co_b");
    expect(svc.disconnectConnectAccount).toHaveBeenCalledWith("co_b");
    expect(svc.createConnectLoginLink).toHaveBeenCalledWith("co_b");
    expect(svc.refreshConnectStatus).toHaveBeenCalledWith("co_b");
  });

  it("refresh_url : régénère le lien et redirige vers Stripe", async () => {
    const res = await refresh.GET();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://connect.stripe.test/x");
  });

  it("refresh_url sans session : redirige vers la connexion", async () => {
    requirePermission.mockResolvedValue(NextResponse.json({ error: "x" }, { status: 401 }));
    const res = await refresh.GET();
    expect(res.headers.get("location")).toBe("https://klirline.app/login?next=%2Fsettings");
    expect(svc.startConnectOnboarding).not.toHaveBeenCalled();
  });
});
