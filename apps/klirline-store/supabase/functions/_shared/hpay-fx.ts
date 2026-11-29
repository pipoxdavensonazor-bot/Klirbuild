/**
 * Taux HTG par 1 USD pour le checkout HPay.
 * Décision et parsers : aucun taux inventé, aucun secret.
 *
 * Source prioritaire : taux de référence officiel BRH, page
 * https://www.brh.ht/politique-monetaire/taux-de-change/
 * (pas d'API JSON officielle ; parsing HTML strict).
 * Repli gratuit sans clé : https://open.er-api.com/v6/latest/USD
 * Second repli : https://api.frankfurter.app/latest?from=USD&to=HTG
 *
 * Les plages par défaut (80–200) sont des garde-fous, pas un taux.
 */
export const BRH_RATE_URL =
  "https://www.brh.ht/politique-monetaire/taux-de-change/";
export const OPEN_ER_API_URL = "https://open.er-api.com/v6/latest/USD";
export const FRANKFURTER_URL =
  "https://api.frankfurter.app/latest?from=USD&to=HTG";

export const FX_CACHE_TTL_MS = 60 * 60 * 1000;
export const FX_MAX_AGE_MS = 48 * 60 * 60 * 1000;
export const FX_DEFAULT_MIN_HTG_PER_USD = 80;
export const FX_DEFAULT_MAX_HTG_PER_USD = 200;
export const HPAY_DEFAULT_CHARGE_CURRENCY = "USD";

export type FxQuote = {
  rate: number;
  source: string;
  fetchedAt: string;
  publishedAt: string | null;
};

export type FxBounds = { min: number; max: number };

export type FxRejectReason = "absent" | "stale" | "out_of_range";

export type FxCache = {
  readLatest: () => Promise<FxQuote | null>;
  write: (quote: FxQuote) => Promise<void>;
};

const CURRENCY = /^[A-Z]{3}$/;

export function hpayChargeCurrency(raw: string | undefined | null): string {
  const value = (raw ?? HPAY_DEFAULT_CHARGE_CURRENCY).trim().toUpperCase();
  return CURRENCY.test(value) ? value : HPAY_DEFAULT_CHARGE_CURRENCY;
}

export function parseFxBounds(
  minRaw: string | undefined | null,
  maxRaw: string | undefined | null,
): FxBounds {
  const min = Number(minRaw);
  const max = Number(maxRaw);
  return {
    min: Number.isFinite(min) && min > 0 ? min : FX_DEFAULT_MIN_HTG_PER_USD,
    max: Number.isFinite(max) && max > 0 ? max : FX_DEFAULT_MAX_HTG_PER_USD,
  };
}

export function validateFxQuote(
  quote: FxQuote | null | undefined,
  nowMs: number,
  bounds: FxBounds,
): { ok: true; quote: FxQuote } | { ok: false; reason: FxRejectReason } {
  if (!quote || !Number.isFinite(quote.rate) || quote.rate <= 0) {
    return { ok: false, reason: "absent" };
  }
  if (quote.rate < bounds.min || quote.rate > bounds.max) {
    return { ok: false, reason: "out_of_range" };
  }
  const fetched = Date.parse(quote.fetchedAt);
  if (!Number.isFinite(fetched)) return { ok: false, reason: "absent" };
  if (nowMs - fetched > FX_MAX_AGE_MS) return { ok: false, reason: "stale" };
  if (quote.publishedAt) {
    const published = Date.parse(quote.publishedAt);
    if (Number.isFinite(published) && nowMs - published > FX_MAX_AGE_MS) {
      return { ok: false, reason: "stale" };
    }
  }
  return { ok: true, quote };
}

/**
 * Convertit un total HTG en USD, arrondi au cent supérieur.
 * Ne produit jamais de montant si le taux est invalide.
 */
