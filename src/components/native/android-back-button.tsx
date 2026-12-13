"use client";

import { useEffect } from "react";

type BackButtonEvent = { canGoBack: boolean };
type ListenerHandle = { remove: () => Promise<void> | void };
type CapacitorAppPlugin = {
  addListener: (
    event: "backButton",
    cb: (e: BackButtonEvent) => void
  ) => Promise<ListenerHandle> | ListenerHandle;
  exitApp?: () => Promise<void> | void;
  minimizeApp?: () => Promise<void> | void;
};
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { App?: CapacitorAppPlugin };
};

/** Pages racines : le bouton retour y met l'app en arrière-plan au lieu de naviguer. */
const ROOT_PATHS = new Set(["/", "/dashboard", "/login"]);

/**
 * Bouton retour matériel Android (coquille Capacitor) :
 * revient à la page précédente au lieu de fermer l'application.
 * Utilise le plugin natif @capacitor/app déjà installé dans apps/android
 * via le pont global window.Capacitor (aucune dépendance npm côté web).
 */
export function AndroidBackButton() {
  useEffect(() => {
    let handle: ListenerHandle | null = null;
    let cancelled = false;

    const attach = async () => {
      const cap = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
      if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== "android") return;
      const app = cap.Plugins?.App;
      if (!app?.addListener) return;
      const h = await app.addListener("backButton", ({ canGoBack }) => {
        const atRoot = ROOT_PATHS.has(window.location.pathname);
        if (canGoBack && !atRoot) {
          window.history.back();
          return;
        }
        if (app.minimizeApp) void app.minimizeApp();
        else if (app.exitApp) void app.exitApp();
      });
      if (cancelled) void h.remove();
      else handle = h;
    };

    void attach();
    // Capacitor peut injecter son pont après le premier rendu.
    const t = window.setTimeout(() => {
      if (!handle && !cancelled) void attach();
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
      if (handle) void handle.remove();
    };
  }, []);

  return null;
}
