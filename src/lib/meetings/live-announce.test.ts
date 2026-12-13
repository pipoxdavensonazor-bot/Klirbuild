import { describe, expect, it } from "vitest";
import {
  LIVE_STALE_AFTER_MS,
  buildLiveAnnouncement,
  isLiveActive,
  liveViewState,
  memberLivePath,
  nextPollDelay,
  normalizeLiveStatus,
  toActiveLiveSummary,
} from "@/lib/meetings/live-announce";

describe("live status helpers", () => {
  it("normalizes statuses", () => {
    expect(normalizeLiveStatus("live")).toBe("live");
    expect(normalizeLiveStatus("scheduled")).toBe("scheduled");
    expect(normalizeLiveStatus("ended")).toBe("ended");
    expect(normalizeLiveStatus("whatever")).toBeNull();
    expect(normalizeLiveStatus(undefined)).toBeNull();
  });

  it("maps statuses to viewer states (auto-activation / Live terminé)", () => {
    expect(liveViewState("scheduled")).toBe("waiting");
    expect(liveViewState("live")).toBe("live");
    expect(liveViewState("ended")).toBe("ended");
    expect(liveViewState(null)).toBe("unknown");
  });

  it("only polls while the tab is visible and the live is not ended", () => {
    expect(nextPollDelay("waiting", 7000, true)).toBe(7000);
    expect(nextPollDelay("live", 7000, true)).toBe(7000);
    expect(nextPollDelay("waiting", 7000, false)).toBeNull();
    expect(nextPollDelay("ended", 7000, true)).toBeNull();
  });

  it("treats forgotten lives as inactive", () => {
    const now = Date.parse("2026-12-12T12:00:00Z");
    expect(isLiveActive("live", "2026-12-12T11:00:00Z", now)).toBe(true);
    expect(isLiveActive("live", null, now)).toBe(true);
    expect(isLiveActive("live", new Date(now - LIVE_STALE_AFTER_MS - 1000), now)).toBe(false);
    expect(isLiveActive("ended", "2026-12-12T11:00:00Z", now)).toBe(false);
    expect(isLiveActive("scheduled", null, now)).toBe(false);
  });
});

describe("live announcement", () => {
  it("links members to the in-app live page", () => {
    expect(memberLivePath("abc 1")).toBe("/feed?live=abc%201");
  });

  it("summarizes an active live for the banner", () => {
    const s = toActiveLiveSummary({
      id: "l1",
      title: "  ",
      slug: "visite",
      audience: "public",
      startedAt: new Date("2026-12-12T15:00:00Z"),
    });
    expect(s).toEqual({
      id: "l1",
      title: "Live KlirBuild",
      slug: "visite",
      audience: "public",
      startedAt: "2026-12-12T15:00:00.000Z",
      joinPath: "/feed?live=l1",
    });
  });

  it("builds a public announcement with the public live link", () => {
    const a = buildLiveAnnouncement({
      id: "l1",
      title: "Visite chantier",
      audience: "public",
      slug: "visite-chantier",
      shareToken: "tok",
    });
    expect(a.postBody).toContain("EN DIRECT — Visite chantier");
    expect(a.postBody).toContain("https://klirline.app/live/visite-chantier");
    expect(a.notificationTitle).toContain("Visite chantier");
    expect(a.href).toBe("/feed?live=l1");
  });

  it("uses the client link for clients and the in-app link for the team", () => {
    const base = { id: "l2", title: "Point", slug: "point", shareToken: "tok9" };
    expect(buildLiveAnnouncement({ ...base, audience: "clients" }).postBody).toContain(
      "https://klirline.app/client-live/tok9"
    );
    expect(buildLiveAnnouncement({ ...base, audience: "company" }).postBody).toContain(
      "https://klirline.app/feed?live=l2"
    );
  });
});
