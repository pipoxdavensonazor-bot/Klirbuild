/*
 * Service worker KlirBuild — cache MINIMAL et public uniquement.
 *
 * Sécurité : on ne met JAMAIS en cache les pages authentifiées (comptabilité,
 * paie, dépenses…) ni les réponses /api/*. Seuls des fichiers statiques publics
 * et la page /offline sont conservés, pour un secours hors-ligne.
 * Changer CACHE_NAME évince les anciens caches (v2 contenait des pages privées).
 */
const CACHE_NAME = "klirbuild-static-v3";
const OFFLINE_URL = "/offline";
const STATIC_ASSETS = [OFFLINE_URL, "/klirbuild-logo.png", "/manifest.webmanifest"];
const STATIC_PATHS = new Set(STATIC_ASSETS);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

/** Vidé à la déconnexion (message envoyé par l'app). */
self.addEventListener("message", (event) => {
  if (event.origin && event.origin !== self.location.origin) return;
  const data = event.data;
  if (data && data.type === "KLIRBUILD_CLEAR_CACHES") {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // jamais de cache API

  // Navigations (pages HTML) : toujours le réseau ; hors-ligne → /offline uniquement.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE_URL).then((cached) => cached || Response.error())
      )
    );
    return;
  }

  // Fichiers statiques publics listés : cache d'abord, réseau en secours.
  if (STATIC_PATHS.has(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request))
    );
  }
  // Tout le reste (dont /_next/*) : comportement réseau normal du navigateur.
});
