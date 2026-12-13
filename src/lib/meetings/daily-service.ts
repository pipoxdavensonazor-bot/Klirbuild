/**
 * Daily.co REST client for native meetings + live rooms.
 * Docs: https://docs.daily.co/reference/rest-api
 */

export type DailyAudience = "company" | "clients" | "public";

export function isDailyConfigured() {
  return Boolean(process.env.DAILY_API_KEY?.trim());
}

export function dailyDomain() {
  return (
    process.env.NEXT_PUBLIC_DAILY_DOMAIN?.trim().replace(/\/$/, "") ||
    "klirbuild.daily.co"
  );
}

/**
 * Hôte Jitsi par défaut : meet.element.io (aucun compte, aucune salle à modérer,
 * ni X-Frame-Options ni frame-ancestors → intégrable dans une iframe KlirBuild).
 * Vérifié le 12 déc. 2026 (en-têtes HTTP + external_api.js + chargement iframe).
 */
export const JITSI_DEFAULT_HOST = "meet.element.io";

/**
 * Hôtes publics qui interdisent l'intégration en iframe
 * (X-Frame-Options: SAMEORIGIN / frame-ancestors) ou limitent l'API embarquée :
 * jamais utilisés pour afficher une salle dans KlirBuild.
 */
export const JITSI_FRAME_BLOCKED_HOSTS = ["meet.ffmuc.net", "meet.jit.si", "8x8.vc"] as const;

export function isJitsiHostEmbeddable(host: string) {
  const h = host.trim().toLowerCase();
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(h) &&
    !(JITSI_FRAME_BLOCKED_HOSTS as readonly string[]).includes(h);
}

/**
 * Hôte Jitsi utilisé pour toutes les salles gratuites (NEXT_PUBLIC_JITSI_HOST
 * si défini ET intégrable, sinon meet.element.io).
 */
export function jitsiHost() {
  const configured = process.env.NEXT_PUBLIC_JITSI_HOST?.trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  return configured && isJitsiHostEmbeddable(configured)
    ? configured
    : JITSI_DEFAULT_HOST;
}

/** Build a joinable Jitsi URL (hôte intégrable : s'affiche aussi dans l'app KlirBuild). */
export function jitsiRoomUrl(
  roomName: string,
  displayName?: string,
  opts?: { viewerOnly?: boolean }
) {
  const name = roomName.replace(/^KlirBuild-/i, "");
  const base = `https://${jitsiHost()}/KlirBuild-${name}`;
  const hash = [
    "config.prejoinConfig.enabled=false",
    `config.startWithAudioMuted=${opts?.viewerOnly ? "true" : "false"}`,
    `config.startWithVideoMuted=${opts?.viewerOnly ? "true" : "false"}`,
    "config.disableDeepLinking=true",
    displayName
      ? `userInfo.displayName="${encodeURIComponent(displayName)}"`
      : null,
  ]
    .filter(Boolean)
    .join("&");
  return `${base}#${hash}`;
}

export function isJitsiRoomUrl(url: string) {
  return (
    /jit\.si|jitsi|ffmuc\.net|element\.io|8x8\.vc/i.test(url) && !/daily\.co/i.test(url)
  );
}

/**
 * When Daily is missing, always serve a current anonymous Jitsi URL.
 * Fixes old rows stored as klirbuild.daily.co (dead) or meet.jit.si (account wall).
 */
export function resolveMeetingRoomUrl(storedUrl: string, roomName: string) {
  if (isDailyConfigured()) return storedUrl;
  if (isJitsiRoomUrl(storedUrl) && storedUrl.includes(jitsiHost())) {
    return storedUrl.split("#")[0] || storedUrl;
  }
  return jitsiRoomUrl(roomName).split("#")[0]!;
}

function apiKey() {
  return process.env.DAILY_API_KEY?.trim() || "";
}

