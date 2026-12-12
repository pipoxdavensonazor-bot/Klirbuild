/** Retenue contractuelle par défaut : 10 %. */
export const DEFAULT_HOLDBACK_RATE = 10;

/** DECIMAL(14,2) — 12 chiffres avant la virgule. */
const MAX_CENTS = 99_999_999_999_99;

export type BillPaymentStatus = "pending" | "approved" | "paid";

export type HoldbackBreakdown = {
  grossAmount: number;
  holdbackRate: number;
  holdbackAmount: number;
  netPayable: number;
};

export type HoldbackReleasePlan =
  | { action: "already_released" }
  | { action: "release" }
  | { action: "reject"; error: string };

const RATE_TEXT = /^(?:\d{1,3})(?:\.\d{1,2})?$/;
const MONEY_TEXT = /^(?:\d+)(?:\.\d{1,2})?$/;

function asRateNumber(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!RATE_TEXT.test(trimmed)) return null;
  return Number(trimmed);
}

function asMoneyNumber(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!MONEY_TEXT.test(trimmed)) return null;
  return Number(trimmed);
}

/** Pourcentage 0–100, au plus deux décimales. `null` si la valeur est refusée. */
export function parseHoldbackRate(value: unknown, fallback?: number): number | null {
  if (value === undefined || value === null || value === "") {
    if (fallback === undefined) return null;
    return parseHoldbackRate(fallback);
  }
  const numeric = asRateNumber(value);
  if (numeric === null || numeric < 0 || numeric > 100) return null;
  const basisPoints = Math.round(numeric * 100);
  if (Math.abs(numeric * 100 - basisPoints) > 1e-6) return null;
  if (basisPoints < 0 || basisPoints > 10_000) return null;
  return basisPoints / 100;
}

/** Montant ≥ 0 arrondi au cent. `null` si hors plage ou non fini. */
export function parseMoney(value: unknown): number | null {
  const numeric = asMoneyNumber(value);
  if (numeric === null || numeric < 0) return null;
  const cents = Math.round((numeric + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_CENTS) return null;
  if (Math.abs(numeric * 100 - cents) > 1e-4) return null;
  return cents / 100;
}

/**
 * Retenue = arrondi au cent de (brut × taux).
 * Le net à payer est le brut moins cette retenue.
 */
export function computeHoldback(
  grossAmount: unknown,
  holdbackRatePercent: unknown
): HoldbackBreakdown | null {
  const gross = parseMoney(grossAmount);
  const rate = parseHoldbackRate(holdbackRatePercent);
  if (gross === null || rate === null) return null;
  const grossCents = Math.round(gross * 100);
  const rateBasisPoints = Math.round(rate * 100);
  const holdbackCents = Math.round((grossCents * rateBasisPoints) / 10_000);
  const netCents = grossCents - holdbackCents;
  return {
    grossAmount: grossCents / 100,
    holdbackRate: rateBasisPoints / 100,
    holdbackAmount: holdbackCents / 100,
    netPayable: netCents / 100,
  };
}

/**
 * Libérer la retenue est idempotent : une date déjà posée n'est jamais réécrite.
 * Seule une facture approuvée ou payée peut être libérée.
 */
export function planHoldbackRelease(bill: {
  status: string;
  holdbackReleasedAt: Date | null;
}): HoldbackReleasePlan {
  if (bill.holdbackReleasedAt) return { action: "already_released" };
  if (bill.status !== "approved" && bill.status !== "paid") {
    return {
      action: "reject",
      error: "Approuvez ou payez la facture avant de libérer la retenue.",
    };
  }
  return { action: "release" };
}
