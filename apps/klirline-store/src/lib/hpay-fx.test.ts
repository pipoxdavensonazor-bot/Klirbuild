import { describe, expect, it } from "vitest";
import {
  FX_DEFAULT_MAX_HTG_PER_USD,
  FX_DEFAULT_MIN_HTG_PER_USD,
  convertHtgToUsd,
  hpayChargeCurrency,
  parseBrhReferenceHtml,
  parseFrankfurterUsdHtg,
  parseFxBounds,
  parseOpenErApiUsd,
  resolveHtgPerUsdRate,
  validateFxQuote,
  type FxCache,
  type FxQuote,
} from "../../supabase/functions/_shared/hpay-fx.ts";

const NOW = Date.parse("2026-11-28T19:10:00-05:00");
const FRESH = "2026-11-28T19:02:31-05:00";
const BOUNDS = { min: FX_DEFAULT_MIN_HTG_PER_USD, max: FX_DEFAULT_MAX_HTG_PER_USD };

const OBSERVED_ER_RATE = 131.069642;

function quote(partial: Partial<FxQuote> = {}): FxQuote {
  return {
    rate: OBSERVED_ER_RATE,
    source: "open-er-api",
    fetchedAt: new Date(FRESH).toISOString(),
    publishedAt: "2026-11-29T00:02:31.000Z",
    ...partial,
  };
}

function memoryCache(initial: FxQuote | null = null): FxCache & { writes: FxQuote[] } {
  let stored = initial;
  const writes: FxQuote[] = [];
  return {
    writes,
    async readLatest() {
      return stored;
    },
    async write(next) {
      stored = next;
      writes.push(next);
    },
  };
}

describe("convertHtgToUsd", () => {
  it("rounds up to the next cent and formats two decimals", () => {
    // 2500 / 131.069642 = 19.07357… → 19.08
    expect(convertHtgToUsd(2500, OBSERVED_ER_RATE)).toEqual({ ok: true, amount: "19.08" });
    expect(convertHtgToUsd("2500.00", OBSERVED_ER_RATE)).toEqual({ ok: true, amount: "19.08" });
    expect(convertHtgToUsd(2000, 100)).toEqual({ ok: true, amount: "20.00" });
    expect(convertHtgToUsd(2000.01, 100)).toEqual({ ok: true, amount: "20.01" });
    expect(convertHtgToUsd(1, OBSERVED_ER_RATE)).toEqual({ ok: true, amount: "0.01" });
  });

  it("does not bump an exact cent and rejects invalid inputs", () => {
    expect(convertHtgToUsd(1310.69642, OBSERVED_ER_RATE)).toEqual({ ok: true, amount: "10.00" });
    expect(convertHtgToUsd(0, OBSERVED_ER_RATE).ok).toBe(false);
    expect(convertHtgToUsd(2500, 0).ok).toBe(false);
    expect(convertHtgToUsd("abc", OBSERVED_ER_RATE).ok).toBe(false);
    expect(convertHtgToUsd(-10, OBSERVED_ER_RATE).ok).toBe(false);
  });
});

describe("hpayChargeCurrency and bounds", () => {
  it("defaults to USD and ignores invalid codes", () => {
    expect(hpayChargeCurrency(undefined)).toBe("USD");
    expect(hpayChargeCurrency("usd")).toBe("USD");
    expect(hpayChargeCurrency("CAD")).toBe("CAD");
    expect(hpayChargeCurrency("US")).toBe("USD");
  });

  it("reads configurable plausible bounds without inventing a rate", () => {
    expect(parseFxBounds(undefined, undefined)).toEqual({ min: 80, max: 200 });
    expect(parseFxBounds("90", "180")).toEqual({ min: 90, max: 180 });
    expect(parseFxBounds("0", "-1")).toEqual({ min: 80, max: 200 });
  });
});

describe("parse rate sources", () => {
  it("parses the official BRH reference HTML", () => {
    const html = `
      <html><body>
        <p>28 Novembre 2026</p>
        <h1>130.7568</h1>
        <h6>Taux de Référence</h6>
        <p>Gourdes pour 1 dollar EU</p>
      </body></html>
    `;
    expect(parseBrhReferenceHtml(html)).toEqual({
      rate: 130.7568,
      publishedAt: "2026-11-28T12:00:00.000Z",
    });
    expect(parseBrhReferenceHtml("<p>130.7568</p>")).toBeNull();
  });

  it("parses open.er-api.com USD→HTG", () => {
    const parsed = parseOpenErApiUsd({
      result: "success",
      base_code: "USD",
      time_last_update_unix: 1795910551,
      rates: { HTG: OBSERVED_ER_RATE, CAD: 1.42427 },
    }, "2026-11-28T19:10:00.000-05:00");
    expect(parsed).toEqual({
      rate: OBSERVED_ER_RATE,
      source: "open-er-api",
      fetchedAt: "2026-11-28T19:10:00.000-05:00",
      publishedAt: "2026-11-29T00:02:31.000Z",
    });
  });

  it("parses Frankfurter USD→HTG", () => {
    const parsed = parseFrankfurterUsdHtg({
      base: "USD",
      date: "2026-11-28",
      rates: { HTG: 131.07 },
    }, "2026-11-28T19:10:00.000-05:00");
    expect(parsed).toMatchObject({
      rate: 131.07,
      source: "frankfurter",
      publishedAt: "2026-11-28T12:00:00.000Z",
    });
  });
});