export function convertHtgToUsd(
  htg: unknown,
  rateHtgPerUsd: number,
): { ok: true; amount: string } | { ok: false; reason: "invalid" } {
  const n = typeof htg === "number"
    ? htg
    : typeof htg === "string" && htg.trim() !== ""
    ? Number(htg)
    : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: "invalid" };
  if (!Number.isFinite(rateHtgPerUsd) || rateHtgPerUsd <= 0) {
    return { ok: false, reason: "invalid" };
  }
  const usd = n / rateHtgPerUsd;
  if (!Number.isFinite(usd) || usd <= 0) return { ok: false, reason: "invalid" };
  const cents = Math.ceil(usd * 100 - 1e-9);
  if (!Number.isSafeInteger(cents) || cents <= 0) return { ok: false, reason: "invalid" };
  return { ok: true, amount: (cents / 100).toFixed(2) };
}

const FR_MONTHS: Record<string, number> = {
  janvier: 0,
  fevrier: 1,
  février: 1,
  mars: 2,
  avril: 3,
  mai: 4,
  juin: 5,
  juillet: 6,
  aout: 7,
  août: 7,
  septembre: 8,
  octobre: 9,
  novembre: 10,
  decembre: 11,
  décembre: 11,
};

function parseFrenchDate(text: string): string | null {
  const match = text.match(
    /(\d{1,2})\s+(janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)\s+(\d{4})/i,
  );
  if (!match) return null;
  const day = Number(match[1]);
  const month = FR_MONTHS[match[2].toLowerCase()];
  const year = Number(match[3]);
  if (!Number.isInteger(day) || month == null || !Number.isInteger(year)) return null;
  const utc = Date.UTC(year, month, day, 12, 0, 0);
  return new Date(utc).toISOString();
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parse le taux de référence BRH (gourdes pour 1 dollar EU) depuis le HTML officiel. */
export function parseBrhReferenceHtml(html: string): {
  rate: number;
  publishedAt: string | null;
} | null {
  if (typeof html !== "string" || html.length < 40 || html.length > 2_000_000) {
    return null;
  }
  const text = stripTags(html);
  if (!/taux\s+de\s+r[eé]f[eé]rence/i.test(text)) return null;
  if (!/gourdes?\s+pour\s+1\s+dollar/i.test(text)) return null;
  const near = text.match(
    /taux\s+de\s+r[eé]f[eé]rence[^0-9]{0,80}(\d{2,4}[.,]\d{2,6})|(\d{2,4}[.,]\d{2,6})[^0-9]{0,80}taux\s+de\s+r[eé]f[eé]rence/i,
  );
  const raw = (near?.[1] || near?.[2] || "").replace(",", ".");
  const rate = Number(raw);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return { rate, publishedAt: parseFrenchDate(text) };
}

export function parseOpenErApiUsd(body: unknown, fetchedAt: string): FxQuote | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (record.result !== "success") return null;
  if (record.base_code !== "USD") return null;
  const rates = record.rates;
  if (!rates || typeof rates !== "object") return null;
  const rate = Number((rates as Record<string, unknown>).HTG);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const unix = Number(record.time_last_update_unix);
  const publishedAt = Number.isFinite(unix) && unix > 0
    ? new Date(unix * 1000).toISOString()
    : null;
  return { rate, source: "open-er-api", fetchedAt, publishedAt };
}

export function parseFrankfurterUsdHtg(body: unknown, fetchedAt: string): FxQuote | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (record.base !== "USD") return null;
  const rates = record.rates;
  if (!rates || typeof rates !== "object") return null;
  const rate = Number((rates as Record<string, unknown>).HTG);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const date = typeof record.date === "string" ? record.date.trim() : "";
  const publishedAt = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(`${date}T12:00:00.000Z`).toISOString()
    : null;
  return { rate, source: "frankfurter", fetchedAt, publishedAt };
}

