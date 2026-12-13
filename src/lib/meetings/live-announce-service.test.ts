import { beforeEach, describe, expect, it, vi } from "vitest";

const { postFind, postCreate, notifFind, notifCreate, liveFindMany } = vi.hoisted(() => ({
  postFind: vi.fn(),
  postCreate: vi.fn(),
  notifFind: vi.fn(),
  notifCreate: vi.fn(),
  liveFindMany: vi.fn(),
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
  },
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("announceLiveStarted", () => {
  it("creates a feed post and a notification when the live starts", async () => {
    postFind.mockResolvedValue(null);
    notifFind.mockResolvedValue(null);
    notifCreate.mockResolvedValue({ id: "n1" });
    const res = await announceLiveStarted(live, { id: "a@b.c", name: "a@b.c" });
    expect(res).toEqual({ postCreated: true, notified: true });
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
    expect(res).toEqual({ postCreated: false, notified: false });
    expect(postCreate).not.toHaveBeenCalled();
    expect(notifCreate).not.toHaveBeenCalled();
  });

  it("never throws when the announcement fails (starting a live must not fail)", async () => {
    postFind.mockRejectedValue(new Error("db down"));
    await expect(announceLiveStarted(live)).resolves.toEqual({
      postCreated: false,
      notified: false,
    });
  });

  it("still succeeds when only the notification insert fails", async () => {
    postFind.mockResolvedValue(null);
    notifFind.mockResolvedValue(null);
    notifCreate.mockRejectedValue(new Error("boom"));
    const res = await announceLiveStarted(live);
    expect(res.postCreated).toBe(true);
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
