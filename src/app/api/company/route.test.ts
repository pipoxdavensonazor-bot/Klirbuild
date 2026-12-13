import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requirePermission = vi.fn();
const hasPermission = vi.fn(() => true);
const requireSession = vi.fn();
const hasDatabase = vi.fn(() => true);

vi.mock("@/lib/auth/require-permission", () => ({
  requirePermission: (...args: unknown[]) => requirePermission(...args),
  hasPermission: (...args: unknown[]) => hasPermission(...(args as [])),
  forbiddenResponse: (message = "Permission refusée.") =>
    NextResponse.json({ error: message }, { status: 403 }),
}));

vi.mock("@/lib/auth/auth-service", () => ({
  requireSession: (...args: unknown[]) => requireSession(...args),
  hasDatabase: () => hasDatabase(),
}));

const company = {
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
};

vi.mock("@/lib/db", () => ({ prisma: { company } }));

const { GET, PATCH } = await import("@/app/api/company/route");

const adminCtx = {
  session: { email: "admin@dave.test", companyId: "co_dave", role: "COMPANY_ADMIN" },
  companyId: "co_dave",
};

function row(inboxEmail: string) {
  return {
    id: "co_dave",
    name: "Adm Klirbuild",
    email: "dave@example.com",
    phone: null,
    website: null,
    emailFrom: "dave@example.com",
    inboxEmail,
    emailSenderName: "Klirline",
    employerBn: null,
    logoUrl: null,
    brandingPrimary: "#004F6E",
    brandingAccent: "#D4AF37",
    plan: "starter",
    subscriptionStatus: "trialing",
    marketRegion: "CA-QC",
    enabledModules: [],
  };
}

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
  hasDatabase.mockReturnValue(true);
  hasPermission.mockReturnValue(true);
  requirePermission.mockResolvedValue(adminCtx);
  requireSession.mockResolvedValue(adminCtx.session);
  // ensureCompanyInboxEmail: adresse déjà sur le domaine plateforme.
  company.findUnique.mockResolvedValue({
    ...row("dave@inbox.klirline.ca"),
  });
  company.findFirst.mockResolvedValue(null);
  company.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
    row((data.inboxEmail as string) ?? "dave@inbox.klirline.ca")
  );
});

describe("GET /api/company", () => {
  it("renvoie le domaine de réception actif", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.inboxDomain).toBe("inbox.klirline.ca");
    expect(data.company.inboxEmail).toBe("dave@inbox.klirline.ca");
  });
});

describe("PATCH /api/company — boîte de réception", () => {
  it("permet à un admin de changer l'adresse de sa propre entreprise", async () => {
    const res = await patch({ name: "Adm Klirbuild", inboxEmail: "adm-klirbuild@inbox.klirline.ca" });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.company.inboxEmail).toBe("adm-klirbuild@inbox.klirline.ca");
    expect(data.inboxDomain).toBe("inbox.klirline.ca");
    expect(company.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "co_dave" },
        data: expect.objectContaining({ inboxEmail: "adm-klirbuild@inbox.klirline.ca" }),
      })
    );
    expect(company.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: "co_dave" } }),
      })
    );
  });

  it("accepte inboxLocalPart", async () => {
    const res = await patch({ inboxLocalPart: "Adm-KlirBuild" });
    expect(res.status).toBe(200);
    expect(company.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ inboxEmail: "adm-klirbuild@inbox.klirline.ca" }),
      })
    );
  });

  it("ignore un companyId fourni dans le corps (portée = session)", async () => {
    await patch({ companyId: "co_other", inboxEmail: "adm-klirbuild" });
    expect(company.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "co_dave" } })
    );
  });

  it("ne réécrit pas l'adresse si elle est inchangée", async () => {
    const res = await patch({ inboxEmail: "DAVE@inbox.klirline.ca" });
    expect(res.status).toBe(200);
    expect(company.findFirst).not.toHaveBeenCalled();
    const arg = company.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.inboxEmail).toBeUndefined();
  });

  it("renvoie 409 si l'adresse est prise par une autre entreprise", async () => {
    company.findFirst.mockResolvedValue({ id: "co_other" });
    const res = await patch({ inboxEmail: "autre-entreprise" });
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.error).toBe(
      "Cette adresse de boîte de réception est déjà utilisée par une autre entreprise."
    );
    expect(company.update).not.toHaveBeenCalled();
  });

  it("renvoie 400 sur une saisie invalide (domaine, réservé, format, vide)", async () => {
    for (const bad of ["dave@gmail.com", "postmaster", "a", "-x", ""]) {
      const res = await patch({ inboxEmail: bad });
      expect(res.status, bad).toBe(400);
      const data = await res.json();
      expect(typeof data.error).toBe("string");
    }
    expect(company.update).not.toHaveBeenCalled();
  });

  it("propage le refus d'autorisation (employé sans company:manage)", async () => {
    requirePermission.mockResolvedValue(
      NextResponse.json({ error: "Permission refusée." }, { status: 403 })
    );
    const res = await patch({ inboxEmail: "adm-klirbuild" });
    expect(res.status).toBe(403);
    expect(company.update).not.toHaveBeenCalled();
  });
});
