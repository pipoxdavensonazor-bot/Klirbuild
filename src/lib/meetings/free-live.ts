/**
 * Live gratuit (0 $) — presets RTMP officiels, validation stricte des entrées
 * utilisateur et construction sûre des liens de salle Jitsi.
 * Module pur (aucun accès réseau / base) : utilisable côté client et serveur.
 */
import { jitsiHost, jitsiRoomUrl } from "@/lib/meetings/daily-service";

export const FREE_LIVE_PLATFORMS = [
  "youtube",
  "facebook",
  "instagram",
  "tiktok",
  "linkedin",
] as const;

export type FreeLivePlatform = (typeof FREE_LIVE_PLATFORMS)[number];

export type FreeLivePreset = {
  label: string;
  /** URL serveur RTMP officielle (vide = fournie par la plateforme avec la clé). */
  rtmpUrl: string;
  /** Page officielle (constante, https) où récupérer la clé de diffusion gratuite. */
  studioUrl: string;
  studioLabel: string;
  keyHelp: string;
};

export const FREE_LIVE_PRESETS: Record<FreeLivePlatform, FreeLivePreset> = {
  youtube: {
    label: "YouTube",
    rtmpUrl: "rtmps://a.rtmp.youtube.com/live2",
    studioUrl: "https://www.youtube.com/live_dashboard",
    studioLabel: "Ouvrir YouTube Live Studio",
    keyHelp:
      "Dans YouTube Studio > Diffuser en direct > Paramètres du flux, copiez la « Clé de stream ».",
  },
  facebook: {
    label: "Facebook",
    rtmpUrl: "rtmps://live-api-s.facebook.com:443/rtmp/",
    studioUrl: "https://www.facebook.com/live/producer",
    studioLabel: "Ouvrir Facebook Live Producer",
    keyHelp:
      "Dans Live Producer, choisissez « Logiciel de diffusion en direct » puis copiez la « Clé de stream ».",
  },
  instagram: {
    label: "Instagram",
    rtmpUrl: "rtmps://live-upload.instagram.com:443/rtmp/",
    studioUrl: "https://www.instagram.com/",
    studioLabel: "Ouvrir Instagram",
    keyHelp:
      "Sur ordinateur : Créer > Vidéo en direct (Live Producer), puis copiez la clé de stream. Peut exiger un compte professionnel éligible.",
  },
  tiktok: {
    label: "TikTok",
    rtmpUrl: "",
    studioUrl: "https://www.tiktok.com/live",
    studioLabel: "Ouvrir TikTok LIVE",
    keyHelp:
      "TikTok LIVE Studio affiche l'URL du serveur ET la clé de stream : collez les deux ici (accès LIVE requis par TikTok).",
  },
  linkedin: {
    label: "LinkedIn",
    rtmpUrl: "",
    studioUrl: "https://www.linkedin.com/feed/",
    studioLabel: "Ouvrir LinkedIn",
    keyHelp:
      "LinkedIn Live fournit l'URL du serveur et la clé pour chaque événement : collez-les ici (accès LinkedIn Live requis).",
  },
};

export function isFreeLivePlatform(v: string): v is FreeLivePlatform {
  return (FREE_LIVE_PLATFORMS as readonly string[]).includes(v);
}

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

const CONTROL_OR_SPACE = /[\u0000-\u0020\u007f-\u009f]/;
const CONTROL_ONLY = /[\u0000-\u001f\u007f-\u009f]/;

function isPrivateOrLiteralHost(hostname: string) {
  const h = hostname.toLowerCase();
  if (!h) return true;
  if (h.startsWith("[") || h.includes(":")) return true; // IPv6 littéral
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true; // IPv4 littéral
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan")) return true;
  return !h.includes(".");
}

/** URL serveur RTMP : rtmp:// ou rtmps:// uniquement, hôte public, sans identifiants. */
export function validateRtmpUrl(raw: unknown): Validated<string> {
  if (typeof raw !== "string") return { ok: false, error: "URL RTMP invalide." };
  const value = raw.trim();
  if (!value || value.length > 300 || CONTROL_OR_SPACE.test(value)) {
    return { ok: false, error: "URL RTMP invalide." };
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "URL RTMP invalide (ex. rtmps://serveur/app)." };
  }
  if (url.protocol !== "rtmp:" && url.protocol !== "rtmps:") {
    return { ok: false, error: "L'URL RTMP doit commencer par rtmp:// ou rtmps://." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "L'URL RTMP ne doit pas contenir d'identifiants." };
  }
  if (isPrivateOrLiteralHost(url.hostname)) {
    return { ok: false, error: "Hôte RTMP non autorisé." };
  }
  return { ok: true, value: `${url.protocol}//${url.host}${url.pathname}${url.search}` };
}