describe("validateFxQuote", () => {
  it("refuses a missing, stale or out-of-range rate", () => {
    expect(validateFxQuote(null, NOW, BOUNDS)).toEqual({ ok: false, reason: "absent" });
    expect(validateFxQuote(quote({ rate: 0 }), NOW, BOUNDS)).toEqual({
      ok: false,
      reason: "absent",
    });
    const staleFetched = new Date(NOW - 49 * 60 * 60 * 1000).toISOString();
    expect(validateFxQuote(quote({ fetchedAt: staleFetched, publishedAt: null }), NOW, BOUNDS))
      .toEqual({ ok: false, reason: "stale" });
    const stalePublished = new Date(NOW - 49 * 60 * 60 * 1000).toISOString();
    expect(validateFxQuote(quote({ publishedAt: stalePublished }), NOW, BOUNDS))
      .toEqual({ ok: false, reason: "stale" });
    expect(validateFxQuote(quote({ rate: 40 }), NOW, BOUNDS)).toEqual({
      ok: false,
      reason: "out_of_range",
    });
    expect(validateFxQuote(quote({ rate: 250 }), NOW, BOUNDS)).toEqual({
      ok: false,
      reason: "out_of_range",
    });
    expect(validateFxQuote(quote(), NOW, BOUNDS).ok).toBe(true);
  });
});

describe("resolveHtgPerUsdRate", () => {
  it("reuses a fresh cache and does not invent a rate when sources fail", async () => {
    const cached = quote();
    const cache = memoryCache(cached);
    const fetchImpl = (async () => {
      throw new Error("network should not be called");
    }) as unknown as typeof fetch;
    const hit = await resolveHtgPerUsdRate({
      cache,
      fetchImpl,
      nowMs: NOW,
      bounds: BOUNDS,
    });
    expect(hit).toEqual({ ok: true, quote: cached, fromCache: true });

    const empty = memoryCache(null);
    const miss = await resolveHtgPerUsdRate({
      cache: empty,
      fetchImpl: (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
      nowMs: NOW,
      bounds: BOUNDS,
    });
    expect(miss).toEqual({ ok: false, reason: "absent" });

    const staleCache = memoryCache(quote({
      fetchedAt: new Date(NOW - 49 * 60 * 60 * 1000).toISOString(),
      publishedAt: null,
    }));
    const stale = await resolveHtgPerUsdRate({
      cache: staleCache,
      fetchImpl: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch,
      nowMs: NOW,
      bounds: BOUNDS,
    });
    expect(stale).toEqual({ ok: false, reason: "stale" });

    const outOfRangeCache = memoryCache(quote({
      rate: 40,
      fetchedAt: new Date(NOW - 2 * 60 * 60 * 1000).toISOString(),
    }));
    const out = await resolveHtgPerUsdRate({
      cache: outOfRangeCache,
      fetchImpl: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch,
      nowMs: NOW,
      bounds: BOUNDS,
    });
    expect(out).toEqual({ ok: false, reason: "out_of_range" });

    // Cache older than 1 h but younger than 48 h may be reused if refresh fails.
    const aging = quote({
      fetchedAt: new Date(NOW - 2 * 60 * 60 * 1000).toISOString(),
    });
    const agingCache = memoryCache(aging);
    const fallback = await resolveHtgPerUsdRate({
      cache: agingCache,
      fetchImpl: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch,
      nowMs: NOW,
      bounds: BOUNDS,
    });
    expect(fallback).toEqual({ ok: true, quote: aging, fromCache: true });
  });

  it("stores a successful fallback quote", async () => {
    const cache = memoryCache(null);
    const body = {
      result: "success",
      base_code: "USD",
      time_last_update_unix: 1795910551,
      rates: { HTG: OBSERVED_ER_RATE },
    };
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("brh.ht")) return new Response("not html", { status: 200 });
      if (url.includes("open.er-api.com")) {
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("no", { status: 500 });
    }) as unknown as typeof fetch;
    const resolved = await resolveHtgPerUsdRate({
      cache,
      fetchImpl,
      nowMs: NOW,
      bounds: BOUNDS,
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.fromCache).toBe(false);
    expect(resolved.quote.source).toBe("open-er-api");
    expect(resolved.quote.rate).toBe(OBSERVED_ER_RATE);
    expect(cache.writes).toHaveLength(1);
  });
});
