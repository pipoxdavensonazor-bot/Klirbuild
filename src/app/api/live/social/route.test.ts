import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireSession, upsert, findMany, companyFind } = vi.hoisted(() => ({
  requireSession: vi.fn(),
  upsert: vi.fn(),
  findMany: vi.fn(),
  companyFind: vi.fn(),
}));

vi.mock("@/lib/auth/auth-service", () => ({
  requireSession: () => requireSession(),
  hasDatabase: () => true,
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    company: { findUnique: (...a: unknown[]) => companyFind(...a) },
    socialAccountConnection: {
      upsert: (...a: unknown[]) => upsert(...a),
      findMany: (...a: unknown[]) => findMany(...a),
      updateMany: vi.fn(),
    },
  },
}));
vi.mock("@/lib/storage/kv", () => ({ getUploadsKv: async () => null }));
vi.mock("@/lib/social-ads/zernio-service", () => ({
  isZernioEnabled: () => false,
  getZernioConnectUrl: vi.fn(),
  publishViaZernio: vi.fn(),
}));
vi.mock("@/lib/social-ads/zernio-connections-service", () => ({
  ensureConnectionSlot: vi.fn(),
}));

import { GET, POST } from "@/app/api/live/social/route";

const KEY = "ROUTE-SECRET-KEY-999";

function post(body: unknown) {
  return POST(
    new Request("https://klirline.app/api/live/social", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

describe("/api/live/social (mode gratuit)", () => {
  beforeEach(() => {
    requireSession
      .mockReset()
      .mockResolvedValue({ companyId: "co_1", role: "COMPANY_ADMIN", email: "a@b.ca" });
    upsert.mockReset().mockResolvedValue({});
    findMany.mockReset().mockResolvedValue([]);
    companyFind.mockReset().mockResolvedValue({ name: "Dave" });
  });

  it("requires a session", async () => {
    requireSession.mockResolvedValue(NextResponse.json({ error: "no" }, { status: 401 }));
    expect((await GET()).status).toBe(401);
    expect((await post({ action: "connect_free" })).status).toBe(401);
  });

  it("refuses roles without live/meetings host permission", async () => {
    requireSession.mockResolvedValue({ companyId: "co_1", role: "EMPLOYEE" });
    expect((await post({ action: "connect_free", platform: "youtube", handle: "x" })).status).toBe(
      403
    );
    expect(upsert).not.toHaveBeenCalled();
  });

  it("oauth_url never redirects to klirline.ca when Zernio is off", async () => {
    const res = await post({ action: "oauth_url", platform: "instagram" });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data).toMatchObject({ freeConnect: true, platform: "instagram", provider: "free" });
    expect(JSON.stringify(data)).not.toContain("klirline.ca");
    expect(data.oauthUrl).toBeUndefined();
  });

  it("connect_free saves, scopes to the session company and masks the stream key", async () => {
    const res = await post({
      action: "connect_free",
      platform: "youtube",
      handle: "Ma Chaîne",
      rtmpUrl: "rtmps://a.rtmp.youtube.com/live2",
      streamKey: KEY,
      companyId: "co_evil",
    });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(upsert.mock.calls[0]![0].create.companyId).toBe("co_1");
    const yt = data.destinations.find((d: { platform: string }) => d.platform === "youtube");
    expect(yt.hasStreamKey).toBe(true);
    expect(JSON.stringify(data)).not.toContain(KEY);
    const get = await (await GET()).json();
    expect(JSON.stringify(get)).not.toContain(KEY);
    expect(get.provider).toBe("free");
  });

  it("rejects javascript: / private schemes and unknown platforms", async () => {
    const bad = await post({
      action: "connect_free",
      platform: "youtube",
      handle: "x",
      profileUrl: "javascript:alert(1)",
    });
    expect(bad.status).toBe(400);
    const badRtmp = await post({
      action: "save_rtmp",
      platform: "youtube",
      rtmpUrl: "https://evil.example.com",
    });
    expect(badRtmp.status).toBe(400);
    const badPlatform = await post({ action: "connect_free", platform: "myspace", handle: "x" });
    expect(badPlatform.status).toBe(400);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("announce returns a copyable text (no Zernio) and rejects non-https live URLs", async () => {
    findMany.mockResolvedValue([{ id: "a1", platform: "youtube", status: "connected" }]);
    const bad = await post({
      action: "announce",
      platforms: ["youtube"],
      liveUrl: "javascript:alert(1)",
    });
    expect(bad.status).toBe(400);
    const ok = await post({
      action: "announce",
      platforms: ["youtube"],
      liveUrl: "https://klirline.app/live/mon-live",
      title: "Visite",
    });
    const data = await ok.json();
    expect(ok.status).toBe(200);
    expect(data.simulated).toBe(true);
    expect(data.content).toContain("https://klirline.app/live/mon-live");
    expect(data.message).not.toMatch(/ZERNIO_API_KEY/);
  });
});
