import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";

const m = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  sendEmail: vi.fn(),
  logEmail: vi.fn(),
  access: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    constructionClientPortalLink: {
      findFirst: (...a: unknown[]) => m.findFirst(...a),
      updateMany: (...a: unknown[]) => m.updateMany(...a),
    },
  },
}));
vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
vi.mock("@/lib/construction/require-construction", () => ({
  requireConstructionAccess: () => m.access(),
}));
vi.mock("@/lib/email/email-service", () => ({
  sendEmail: (...a: unknown[]) => m.sendEmail(...a),
  logEmail: (...a: unknown[]) => m.logEmail(...a),
}));
vi.mock("@/lib/email/company-email", () => ({
  getCompanyEmailContext: async () => ({ logicalFrom: "demo@klirline.ca" }),
}));

import {
  buildPortalEmail,
  parsePortalSendRequest,
  portalTokenMatchesHash,
  sendPortalLinkEmail,
} from "@/lib/construction/client-portal-send";
import { sendPortalLinkResponse } from "@/lib/construction/client-portal-http";

const TOKEN = "A".repeat(42) + "b";
const OTHER = "B".repeat(43);
const HASH = createHash("sha256").update(TOKEN).digest("hex");
const LINK_ID = "clx0portal12345";

function row(over: Record<string, unknown> = {}) {
  return {
    id: LINK_ID,
    companyId: "co1",
    tokenHash: HASH,
    revokedAt: null,
    expiresAt: null,
    job: { name: "Rénovation <cuisine>", number: "CH-01" },
    company: { name: "Constructions & Fils" },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.access.mockResolvedValue({ companyId: "co1", email: "a@b.c", role: "COMPANY_ADMIN" });
  m.findFirst.mockResolvedValue(row());
  m.updateMany.mockResolvedValue({ count: 1 });
  m.sendEmail.mockResolvedValue({ delivered: true, providerId: "re_1" });
  m.logEmail.mockResolvedValue({});
});

describe("parsePortalSendRequest", () => {
  it("valide le destinataire et le jeton", () => {
    expect(parsePortalSendRequest({ to: "client@example.com", token: TOKEN }).ok).toBe(true);
    expect(parsePortalSendRequest({ to: "pas-un-email" }).ok).toBe(false);
    expect(parsePortalSendRequest({ to: "a..b@example.com" }).ok).toBe(false);
    expect(parsePortalSendRequest({ to: "client@example.com", token: "court" }).ok).toBe(false);
    expect(parsePortalSendRequest({ to: "client@example.com", message: "x".repeat(2001) }).ok).toBe(false);
    expect(parsePortalSendRequest({ to: "client@example.com", extra: 1 }).ok).toBe(false);
    expect(parsePortalSendRequest(null).ok).toBe(false);
  });
});

describe("portalTokenMatchesHash", () => {
  it("accepte le bon jeton et refuse un autre", () => {
    expect(portalTokenMatchesHash(TOKEN, HASH)).toBe(true);
    expect(portalTokenMatchesHash(OTHER, HASH)).toBe(false);
    expect(portalTokenMatchesHash(TOKEN, "zz")).toBe(false);
  });
});

describe("buildPortalEmail", () => {
  it("échappe entièrement le HTML du message et des noms", () => {
    const mail = buildPortalEmail({
      companyName: "Constructions & Fils",
      jobName: "Rénovation <cuisine>",
      jobNumber: "CH-01",
      portalUrl: `https://klirline.app/portal/construction/${TOKEN}`,
      message: `<script>alert("x")</script> & 'ok'`,
      expiresAt: null,
    });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;ok&#39;");
    expect(mail.html).toContain("Constructions &amp; Fils");
    expect(mail.text).toContain("<script>");
  });

  it("échappe le nom du chantier dans le message par défaut", () => {
    const mail = buildPortalEmail({
      companyName: "Cie",
      jobName: "<img src=x onerror=alert(1)>",
      jobNumber: "",
      portalUrl: "https://klirline.app/portal/construction/x",
      expiresAt: null,
    });
    expect(mail.html).not.toContain("<img");
  });
});

