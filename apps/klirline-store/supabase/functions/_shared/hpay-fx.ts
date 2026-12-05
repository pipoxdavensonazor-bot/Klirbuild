/**
 * Taux HTG par 1 unité de la devise d'encaissement HPay (USD ou CAD).
 * Décision et parsers : aucun taux inventé, aucun secret.
 *
 * La devise vient de HPAY_CURRENCY (USD par défaut, CAD tant que le compte
 * HPay test encaisse en dollars canadiens).
 *
 * Sources, dans l'ordre :
 * 1. BRH, taux de référence officiel HTG/USD :
 *    https://www.brh.ht/politique-monetaire/taux-de-change/ (HTML, parsing strict).
 *    - USD : taux BRH direct.
 *    - CAD : croisé, HTG/CAD = (HTG/USD BRH) ÷ (CAD par USD, open.er-api /v6/latest/USD).
 * 2. Repli gratuit sans clé : https://open.er-api.com/v6/latest/<DEVISE>, champ rates.HTG.
 *
 * Frankfurter (BCE) a été retiré : il ne publie pas HTG
 * (vérifié le 2026-11-29 : /currencies sans HTG, /latest?from=CAD&to=HTG → 404).
 *
 * Les plages par défaut sont des garde-fous, pas un taux :
 * USD 80–200, CAD 60–150 (open.er-api le 2026-11-29 : 131,07 HTG/USD, 92,28 HTG/CAD).
 * Surcharge : HPAY_FX_MIN_HTG_PER_<DEVISE> / HPAY_FX_MAX_HTG_PER_<DEVISE>.
 */
export const BRH_RATE_URL =
  "https://www.brh.ht/politique-monetaire/taux-de-change/";
export const OPEN_ER_API_BASE = "https://open.er-api.com/v6/latest/";
/** @deprecated utiliser openErApiUrl("USD") */
export const OPEN_ER_API_URL = `${OPEN_ER_API_BASE}USD`;

export function openErApiUrl(currency: string): string {
  return `${OPEN_ER_API_BASE}${currency}`;
}

export const FX_CACHE_TTL_MS = 60 * 60 * 1000;
export const FX_MAX_AGE_MS = 48 * 60 * 60 * 1000;
export const HPAY_SUPPORTED_CHARGE_CURRENCIES = ["USD", "CAD"] as const;
export type HpayChargeCurrency = typeof HPAY_SUPPORTED_CHARGE_CURRENCIES[number];
export const HPAY_DEFAULT_CHARGE_CURRENCY: HpayChargeCurrency = "USD";
export const FX_DEFAULT_BOUNDS: Record<HpayChargeCurrency, { min: number; max: number }> = {
  USD: { min: 80, max: 200 },
  CAD: { min: 60, max: 150 },
};
export const FX_DEFAULT_MIN_HTG_PER_USD = FX_DEFAULT_BOUNDS.USD.min;
export const FX_DEFAULT_MAX_HTG_PER_USD = FX_DEFAULT_BOUNDS.USD.max;

export type FxQuote = {
  /** HTG pour 1 unité de `currency`. */
  rate: number;
  /** Devise d'encaissement (USD, CAD). Absente = USD (anciens enregistrements). */
  currency?: string;
  source: string;
  fetchedAt: string;
  publishedAt: string | null;
};

export type FxBounds = { min: number; max: number };

export type FxRejectReason = "absent" | "stale" | "out_of_range";

export type FxCache = {
  readLatest: (currency: string) => Promise<FxQuote | null>;
  write: (quote: FxQuote) => Promise<void>;
};

function isSupported(value: string): value is HpayChargeCurrency {
  return (HPAY_SUPPORTED_CHARGE_CURRENCIES as readonly string[]).includes(value);
}

/** USD ou CAD ; toute autre valeur retombe sur USD (la session sera refusée si HPay diffère). */
export function hpayChargeCurrency(raw: string | undefined | null): HpayChargeCurrency {
  const value = (raw ?? HPAY_DEFAULT_CHARGE_CURRENCY).trim().toUpperCase();
  return isSupported(value) ? value : HPAY_DEFAULT_CHARGE_CURRENCY;
}

function quoteCurrency(quote: FxQuote): string {
  return (quote.currency ?? "USD").toUpperCase();
}

export function parseFxBounds(
  minRaw: string | undefined | null,
  maxRaw: string | undefined | null,
  currency: string = HPAY_DEFAULT_CHARGE_CURRENCY,
): FxBounds {
  const defaults = FX_DEFAULT_BOUNDS[hpayChargeCurrency(currency)];
  const min = Number(minRaw);
  const max = Number(maxRaw);
  return {
    min: minRaw != null && minRaw !== "" && Number.isFinite(min) && min > 0 ? min : defaults.min,
    max: maxRaw != null && maxRaw !== "" && Number.isFinite(max) && max > 0 ? max : defaults.max,
  };
}

