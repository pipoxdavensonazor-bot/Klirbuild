import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  postFind,
  postCreate,
  notifFind,
  notifCreate,
  liveFindMany,
  accountFindMany,
  campaignFindFirst,
  campaignCreate,
  campaignUpdate,
  companyFind,
  publishViaZernio,
  zernioEnabled,
} = vi.hoisted(() => ({
  postFind: vi.fn(),
  postCreate: vi.fn(),
  notifFind: vi.fn(),
  notifCreate: vi.fn(),
  liveFindMany: vi.fn(),
  accountFindMany: vi.fn(),
  campaignFindFirst: vi.fn(),
  campaignCreate: vi.fn(),
  campaignUpdate: vi.fn(),
  companyFind: vi.fn(),
  publishViaZernio: vi.fn(),
  zernioEnabled: { value: false },
}));

vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
vi.mock("@/lib/db", () => ({
  prisma: {
    feedPost: {
      findFirst: (...a: unknown[]) => postFind(...a),
      create: (...a: unknown[]) => postCreate(...a),
    },
    notification: {
      findFirst: (...a: unknown[]) => notifFind(...a),
      create: (...a: unknown[]) => notifCreate(...a),
    },
    liveSession: { findMany: (...a: unknown[]) => liveFindMany(...a) },
    socialAccountConnection: { findMany: (...a: unknown[]) => accountFindMany(...a) },
    socialAdCampaignRecord: {
      findFirst: (...a: unknown[]) => campaignFindFirst(...a),
      create: (...a: unknown[]) => campaignCreate(...a),
      update: (...a: unknown[]) => campaignUpdate(...a),
    },
    company: { findUnique: (...a: unknown[]) => companyFind(...a) },
  },
}));
vi.mock("@/lib/social-ads/zernio-service", () => ({
  isZernioEnabled: () => zernioEnabled.value,
  publishViaZernio: (...a: unknown[]) => publishViaZernio(...a),
}));

import { announceLiveStarted, listActiveLives } from "@/lib/meetings/live-announce-service";

const live = {
  id: "l1",
  companyId: "c1",
  title: "Visite",
  audience: "public",
  slug: "visite",
  shareToken: "tok",
  clientIds: [],
};

const freeAccounts = [
  { id: "acc-fb", platform: "facebook", status: "connected", managedBy: "free", zernioAccountId: null },
  { id: "acc-li", platform: "linkedin", status: "connected", managedBy: "free", zernioAccountId: null },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  zernioEnabled.value = false;
  delete process.env.ZERNIO_API_KEY;
  postFind.mockResolvedValue(null);
  notifFind.mockResolvedValue(null);
  notifCreate.mockResolvedValue({ id: "n1" });
  accountFindMany.mockResolvedValue([]);
  campaignFindFirst.mockResolvedValue(null);
  campaignCreate.mockResolvedValue({ id: "camp" });
  campaignUpdate.mockResolvedValue({ id: "camp" });
  companyFind.mockResolvedValue({ name: "Constructions ABC" });
});

afterEach(() => {
  zernioEnabled.value = false;
});

describe("announceLiveStarted", () => {
  it("creates a feed post and a notification when the live starts", async () => {
    const res = await announceLiveStarted(live, { id: "a@b.c", name: "a@b.c" });
    expect(res.postCreated).toBe(true);
    expect(res.notified).toBe(true);
    expect(postCreate.mock.calls[0]![0].data).toMatchObject({
      companyId: "c1",
      liveSessionId: "l1",
      audience: "public",
      authorName: "a@b.c",
    });
    expect(notifCreate.mock.calls[0]![0].data).toMatchObject({
      companyId: "c1",
      href: "/feed?live=l1",
    });
  });

  it("is idempotent: no duplicate post or notification", async () => {
    postFind.mockResolvedValue({ id: "p1" });
    notifFind.mockResolvedValue({ id: "n1" });
    const res = await announceLiveStarted(live);
    expect(res.postCreated).toBe(false);
    expect(res.notified).toBe(false);
    expect(postCreate).not.toHaveBeenCalled();
    expect(notifCreate).not.toHaveBeenCalled();
  });

  it("never throws when the announcement fails (starting a live must not fail)", async () => {
    postFind.mockRejectedValue(new Error("db down"));
    const res = await announceLiveStarted(live);
    expect(res.postCreated).toBe(false);
    expect(res.notified).toBe(false);
  });

  it("still succeeds when only the notification insert fails", async () => {
    notifCreate.mockRejectedValue(new Error("boom"));
    const res = await announceLiveStarted(live);
    expect(res.postCreated).toBe(true);
  });
});