describe("sendPortalLinkEmail", () => {
  it("envoie avec le jeton fourni s'il correspond au hash", async () => {
    const res = await sendPortalLinkEmail("co1", LINK_ID, { to: "c@example.com", token: TOKEN });
    expect(res).toMatchObject({ ok: true, delivered: true, regenerated: false });
    expect(m.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: LINK_ID, companyId: "co1" } })
    );
    const sent = m.sendEmail.mock.calls[0][0] as { html: string; to: string };
    expect(sent.to).toBe("c@example.com");
    expect(sent.html).toContain(`/portal/construction/${TOKEN}`);
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.logEmail).toHaveBeenCalled();
  });

  it("refuse un jeton qui ne correspond pas", async () => {
    const res = await sendPortalLinkEmail("co1", LINK_ID, { to: "c@example.com", token: OTHER });
    expect(res).toMatchObject({ code: "CONFLICT" });
    expect(m.sendEmail).not.toHaveBeenCalled();
  });

  it("demande confirmation si le jeton n'est plus disponible", async () => {
    const res = await sendPortalLinkEmail("co1", LINK_ID, { to: "c@example.com" });
    expect(res).toMatchObject({ code: "CONFLICT", needsRegeneration: true });
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.sendEmail).not.toHaveBeenCalled();
  });

  it("régénère après confirmation et renvoie le nouveau jeton", async () => {
    const res = await sendPortalLinkEmail("co1", LINK_ID, {
      to: "c@example.com",
      regenerateIfNeeded: true,
    });
    expect(res).toMatchObject({ ok: true, regenerated: true });
    const token = (res as { token: string }).token;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(token).not.toBe(TOKEN);
    const data = (m.updateMany.mock.calls[0][0] as { data: { tokenHash: string } }).data;
    expect(data.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect((m.sendEmail.mock.calls[0][0] as { html: string }).html).toContain(token);
  });

  it("refuse un lien révoqué ou expiré et un lien d'une autre entreprise", async () => {
    m.findFirst.mockResolvedValueOnce(row({ revokedAt: new Date() }));
    expect(await sendPortalLinkEmail("co1", LINK_ID, { to: "c@example.com", token: TOKEN })).toMatchObject({ code: "CONFLICT" });
    m.findFirst.mockResolvedValueOnce(row({ expiresAt: new Date(Date.now() - 1000) }));
    expect(await sendPortalLinkEmail("co1", LINK_ID, { to: "c@example.com", token: TOKEN })).toMatchObject({ code: "CONFLICT" });
    m.findFirst.mockResolvedValueOnce(null);
    expect(await sendPortalLinkEmail("co2", LINK_ID, { to: "c@example.com", token: TOKEN })).toMatchObject({ code: "NOT_FOUND" });
    expect(m.sendEmail).not.toHaveBeenCalled();
  });

  it("signale l'envoi simulé avec le lien mailto", async () => {
    m.sendEmail.mockResolvedValueOnce({ delivered: false, simulated: true, mailto: "mailto:c@example.com" });
    expect(await sendPortalLinkEmail("co1", LINK_ID, { to: "c@example.com", token: TOKEN })).toMatchObject({
      ok: true,
      simulated: true,
      mailto: "mailto:c@example.com",
    });
  });
});

describe("POST /api/construction/client-portal/[id]/send", () => {
  const req = (body: unknown) =>
    new Request("https://klirline.app/api/construction/client-portal/x/send", {
      method: "POST",
      body: JSON.stringify(body),
    });

  it("refuse sans accès Construction OS", async () => {
    const { NextResponse } = await import("next/server");
    m.access.mockResolvedValueOnce(NextResponse.json({ error: "non" }, { status: 403 }));
    const res = await sendPortalLinkResponse(LINK_ID, req({ to: "c@example.com", token: TOKEN }));
    expect(res.status).toBe(403);
  });

  it("renvoie 400 pour un destinataire invalide", async () => {
    const res = await sendPortalLinkResponse(LINK_ID, req({ to: "nope" }));
    expect(res.status).toBe(400);
  });

  it("renvoie 409 + needsRegeneration sans jeton", async () => {
    const res = await sendPortalLinkResponse(LINK_ID, req({ to: "c@example.com" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ needsRegeneration: true });
  });

  it("renvoie 200 quand l'envoi réussit", async () => {
    const res = await sendPortalLinkResponse(LINK_ID, req({ to: "c@example.com", token: TOKEN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, delivered: true });
  });
});