/** Lit HPAY_FX_MIN_HTG_PER_<DEVISE> / HPAY_FX_MAX_HTG_PER_<DEVISE>. */
export function fxBoundsFromEnv(
  getEnv: (name: string) => string | undefined | null,
  currency: string,
): FxBounds {
  const cur = hpayChargeCurrency(currency);
  return parseFxBounds(
    getEnv(`HPAY_FX_MIN_HTG_PER_${cur}`),
    getEnv(`HPAY_FX_MAX_HTG_PER_${cur}`),
    cur,
  );
}

export function validateFxQuote(
  quote: FxQuote | null | undefined,
  nowMs: number,
  bounds: FxBounds,
  currency?: string,
): { ok: true; quote: FxQuote } | { ok: false; reason: FxRejectReason } {
  if (!quote || !Number.isFinite(quote.rate) || quote.rate <= 0) {
    return { ok: false, reason: "absent" };
  }
  if (currency && quoteCurrency(quote) !== currency.toUpperCase()) {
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
 * Convertit un total HTG dans la devise d'encaissement, arrondi au cent supérieur.
 * Ne produit jamais de montant si le taux est invalide.
 */
export function convertHtgToCharge(
  htg: unknown,
  rateHtgPerUnit: number,
): { ok: true; amount: string } | { ok: false; reason: "invalid" } {
  const n = typeof htg === "number"
    ? htg
    : typeof htg === "string" && htg.trim() !== ""
    ? Number(htg)
    : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: "invalid" };
  if (!Number.isFinite(rateHtgPerUnit) || rateHtgPerUnit <= 0) {
    return { ok: false, reason: "invalid" };
  }
  const value = n / rateHtgPerUnit;
  if (!Number.isFinite(value) || value <= 0) return { ok: false, reason: "invalid" };
  const cents = Math.ceil(value * 100 - 1e-9);
  if (!Number.isSafeInteger(cents) || cents <= 0) return { ok: false, reason: "invalid" };
  return { ok: true, amount: (cents / 100).toFixed(2) };
}

/** @deprecated alias historique, la conversion ne dépend pas de la devise. */
export const convertHtgToUsd = convertHtgToCharge;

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
    // [^>]* so end tags like </script > or </script\t\n bar> are stripped (CodeQL js/bad-tag-filter).
    .replace(/<script[\s\S]*?<\/script[^>]*>/gi, " ")
    .replace(/<style[\s\S]*?<\/style[^>]*>/gi, " ")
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

function openErTimestamps(record: Record<string, unknown>): string | null {
  const unix = Number(record.time_last_update_unix);
  return Number.isFinite(unix) && unix > 0 ? new Date(unix * 1000).toISOString() : null;
}

function openErRecord(body: unknown, base: string): Record<string, unknown> | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (record.result !== "success") return null;
  if (record.base_code !== base) return null;
  if (!record.rates || typeof record.rates !== "object") return null;
  return record;
}

/** open.er-api /v6/latest/<DEVISE> : rates.HTG = HTG pour 1 <DEVISE>. */
export function parseOpenErApi(
  body: unknown,
  currency: string,
  fetchedAt: string,
): FxQuote | null {
  const record = openErRecord(body, currency);
  if (!record) return null;
  const rate = Number((record.rates as Record<string, unknown>).HTG);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return { rate, currency, source: "open-er-api", fetchedAt, publishedAt: openErTimestamps(record) };
}

/** @deprecated utiliser parseOpenErApi(body, "USD", fetchedAt) */
export function parseOpenErApiUsd(body: unknown, fetchedAt: string): FxQuote | null {
  return parseOpenErApi(body, "USD", fetchedAt);
}

/** open.er-api /v6/latest/USD : rates.<DEVISE> = <DEVISE> pour 1 USD (pour croiser BRH). */
export function parseOpenErApiUnitsPerUsd(
  body: unknown,
  currency: string,
): { unitsPerUsd: number; publishedAt: string | null } | null {
  const record = openErRecord(body, "USD");
  if (!record) return null;
  const units = Number((record.rates as Record<string, unknown>)[currency]);
  if (!Number.isFinite(units) || units <= 0) return null;
  return { unitsPerUsd: units, publishedAt: openErTimestamps(record) };
}

