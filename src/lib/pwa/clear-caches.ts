/**
 * Vide les caches du service worker et de l'API Cache Storage (déconnexion).
 * Les pages privées ne sont plus mises en cache (sw.js v3), mais on purge
 * aussi ce qu'une ancienne version aurait pu laisser sur l'appareil.
 */
export async function clearServiceWorkerCaches(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if ("caches" in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      reg?.active?.postMessage({ type: "KLIRBUILD_CLEAR_CACHES" });
    }
  } catch {
    // Purge best-effort : ne doit jamais bloquer la déconnexion.
  }
}
