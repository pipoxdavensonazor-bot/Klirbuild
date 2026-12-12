import { describe, expect, it } from "vitest";
import {
  FREE_LIVE_PLATFORMS,
  FREE_LIVE_PRESETS,
  jitsiJoinUrl,
  safeHttpsUrl,
  validateHandle,
  validateProfileUrl,
  validateRtmpUrl,
  validateStreamKey,
} from "@/lib/meetings/free-live";

describe("FREE_LIVE_PRESETS", () => {
  it("covers every platform with a valid official RTMP URL and https studio link", () => {
    for (const p of FREE_LIVE_PLATFORMS) {
      const preset = FREE_LIVE_PRESETS[p];
      expect(preset.label).toBeTruthy();
      expect(validateProfileUrl(preset.studioUrl).ok).toBe(true);
      if (preset.rtmpUrl) expect(validateRtmpUrl(preset.rtmpUrl).ok).toBe(true);
    }
  });

  it("pre-fills the official YouTube / Facebook / Instagram RTMP servers", () => {
    expect(FREE_LIVE_PRESETS.youtube.rtmpUrl).toBe("rtmps://a.rtmp.youtube.com/live2");
    expect(FREE_LIVE_PRESETS.facebook.rtmpUrl).toBe(
      "rtmps://live-api-s.facebook.com:443/rtmp/"
    );
    expect(FREE_LIVE_PRESETS.instagram.rtmpUrl).toBe(
      "rtmps://live-upload.instagram.com:443/rtmp/"
    );
  });
});

describe("validateRtmpUrl", () => {
  it("accepts rtmp:// and rtmps:// public hosts", () => {
    expect(validateRtmpUrl("rtmps://a.rtmp.youtube.com/live2")).toEqual({
      ok: true,
      value: "rtmps://a.rtmp.youtube.com/live2",
    });
    expect(validateRtmpUrl(" rtmp://live.example.com:1935/app ").ok).toBe(true);
  });

  it.each([
    "javascript:alert(1)",
    "https://a.rtmp.youtube.com/live2",
    "ftp://example.com/x",
    "data:text/html,hi",
    "file:///etc/passwd",
    "rtmp://user:pass@example.com/live",
    "rtmp://localhost/live",
    "rtmp://127.0.0.1/live",
    "rtmp://192.168.1.2/live",
    "rtmp://[::1]/live",
    "rtmp://intranet/live",
    "rtmps://exa mple.com/live",
    "",
    "not a url",
  ])("rejects %j", (value) => {
    expect(validateRtmpUrl(value).ok).toBe(false);
  });

  it("rejects non-strings and oversized values", () => {
    expect(validateRtmpUrl(undefined).ok).toBe(false);
    expect(validateRtmpUrl(42).ok).toBe(false);
    expect(validateRtmpUrl("rtmps://example.com/" + "a".repeat(400)).ok).toBe(false);
  });
});

describe("validateProfileUrl / safeHttpsUrl", () => {
  it("accepts https public links only", () => {
    expect(validateProfileUrl("https://www.facebook.com/klirline").ok).toBe(true);
    expect(safeHttpsUrl("https://www.youtube.com/@klirline")).toBe(
      "https://www.youtube.com/@klirline"
    );
  });

  it.each([
    "http://example.com",
    "javascript:alert(1)",
    "data:text/html;base64,AAAA",
    "//evil.example.com",
    "https://user:pw@example.com",
    "https://localhost/x",
    "https://10.0.0.1/x",
    "rtmp://example.com/x",
    "",
  ])("rejects %j", (value) => {
    expect(validateProfileUrl(value).ok).toBe(false);
    expect(safeHttpsUrl(value)).toBeNull();
  });
});

describe("validateStreamKey / validateHandle", () => {
  it("accepts typical stream keys and trims them", () => {
    expect(validateStreamKey("  abcd-1234-efgh  ")).toEqual({
      ok: true,
      value: "abcd-1234-efgh",
    });
    expect(validateStreamKey("FB-123456789-0-AbCdEf").ok).toBe(true);
  });

  it("rejects whitespace, control characters and huge keys", () => {
    expect(validateStreamKey("abc def").ok).toBe(false);
    expect(validateStreamKey("abc\ndef").ok).toBe(false);
    expect(validateStreamKey("a".repeat(513)).ok).toBe(false);
    expect(validateStreamKey("").ok).toBe(false);
  });

  it("validates page names", () => {
    expect(validateHandle(" @klirline ")).toEqual({ ok: true, value: "@klirline" });
    expect(validateHandle("").ok).toBe(false);
    expect(validateHandle("<script>").ok).toBe(false);
    expect(validateHandle("a".repeat(101)).ok).toBe(false);
  });
});

describe("jitsiJoinUrl", () => {
  it("rebuilds a safe join URL on the trusted Jitsi host", () => {
    const url = jitsiJoinUrl("https://meet.ffmuc.net/KlirBuild-live-abc123", {
      displayName: "Marie",
    });
    expect(url).not.toBeNull();
    const u = new URL(url!);
    expect(u.protocol).toBe("https:");
    expect(u.hostname).toBe("meet.ffmuc.net");
    expect(u.pathname).toBe("/KlirBuild-live-abc123");
    expect(u.hash).toContain("config.startWithAudioMuted=false");
  });

  it("mutes viewers by default", () => {
    const u = new URL(
      jitsiJoinUrl("https://meet.ffmuc.net/KlirBuild-live-abc123", { viewerOnly: true })!
    );
    expect(u.hash).toContain("config.startWithAudioMuted=true");
    expect(u.hash).toContain("config.startWithVideoMuted=true");
  });

  it.each([
    "https://evil.example.com/KlirBuild-live-abc123",
    "http://meet.ffmuc.net/KlirBuild-live-abc123",
    "javascript:alert(1)",
    "https://meet.ffmuc.net/a/b",
    "https://meet.ffmuc.net/room<script>",
    "https://user:pw@meet.ffmuc.net/KlirBuild-x",
    "https://klirline.app/meetings/native/live-abc",
    "",
  ])("returns null for %j", (value) => {
    expect(jitsiJoinUrl(value)).toBeNull();
  });
});