async function dailyFetch<T>(
  path: string,
  init?: RequestInit
): Promise<{ ok: true; data: T } | { ok: false; error: string; status: number }> {
  const key = apiKey();
  if (!key) {
    return { ok: false, error: "DAILY_API_KEY manquant.", status: 503 };
  }
  try {
    const res = await fetch(`https://api.daily.co/v1${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    const data = (await res.json().catch(() => ({}))) as T & {
      error?: string;
      info?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error:
          (typeof data.error === "string" && data.error) ||
          (typeof data.info === "string" && data.info) ||
          `Daily HTTP ${res.status}`,
        status: res.status,
      };
    }
    return { ok: true, data };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Erreur Daily",
      status: 502,
    };
  }
}

/**
 * Suffixe aléatoire cryptographique (128 bits, 32 caractères hex).
 * En mode gratuit (Jitsi public), le nom de salle est la seule protection :
 * il ne doit jamais être devinable (pas de Math.random).
 */
export function secureRoomSuffix(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Nom de salle : préfixe lisible (30 car. max) + 128 bits aléatoires. */
export function slugifyRoom(base: string) {
  const clean = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30)
    .replace(/-$/, "");
  return `${clean || "room"}-${secureRoomSuffix()}`;
}

export type CreatedDailyRoom = {
  name: string;
  url: string;
  simulated?: boolean;
};

/** Create a Daily room. Falls back to simulated URL when API key missing (dev). */
export async function createDailyRoom(input: {
  nameHint: string;
  enableRecording?: boolean;
}): Promise<CreatedDailyRoom | { error: string }> {
  const name = slugifyRoom(input.nameHint);
  const domain = dailyDomain();

  if (!isDailyConfigured()) {
    // Free fallback when Daily is not configured:
    // native in-page WebRTC room (same KlirBuild desk). URL is a marker only.
    return {
      name,
      url: `https://klirline.app/meetings/native/${name}`,
      simulated: true,
    };
  }

  const result = await dailyFetch<{ name: string; url: string; domain_name?: string }>("/rooms", {
    method: "POST",
    body: JSON.stringify({
      name,
      privacy: "private",
      properties: {
        enable_chat: true,
        enable_screenshare: true,
        start_video_off: false,
        start_audio_off: false,
        enable_recording: input.enableRecording ? "cloud" : undefined,
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
      },
    }),
  });

  if (!result.ok) return { error: result.error };
  return {
    name: result.data.name,
    url: result.data.url || `https://${domain}/${result.data.name}`,
  };
}

export type MeetingTokenOpts = {
  roomName: string;
  userName: string;
  userId?: string;
  isOwner?: boolean;
  /** Viewer-only (no cam/mic send) for public / clients live */
  viewerOnly?: boolean;
  /** seconds */
  ttlSeconds?: number;
};

export async function createMeetingToken(
  opts: MeetingTokenOpts
): Promise<{ token: string; simulated?: boolean } | { error: string }> {
  const exp =
    Math.floor(Date.now() / 1000) + (opts.ttlSeconds ?? 60 * 60 * 4);

  if (!isDailyConfigured()) {
    return {
      token: `sim_${Buffer.from(
        JSON.stringify({
          room: opts.roomName,
          n: opts.userName,
          o: !!opts.isOwner,
          v: !!opts.viewerOnly,
          exp,
        })
      ).toString("base64url")}`,
      simulated: true,
    };
  }

  const result = await dailyFetch<{ token: string }>("/meeting-tokens", {
    method: "POST",
    body: JSON.stringify({
      properties: {
        room_name: opts.roomName,
        user_name: opts.userName,
        user_id: opts.userId,
        is_owner: !!opts.isOwner,
        enable_screenshare: !opts.viewerOnly,
        start_video_off: !!opts.viewerOnly,
        start_audio_off: !!opts.viewerOnly,
        exp,
      },
    }),
  });

  if (!result.ok) return { error: result.error };
  return { token: result.data.token };
}

export function prebuiltUrl(roomUrl: string, token?: string) {
  if (!token) return roomUrl;
  const sep = roomUrl.includes("?") ? "&" : "?";
  return `${roomUrl}${sep}t=${encodeURIComponent(token)}`;
}