/** Clé de diffusion : ASCII imprimable sans espace, 512 caractères max. */
export function validateStreamKey(raw: unknown): Validated<string> {
  if (typeof raw !== "string") return { ok: false, error: "Clé de stream invalide." };
  const value = raw.trim();
  if (!value || value.length > 512 || !/^[\x21-\x7e]+$/.test(value)) {
    return { ok: false, error: "Clé de stream invalide (caractères non autorisés)." };
  }
  return { ok: true, value };
}

/** Lien https public (profil / page) : https uniquement, sans identifiants, hôte public. */
export function validateProfileUrl(raw: unknown): Validated<string> {
  if (typeof raw !== "string") return { ok: false, error: "Lien de profil invalide." };
  const value = raw.trim();
  if (!value || value.length > 300 || CONTROL_OR_SPACE.test(value)) {
    return { ok: false, error: "Lien de profil invalide." };
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "Lien de profil invalide (https://…)." };
  }
  if (url.protocol !== "https:") {
    return { ok: false, error: "Le lien de profil doit commencer par https://." };
  }
  if (url.username || url.password || isPrivateOrLiteralHost(url.hostname)) {
    return { ok: false, error: "Lien de profil non autorisé." };
  }
  return { ok: true, value: url.href };
}

/** Nom de page / identifiant public (@compte) — texte simple, 100 caractères max. */
export function validateHandle(raw: unknown): Validated<string> {
  if (typeof raw !== "string") return { ok: false, error: "Nom de page requis." };
  const value = raw.trim();
  if (!value) return { ok: false, error: "Nom de page requis." };
  if (value.length > 100 || CONTROL_ONLY.test(value) || /[<>]/.test(value)) {
    return { ok: false, error: "Nom de page invalide." };
  }
  return { ok: true, value };
}

/** Retourne l'URL https reconstruite, ou null — jamais la chaîne brute. */
export function safeHttpsUrl(raw: unknown): string | null {
  const r = validateProfileUrl(raw);
  return r.ok ? r.value : null;
}

const JITSI_ROOM_SEGMENT = /^[A-Za-z0-9-]{1,80}$/;

/**
 * Construit le lien de salle Jitsi gratuite à partir de l'URL renvoyée par l'API.
 * N'accepte que https + l'hôte Jitsi configuré (ou ses hôtes publics connus).
 */
export function jitsiJoinUrl(
  roomUrl: unknown,
  opts?: { displayName?: string; viewerOnly?: boolean }
): string | null {
  if (typeof roomUrl !== "string" || roomUrl.length > 500) return null;
  let url: URL;
  try {
    url = new URL(roomUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const allowed = new Set([
    jitsiHost().toLowerCase(),
    "meet.element.io",
    "meet.ffmuc.net",
    "meet.jit.si",
  ]);
  if (!allowed.has(url.hostname.toLowerCase())) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length !== 1 || !JITSI_ROOM_SEGMENT.test(segments[0]!)) return null;
  const built = new URL(
    jitsiRoomUrl(segments[0]!, opts?.displayName, { viewerOnly: opts?.viewerOnly })
  );
  // Les anciennes salles (meet.ffmuc.net / meet.jit.si, qui interdisent l'iframe)
  // sont ramenées sur l'hôte intégrable : tout le monde rejoint la même salle.
  built.hostname = jitsiHost();
  return built.href;
}

export type JitsiEmbedConfig = {
  domain: string;
  roomName: string;
  configOverwrite: Record<string, unknown>;
  interfaceConfigOverwrite: Record<string, unknown>;
  userInfo: { displayName: string };
};

/**
 * Configuration `JitsiMeetExternalAPI` pour afficher la salle DANS KlirBuild
 * (iframe). Retourne null si l'URL n'est pas une salle Jitsi de confiance.
 * `enableClosePage: false` : à la fin, Jitsi n'affiche aucune page externe ;
 * KlirBuild écoute `videoConferenceLeft` / `readyToClose` et reste dans l'app.
 */
export function jitsiEmbedConfig(
  roomUrl: unknown,
  opts?: { displayName?: string; viewerOnly?: boolean }
): JitsiEmbedConfig | null {
  const joinUrl = jitsiJoinUrl(roomUrl, opts);
  if (!joinUrl) return null;
  const url = new URL(joinUrl);
  const roomName = url.pathname.split("/").filter(Boolean)[0];
  if (!roomName) return null;
  const muted = !!opts?.viewerOnly;
  const displayName =
    (opts?.displayName ?? "").replace(CONTROL_ONLY, "").replace(/[<>]/g, "").trim().slice(0, 60) ||
    (muted ? "Spectateur" : "KlirBuild");
  return {
    domain: url.hostname,
    roomName,
    configOverwrite: {
      prejoinConfig: { enabled: false },
      startWithAudioMuted: muted,
      startWithVideoMuted: muted,
      disableDeepLinking: true,
      enableClosePage: false,
      enableWelcomePage: false,
      disableInviteFunctions: true,
    },
    interfaceConfigOverwrite: {
      MOBILE_APP_PROMO: false,
      HIDE_INVITE_MORE_HEADER: true,
    },
    userInfo: { displayName },
  };
}

