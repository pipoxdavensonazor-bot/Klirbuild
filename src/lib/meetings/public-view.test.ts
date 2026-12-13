import { describe, expect, it } from "vitest";
import {
  publicFeedPostView,
  publicLiveView,
  publicMeetingView,
} from "@/lib/meetings/public-view";

const live = {
  id: "live_1",
  companyId: "company_secret",
  meetingId: "m1",
  title: "Coulage dalle",
  dailyRoomName: "coulage-abc",
  dailyRoomUrl: "https://meet.element.io/KlirBuild-coulage-abc",
  status: "live" as const,
  audience: "public" as const,
  slug: "coulage-dalle",
  shareToken: "tok_super_secret",
  startedAt: "2026-12-12T10:00:00.000Z",
  endedAt: null,
  recordingUrl: undefined,
  clientIds: ["c1", "c2"],
  createdAt: "2026-12-12T09:00:00.000Z",
  publicPath: "/live/coulage-dalle",
  clientPath: "/client-live/tok_super_secret",
};

describe("vue publique des lives", () => {
  it("ne divulgue jamais shareToken, companyId ni clientIds", () => {
    const view = publicLiveView(live);
    const json = JSON.stringify(view);
    expect(json).not.toContain("tok_super_secret");
    expect(json).not.toContain("company_secret");
    expect(view).not.toHaveProperty("shareToken");
    expect(view).not.toHaveProperty("companyId");
    expect(view).not.toHaveProperty("clientIds");
    expect(view).not.toHaveProperty("clientPath");
    expect(view).toMatchObject({
      id: "live_1",
      title: "Coulage dalle",
      status: "live",
      publicPath: "/live/coulage-dalle",
    });
  });

  it("n'expose pas le slug d'un live réservé aux clients", () => {
    const view = publicLiveView({ ...live, audience: "clients" });
    expect(view.publicPath).toBeUndefined();
  });

  it("réduit aussi les réunions publiques", () => {
    const view = publicMeetingView({
      id: "m1",
      companyId: "company_secret",
      title: "Réunion chantier",
      audience: "public",
      slug: "reunion",
      status: "scheduled",
      hostName: "Chef",
      hostUserId: "u_secret",
      startsAt: null,
      endsAt: null,
      allowedRoles: ["owner"],
      clientIds: ["c1"],
      shareToken: "tok_super_secret",
      createdAt: "2026-12-12T09:00:00.000Z",
    } as Parameters<typeof publicMeetingView>[0]);
    const json = JSON.stringify(view);
    expect(json).not.toContain("tok_super_secret");
    expect(json).not.toContain("company_secret");
    expect(json).not.toContain("u_secret");
    expect(view).not.toHaveProperty("clientIds");
    expect(view).not.toHaveProperty("allowedRoles");
  });

  it("réduit les publications du fil client", () => {
    const view = publicFeedPostView({
      id: "p1",
      companyId: "company_secret",
      authorId: "u_secret",
      authorName: "Chef",
      body: "Live demain",
      audience: "clients",
      visibilityRoles: ["owner"],
      clientIds: ["c1", "c2"],
      createdAt: "2026-12-12T09:00:00.000Z",
      live: {
        id: "live_1",
        status: "live",
        slug: "coulage-dalle",
        shareToken: "tok_super_secret",
        dailyRoomUrl: "https://meet.element.io/KlirBuild-x",
        audience: "clients",
        publicPath: "/live/coulage-dalle",
        clientPath: "/client-live/tok_super_secret",
      },
    } as Parameters<typeof publicFeedPostView>[0]);
    const json = JSON.stringify(view);
    expect(json).not.toContain("tok_super_secret");
    expect(json).not.toContain("company_secret");
    expect(json).not.toContain("u_secret");
    expect(json).not.toContain("c2");
    expect(view.live?.publicPath).toBeUndefined();
  });
});
