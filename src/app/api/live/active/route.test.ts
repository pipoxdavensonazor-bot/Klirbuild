import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireSession, enrichSession, listActiveLives } = vi.hoisted(() => ({
  requireSession: vi.fn(),
  enrichSession: vi.fn(),
  listActiveLives: vi.fn(),
}));

vi.mock("@/lib/auth/auth-service", () => ({
  requireSession: () => requireSession(),
  enrichSession: (...a: unknown[]) => enrichSession(...a),
}));
vi.mock("@/lib/meetings/live-announce-service", () => ({
  listActiveLives: (...a: unknown[]) => listActiveLives(...a),
}));

import { GET } from "@/app/api/live/active/route";

beforeEach(() => vi.clearAllMocks());

describe("GET /api/live/active", () => {
  it("returns 401 without a session", async () => {
    requireSession.mockResolvedValue(NextResponse.json({ error: "x" }, { status: 401 }));
    expect((await GET()).status).toBe(401);
  });

  it("returns the active lives of the user's company only", async () => {
    requireSession.mockResolvedValue({ email: "a@b.c" });
    enrichSession.mockResolvedValue({ companyId: "c1", role: "COMPANY_ADMIN", email: "a@b.c" });
    listActiveLives.mockResolvedValue([{ id: "l1", title: "Visite", joinPath: "/feed?live=l1" }]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).lives).toHaveLength(1);
    expect(listActiveLives).toHaveBeenCalledWith("c1");
  });

  it("returns an empty list for roles without meetings access", async () => {
    requireSession.mockResolvedValue({ email: "a@b.c" });
    enrichSession.mockResolvedValue({ companyId: "c1", role: "NOBODY", email: "a@b.c" });
    const res = await GET();
    expect((await res.json()).lives).toEqual([]);
    expect(listActiveLives).not.toHaveBeenCalled();
  });
});
