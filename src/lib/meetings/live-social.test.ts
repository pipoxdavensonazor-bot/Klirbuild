import { beforeEach, describe, expect, it, vi } from "vitest";

const { upsert, findMany, updateMany } = vi.hoisted(() => ({
  upsert: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    socialAccountConnection: {
      upsert: (...a: unknown[]) => upsert(...a),
      findMany: (...a: unknown[]) => findMany(...a),
      updateMany: (...a: unknown[]) => updateMany(...a),
    },
  },
}));
vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
// Pas de KV Cloudflare en test : le module utilise son stockage mémoire.
vi.mock("@/lib/storage/kv", () => ({ getUploadsKv: async () => null }));

import {
  connectFreeAccount,
  disconnectFreeAccount,
  listLiveSocialDestinations,
} from "@/lib/meetings/live-social";

const SECRET_KEY = "SUPER-SECRET-STREAM-KEY-123";

describe("connectFreeAccount (mode gratuit, sans Zernio)", () => {
  beforeEach(() => {
    upsert.mockReset().mockResolvedValue({});
    findMany.mockReset().mockResolvedValue([]);
    updateMany.mockReset().mockResolvedValue({ count: 1 });
  });

  it("saves the page name scoped to the company and never returns the stream key", async () => {
    const res = await connectFreeAccount("co_1", "youtube", {
      handle: "Ma Chaîne",
      profileUrl: "https://www.youtube.com/@machaine",
      rtmpUrl: "rtmps://a.rtmp.youtube.com/live2",
      streamKey: SECRET_KEY,
    });
    expect(res).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledTimes(1);
    const arg = upsert.mock.calls[0]![0];
    expect(arg.where).toEqual({ companyId_platform: { companyId: "co_1", platform: "youtube" } });
    expect(arg.create.companyId).toBe("co_1");
    expect(arg.create.status).toBe("connected");
    expect(JSON.stringify(arg)).not.toContain(SECRET_KEY);

    findMany.mockResolvedValue([
      {
        id: "acc_1",
        platform: "youtube",
        accountName: "Ma Chaîne",
        handle: "Ma Chaîne",
        status: "connected",
      },
    ]);
    const list = await listLiveSocialDestinations("co_1");
    const yt = list.find((d) => d.platform === "youtube")!;
    expect(yt.status).toBe("connected");
    expect(yt.hasStreamKey).toBe(true);
    expect(yt.rtmpUrl).toBe("rtmps://a.rtmp.youtube.com/live2");
    expect(yt.profileUrl).toBe("https://www.youtube.com/@machaine");
    expect(JSON.stringify(list)).not.toContain(SECRET_KEY);
    expect(list.map((d) => d.platform)).toContain("linkedin");
  });

  it("pre-fills the official RTMP URL when none is provided", async () => {
    await connectFreeAccount("co_2", "facebook", { handle: "Ma Page" });
    const list = await listLiveSocialDestinations("co_2");
    expect(list.find((d) => d.platform === "facebook")!.rtmpUrl).toBe(
      "rtmps://live-api-s.facebook.com:443/rtmp/"
    );
    expect(list.find((d) => d.platform === "facebook")!.hasStreamKey).toBe(false);
  });

  it.each([
    [{ handle: "" }, /Nom de page/],
    [{ handle: "ok", profileUrl: "javascript:alert(1)" }, /https/],
    [{ handle: "ok", profileUrl: "http://example.com" }, /https/],
    [{ handle: "ok", rtmpUrl: "https://example.com/live" }, /rtmp/],
    [{ handle: "ok", rtmpUrl: "rtmp://127.0.0.1/live" }, /Hôte/],
    [{ handle: "ok", streamKey: "has space" }, /Clé/],
  ])("rejects invalid input %j without touching the database", async (input, err) => {
    const res = await connectFreeAccount("co_3", "youtube", input);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(err);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("keeps companies isolated and clears the key on disconnect", async () => {
    await connectFreeAccount("co_a", "instagram", { handle: "@a", streamKey: SECRET_KEY });
    expect(
      (await listLiveSocialDestinations("co_b")).find((d) => d.platform === "instagram")!
        .hasStreamKey
    ).toBe(false);
    await disconnectFreeAccount("co_a", "instagram");
    expect(updateMany).toHaveBeenCalledWith({
      where: { companyId: "co_a", platform: "instagram" },
      data: { status: "disconnected", connectedAt: null },
    });
    expect(
      (await listLiveSocialDestinations("co_a")).find((d) => d.platform === "instagram")!
        .hasStreamKey
    ).toBe(false);
  });

  it("does not store RTMP data for non-live platforms (Google, Meta Ads)", async () => {
    const res = await connectFreeAccount("co_4", "google", {
      handle: "Google Ads Klirline",
      rtmpUrl: "javascript:bad",
    });
    expect(res.ok).toBe(true);
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});