describe("announceLiveStarted → comptes Marketing connectés", () => {
  it("annonce automatiquement sur tous les comptes connectés, sans ZERNIO_API_KEY (mode direct inclus)", async () => {
    accountFindMany.mockResolvedValue(freeAccounts);
    const res = await announceLiveStarted(live);
    expect(accountFindMany.mock.calls[0]![0].where).toMatchObject({
      companyId: "c1",
      status: "connected",
    });
    expect(res.marketing.connectedCount).toBe(2);
    expect(res.marketing.announcedCount).toBe(2);
    expect(res.marketing.readyCount).toBe(2);
    expect(res.marketing.items.map((i) => i.label)).toEqual(["Facebook", "LinkedIn"]);
    expect(res.marketing.liveUrl).toBe("https://klirline.app/live/visite");
    expect(res.marketing.summary).toContain("Annoncé sur 2 compte(s) connecté(s)");
    expect(publishViaZernio).not.toHaveBeenCalled();
    // Trace en base Marketing : texte + lien
    expect(campaignCreate).toHaveBeenCalledTimes(2);
    expect(campaignCreate.mock.calls[0]![0].data).toMatchObject({
      companyId: "c1",
      accountId: "acc-fb",
      name: "Annonce live l1",
      objective: "live_announce",
      publishMode: "auto_ready",
    });
    expect(campaignCreate.mock.calls[0]![0].data.content).toContain("https://klirline.app/live/visite");
    // Résumé dans la notification interne
    expect(notifCreate.mock.calls[0]![0].data.body).toContain("Marketing :");
  });

  it("publie directement quand une connexion API active est reliée au compte", async () => {
    zernioEnabled.value = true;
    accountFindMany.mockResolvedValue([
      { id: "acc-fb", platform: "facebook", status: "connected", managedBy: "zernio", zernioAccountId: "z1" },
      freeAccounts[1],
    ]);
    publishViaZernio.mockResolvedValue({ campaigns: [], publishedCount: 1 });
    const res = await announceLiveStarted(live);
    expect(publishViaZernio).toHaveBeenCalledTimes(1);
    expect(publishViaZernio.mock.calls[0]![2]).toMatchObject({ accountIds: ["acc-fb"], mode: "now" });
    expect(res.marketing.items.find((i) => i.platform === "facebook")?.status).toBe("published");
    expect(res.marketing.items.find((i) => i.platform === "linkedin")?.status).toBe("ready");
    expect(res.marketing.summary).toContain("Annoncé automatiquement sur Facebook");
  });

  it("ne bloque pas le démarrage du live si une plateforme échoue", async () => {
    zernioEnabled.value = true;
    accountFindMany.mockResolvedValue([
      { id: "acc-fb", platform: "facebook", status: "connected", managedBy: "zernio", zernioAccountId: "z1" },
      { id: "acc-yt", platform: "youtube", status: "connected", managedBy: "zernio", zernioAccountId: "z2" },
    ]);
    publishViaZernio
      .mockRejectedValueOnce(new Error("facebook down"))
      .mockResolvedValueOnce({ campaigns: [], publishedCount: 1 });
    const res = await announceLiveStarted(live);
    expect(res.postCreated).toBe(true);
    expect(res.marketing.items.find((i) => i.platform === "facebook")?.status).toBe("failed");
    expect(res.marketing.items.find((i) => i.platform === "youtube")?.status).toBe("published");
    // L'annonce en échec reste enregistrée pour partage en 1 clic
    expect(campaignCreate).toHaveBeenCalledTimes(2);
  });

  it("ne bloque pas le live si la lecture des comptes Marketing échoue", async () => {
    accountFindMany.mockRejectedValue(new Error("db"));
    const res = await announceLiveStarted(live);
    expect(res.postCreated).toBe(true);
    expect(res.marketing.announcedCount).toBe(0);
  });

  it("est idempotent : 0 doublon si déclenché deux fois pour le même live", async () => {
    accountFindMany.mockResolvedValue(freeAccounts);
    const stored = new Map<string, { id: string; status: string; publishMode: string }>();
    campaignFindFirst.mockImplementation(async (args: { where: { accountId: string; name: string } }) => {
      return stored.get(`${args.where.accountId}:${args.where.name}`) ?? null;
    });
    campaignCreate.mockImplementation(async (args: { data: { accountId: string; name: string; status: string; publishMode: string } }) => {
      const row = { id: `c-${stored.size}`, status: args.data.status, publishMode: args.data.publishMode };
      stored.set(`${args.data.accountId}:${args.data.name}`, row);
      return row;
    });

    const first = await announceLiveStarted(live);
    postFind.mockResolvedValue({ id: "p1" });
    notifFind.mockResolvedValue({ id: "n1" });
    const second = await announceLiveStarted(live);

    expect(first.marketing.announcedCount).toBe(2);
    expect(second.marketing.announcedCount).toBe(2);
    expect(second.marketing.items.every((i) => i.duplicate)).toBe(true);
    expect(campaignCreate).toHaveBeenCalledTimes(2);
    expect(stored.size).toBe(2);
  });

  it("n'annonce pas à l'extérieur un live réservé à l'équipe", async () => {
    accountFindMany.mockResolvedValue(freeAccounts);
    const res = await announceLiveStarted({ ...live, audience: "company" });
    expect(res.marketing.skippedInternal).toBe(true);
    expect(accountFindMany).not.toHaveBeenCalled();
    expect(campaignCreate).not.toHaveBeenCalled();
  });

  it("signale l'absence de comptes Marketing connectés", async () => {
    const res = await announceLiveStarted(live);
    expect(res.marketing.connectedCount).toBe(0);
    expect(res.marketing.summary).toContain("Aucun compte Marketing connecté");
  });
});

describe("listActiveLives", () => {
  it("returns only live sessions as banner summaries", async () => {
    liveFindMany.mockResolvedValue([
      { id: "l1", title: "Visite", slug: "visite", audience: "public", startedAt: new Date("2026-12-12T15:00:00Z") },
    ]);
    const lives = await listActiveLives("c1");
    expect(lives).toHaveLength(1);
    expect(lives[0]!.joinPath).toBe("/feed?live=l1");
    expect(liveFindMany.mock.calls[0]![0].where).toMatchObject({ companyId: "c1", status: "live" });
  });

  it("returns [] on database errors", async () => {
    liveFindMany.mockRejectedValue(new Error("x"));
    expect(await listActiveLives("c1")).toEqual([]);
  });
});
