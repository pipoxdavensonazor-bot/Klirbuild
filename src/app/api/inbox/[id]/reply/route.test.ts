import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requirePermission = vi.fn();
vi.mock("@/lib/auth/require-permission", () => ({
  requirePermission: (...a: unknown[]) => requirePermission(...a),
}));
const replyToEmail = vi.fn();
const prepareReply = vi.fn();
vi.mock("@/lib/email/reply-service", () => ({
  replyToEmail: (...a: unknown[]) => replyToEmail(...a),
  prepareReply: (...a: unknown[]) => prepareReply(...a),
}));

const { GET, POST } = await import("@/app/api/inbox/[id]/reply/route");
const ctx = { params: Promise.resolve({ id: "em1" }) };
const req = (body: unknown) =>
  new Request("http://x/api/inbox/em1/reply", { method: "POST", body: JSON.stringify(body) });

beforeEach(() => vi.clearAllMocks());

describe("/api/inbox/[id]/reply", () => {
  it("sans session ou sans permission : 401/403, aucun envoi", async () => {
    requirePermission.mockResolvedValue(NextResponse.json({ error: "Permission refusée." }, { status: 403 }));
    expect((await POST(req({ body: "x" }), ctx)).status).toBe(403);
    expect((await GET(new Request("http://x"), ctx)).status).toBe(403);
    expect(replyToEmail).not.toHaveBeenCalled();
    expect(prepareReply).not.toHaveBeenCalled();
  });
  it("POST exige crm:write et utilise le companyId de la session (jamais celui du corps)", async () => {
    requirePermission.mockResolvedValue({ companyId: "co_1", session: {} });
    replyToEmail.mockResolvedValue({ ok: true, to: "a@b.ca" });
    const res = await POST(req({ body: "Merci", subject: "Re: X", companyId: "co_EVIL" }), ctx);
    expect(res.status).toBe(200);
    expect(requirePermission).toHaveBeenCalledWith("crm:write");
    expect(replyToEmail).toHaveBeenCalledWith({ companyId: "co_1", emailId: "em1", body: "Merci", subject: "Re: X" });
  });
  it("GET exige crm:read ; 404 si le message n'est pas à cette entreprise", async () => {
    requirePermission.mockResolvedValue({ companyId: "co_2", session: {} });
    prepareReply.mockResolvedValue({ error: "Message introuvable.", notFound: true });
    const res = await GET(new Request("http://x"), ctx);
    expect(requirePermission).toHaveBeenCalledWith("crm:read");
    expect(prepareReply).toHaveBeenCalledWith("co_2", "em1");
    expect(res.status).toBe(404);
  });
  it("erreur métier → 400", async () => {
    requirePermission.mockResolvedValue({ companyId: "co_1", session: {} });
    replyToEmail.mockResolvedValue({ error: "Message requis." });
    expect((await POST(req({ body: "" }), ctx)).status).toBe(400);
  });
});