async function readJson(res: Response): Promise<unknown | null> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "text/html,application/json" },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function tryBrh(fetchImpl: typeof fetch, fetchedAt: string): Promise<FxQuote | null> {
  try {
    const res = await fetchWithTimeout(fetchImpl, BRH_RATE_URL, 8000);
    if (!res.ok) return null;
    const html = await res.text();
    const parsed = parseBrhReferenceHtml(html);
    if (!parsed) return null;
    return {
      rate: parsed.rate,
      source: "brh-reference",
      fetchedAt,
      publishedAt: parsed.publishedAt,
    };
  } catch {
    return null;
  }
}

async function tryOpenErApi(fetchImpl: typeof fetch, fetchedAt: string): Promise<FxQuote | null> {
  try {
    const res = await fetchWithTimeout(fetchImpl, OPEN_ER_API_URL, 8000);
    if (!res.ok) return null;
    return parseOpenErApiUsd(await readJson(res), fetchedAt);
  } catch {
    return null;
  }
}

async function tryFrankfurter(fetchImpl: typeof fetch, fetchedAt: string): Promise<FxQuote | null> {
  try {
    const res = await fetchWithTimeout(fetchImpl, FRANKFURTER_URL, 8000);
    if (!res.ok) return null;
    return parseFrankfurterUsdHtg(await readJson(res), fetchedAt);
  } catch {
    return null;
  }
}

export async function fetchHtgPerUsdQuote(
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<FxQuote | null> {
  const fetchedAt = new Date(nowMs).toISOString();
  return (
    await tryBrh(fetchImpl, fetchedAt) ??
    await tryOpenErApi(fetchImpl, fetchedAt) ??
    await tryFrankfurter(fetchImpl, fetchedAt)
  );
}

function isFreshCache(quote: FxQuote, nowMs: number): boolean {
  const fetched = Date.parse(quote.fetchedAt);
  return Number.isFinite(fetched) && nowMs - fetched <= FX_CACHE_TTL_MS;
}

/**
 * Lit le cache (~1 h). Si besoin, interroge BRH puis les replis gratuits.
 * Un cache de plus d'une heure mais de moins de 48 h peut servir si le réseau échoue.
 * Aucun taux n'est inventé.
 */
export async function resolveHtgPerUsdRate(input: {
  cache: FxCache;
  fetchImpl: typeof fetch;
  nowMs: number;
  bounds: FxBounds;
  memory?: { quote: FxQuote; storedAtMs: number } | null;
}): Promise<
  | { ok: true; quote: FxQuote; fromCache: boolean }
  | { ok: false; reason: FxRejectReason }
> {
  const memoryQuote = input.memory && isFreshCache(input.memory.quote, input.nowMs)
    ? input.memory.quote
    : null;
  if (memoryQuote) {
    const valid = validateFxQuote(memoryQuote, input.nowMs, input.bounds);
    if (valid.ok) return { ok: true, quote: valid.quote, fromCache: true };
  }

  const cached = await input.cache.readLatest().catch(() => null);
  if (cached && isFreshCache(cached, input.nowMs)) {
    const valid = validateFxQuote(cached, input.nowMs, input.bounds);
    if (valid.ok) return { ok: true, quote: valid.quote, fromCache: true };
  }

  const fetched = await fetchHtgPerUsdQuote(input.fetchImpl, input.nowMs);
  if (fetched) {
    const valid = validateFxQuote(fetched, input.nowMs, input.bounds);
    if (valid.ok) {
      await input.cache.write(valid.quote).catch(() => undefined);
      return { ok: true, quote: valid.quote, fromCache: false };
    }
  }

  const fallback = cached ?? memoryQuote ?? null;
  const validFallback = validateFxQuote(fallback, input.nowMs, input.bounds);
  if (validFallback.ok) return { ok: true, quote: validFallback.quote, fromCache: true };
  if (validFallback.reason) return validFallback;
  return { ok: false, reason: "absent" };
}
