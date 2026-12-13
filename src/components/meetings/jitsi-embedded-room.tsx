"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { JitsiEmbedConfig } from "@/lib/meetings/free-live";

type JitsiApi = {
  dispose: () => void;
  addListener: (event: string, listener: (payload?: unknown) => void) => void;
};

type JitsiCtor = new (domain: string, options: Record<string, unknown>) => JitsiApi;

declare global {
  interface Window {
    JitsiMeetExternalAPI?: JitsiCtor;
  }
}

const scriptLoads = new Map<string, Promise<void>>();

/** Charge external_api.js de l'hôte Jitsi (autorisé dans la CSP script-src). */
function loadExternalApi(domain: string): Promise<void> {
  const cached = scriptLoads.get(domain);
  if (cached) return cached;
  const p = new Promise<void>((resolve, reject) => {
    if (window.JitsiMeetExternalAPI) return resolve();
    const s = document.createElement("script");
    s.src = `https://${domain}/external_api.js`;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptLoads.delete(domain);
      reject(new Error("external_api.js indisponible"));
    };
    document.head.appendChild(s);
  });
  scriptLoads.set(domain, p);
  return p;
}

/**
 * Salle Jitsi affichée DANS KlirBuild (iframe) : aucune redirection vers un site externe.
 * À la fin de l'appel (raccrocher / fermer / « Quitter le live »), l'instance est détruite
 * et `onLeave` est appelé : l'application décide de la suite (retour dans l'app).
 */
export function JitsiEmbeddedRoom({
  config,
  title,
  onLeave,
  leaveLabel = "Quitter le live",
  className,
}: {
  config: JitsiEmbedConfig;
  title?: string;
  onLeave: () => void;
  leaveLabel?: string;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<JitsiApi | null>(null);
  const leftRef = useRef(false);
  const onLeaveRef = useRef(onLeave);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const configKey = useMemo(() => JSON.stringify(config), [config]);

  useEffect(() => {
    onLeaveRef.current = onLeave;
  }, [onLeave]);

  const finish = useCallback(() => {
    if (leftRef.current) return;
    leftRef.current = true;
    try {
      apiRef.current?.dispose();
    } catch {
      /* déjà détruit */
    }
    apiRef.current = null;
    onLeaveRef.current();
  }, []);

  useEffect(() => {
    let cancelled = false;
    leftRef.current = false;
    setError("");
    const cfg = JSON.parse(configKey) as JitsiEmbedConfig;
    loadExternalApi(cfg.domain)
      .then(() => {
        const Ctor = window.JitsiMeetExternalAPI;
        if (cancelled || !hostRef.current || !Ctor) return;
        const api = new Ctor(cfg.domain, {
          roomName: cfg.roomName,
          parentNode: hostRef.current,
          width: "100%",
          height: "100%",
          configOverwrite: cfg.configOverwrite,
          interfaceConfigOverwrite: cfg.interfaceConfigOverwrite,
          userInfo: cfg.userInfo,
        });
        apiRef.current = api;
        api.addListener("videoConferenceLeft", finish);
        api.addListener("readyToClose", finish);
      })
      .catch(() => {
        if (!cancelled) setError("La salle vidéo n'a pas pu se charger.");
      });
    return () => {
      cancelled = true;
      try {
        apiRef.current?.dispose();
      } catch {
        /* ignore */
      }
      apiRef.current = null;
    };
  }, [configKey, finish, attempt]);

  return (
    <div
      className={
        className ?? "overflow-hidden rounded-xl border border-border bg-black"
      }
    >
      <div className="flex items-center justify-between gap-3 bg-slate-900 px-3 py-2 text-white">
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <span className="rounded bg-red-600 px-2 py-0.5 text-[10px] font-semibold">
            EN DIRECT
          </span>
          <span className="truncate">{title || "Live KlirBuild"}</span>
        </p>
        <Button size="sm" variant="secondary" onClick={finish}>
          <LogOut className="h-4 w-4" />
          {leaveLabel}
        </Button>
      </div>
      {error ? (
        <div className="space-y-3 px-4 py-10 text-center text-sm text-white">
          <p>{error}</p>
          <Button size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            Réessayer
          </Button>
        </div>
      ) : (
        <div ref={hostRef} className="h-[70vh] min-h-[360px] w-full bg-black" />
      )}
    </div>
  );
}
