"use client";

import { apiUrl } from "@/lib/api-client";
import type { MarketRegionId } from "@/lib/markets/regions";

export type PersistMarketResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

/**
 * Enregistre le marché de l'entreprise côté serveur (Company.marketRegion).
 * Réservé aux comptes ayant company:manage ; un refus (403) laisse le choix
 * local actif pour la session sans modifier l'entreprise.
 */
export async function persistCompanyMarketRegion(
  marketRegion: MarketRegionId
): Promise<PersistMarketResult> {
  try {
    const res = await fetch(apiUrl("/api/company"), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ marketRegion }),
    });
    if (res.ok) return { ok: true };
    const json = (await res.json().catch(() => ({}))) as { error?: unknown };
    return {
      ok: false,
      status: res.status,
      error:
        typeof json.error === "string"
          ? json.error
          : "Impossible d'enregistrer le marché.",
    };
  } catch {
    return { ok: false, status: 0, error: "Connexion au serveur impossible." };
  }
}