/** La plus ancienne des deux dates : la fraîcheur d'un taux croisé est celle de sa source la plus vieille. */
function olderOf(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

/** HTG/<DEVISE> = (HTG/USD BRH) ÷ (<DEVISE> par USD). */
export function crossBrhRate(
  brh: { rate: number; publishedAt: string | null },
  cross: { unitsPerUsd: number; publishedAt: string | null },
  currency: string,
  fetchedAt: string,
): FxQuote | null {
  if (!Number.isFinite(brh.rate) || brh.rate <= 0) return null;
  if (!Number.isFinite(cross.unitsPerUsd) || cross.unitsPerUsd <= 0) return null;
  const rate = Number((brh.rate / cross.unitsPerUsd).toFixed(6));
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return {
    rate,
    currency,
    source: "brh-cross-open-er-api",
    fetchedAt,
    publishedAt: olderOf(brh.publishedAt, cross.publishedAt),
  };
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

async function fetchBrh(
  fetchImpl: typeof fetch,
): Promise<{ rate: number; publishedAt: string | null } | null> {
  try {
    const res = await fetchWithTimeout(fetchImpl, BRH_RATE_URL, 8000);
    if (!res.ok) return null;
    return parseBrhReferenceHtml(await res.text());
  } catch {
    return null;
  }
}

async function fetchOpenEr(fetchImpl: typeof fetch, base: string): Promise<unknown | null> {
  try {
    const res = await fetchWithTimeout(fetchImpl, openErApiUrl(base), 8000);
    if (!res.ok) return null;
    return await readJson(res);
  } catch {
    return null;
  }
}

async function tryBrh(
  fetchImpl: typeof fetch,
  fetchedAt: string,
  currency: HpayChargeCurrency,
): Promise<FxQuote | null> {
  const brh = await fetchBrh(fetchImpl);
  if (!brh) return null;
  if (currency === "USD") {
    return { rate: brh.rate, currency, source: "brh-reference", fetchedAt, publishedAt: brh.publishedAt };
  }
  const cross = parseOpenErApiUnitsPerUsd(await fetchOpenEr(fetchImpl, "USD"), currency);
  if (!cross) return null;
  return crossBrhRate(brh, cross, currency, fetchedAt);
}

async function tryOpenErApi(
  fetchImpl: typeof fetch,
  fetchedAt: string,
  currency: HpayChargeCurrency,
): Promise<FxQuote | null> {
  return parseOpenErApi(await fetchOpenEr(fetchImpl, currency), currency, fetchedAt);
}

export async function fetchHtgPerUnitQuote(
  fetchImpl: typeof fetch,
  nowMs: number,
  currency: string = HPAY_DEFAULT_CHARGE_CURRENCY,
): Promise<FxQuote | null> {
  const cur = hpayChargeCurrency(currency);
  const fetchedAt = new Date(nowMs).toISOString();
  return (
    await tryBrh(fetchImpl, fetchedAt, cur) ??
    await tryOpenErApi(fetchImpl, fetchedAt, cur)
  );
}

/** @deprecated utiliser fetchHtgPerUnitQuote(fetchImpl, nowMs, "USD") */
export function fetchHtgPerUsdQuote(fetchImpl: typeof fetch, nowMs: number) {
  return fetchHtgPerUnitQuote(fetchImpl, nowMs, "USD");
}

function isFreshCache(quote: FxQuote, nowMs: number): boolean {
  const fetched = Date.parse(quote.fetchedAt);
  return Number.isFinite(fetched) && nowMs - fetched <= FX_CACHE_TTL_MS;
}

/**
 * Lit le cache (~1 h) de la devise demandée. Si besoin, interroge BRH puis le repli gratuit.
 * Un cache de plus d'une heure mais de moins de 48 h peut servir si le réseau échoue.
 * Un taux d'une autre devise n'est jamais réutilisé. Aucun taux n'est inventé.
 */
export async function resolveHtgPerUnitRate(input: {
  cache: FxCache;
  fetchImpl: typeof fetch;
  nowMs: number;
  bounds: FxBounds;
  currency?: string;
  memory?: { quote: FxQuote; storedAtMs: number } | null;
}): Promise<
  | { ok: true; quote: FxQuote; fromCache: boolean }
  | { ok: false; reason: FxRejectReason }
> {
  const currency = hpayChargeCurrency(input.currency);
  const withCurrency = (q: FxQuote): FxQuote => ({ ...q, currency: quoteCurrency(q) });

  const memoryQuote = input.memory &&
      quoteCurrency(input.memory.quote) === currency &&
      isFreshCache(input.memory.quote, input.nowMs)
    ? input.memory.quote
    : null;
  if (memoryQuote) {
    const valid = validateFxQuote(memoryQuote, input.nowMs, input.bounds, currency);
    if (valid.ok) return { ok: true, quote: withCurrency(valid.quote), fromCache: true };
  }

  const rawCached = await input.cache.readLatest(currency).catch(() => null);
  const cached = rawCached && quoteCurrency(rawCached) === currency ? rawCached : null;
  if (cached && isFreshCache(cached, input.nowMs)) {
    const valid = validateFxQuote(cached, input.nowMs, input.bounds, currency);
    if (valid.ok) return { ok: true, quote: withCurrency(valid.quote), fromCache: true };
  }

  const fetched = await fetchHtgPerUnitQuote(input.fetchImpl, input.nowMs, currency);
  if (fetched) {
    const valid = validateFxQuote(fetched, input.nowMs, input.bounds, currency);
    if (valid.ok) {
      await input.cache.write(valid.quote).catch(() => undefined);
      return { ok: true, quote: valid.quote, fromCache: false };
    }
  }

  const fallback = cached ?? memoryQuote ?? null;
  const validFallback = validateFxQuote(fallback, input.nowMs, input.bounds, currency);
  if (validFallback.ok) return { ok: true, quote: withCurrency(validFallback.quote), fromCache: true };
  return validFallback;
}

/** @deprecated alias historique (USD par défaut). */
export const resolveHtgPerUsdRate = resolveHtgPerUnitRate;
