import { describe, expect, it } from "vitest";
import {
  FX_DEFAULT_BOUNDS,
  FX_DEFAULT_MAX_HTG_PER_USD,
  FX_DEFAULT_MIN_HTG_PER_USD,
  convertHtgToCharge,
  convertHtgToUsd,
  crossBrhRate,
  fxBoundsFromEnv,
  hpayChargeCurrency,
  openErApiUrl,
  parseBrhReferenceHtml,
  parseFxBounds,
  parseOpenErApi,
  parseOpenErApiUnitsPerUsd,
  parseOpenErApiUsd,
  resolveHtgPerUnitRate,
  resolveHtgPerUsdRate,
  validateFxQuote,
  type FxCache,
  type FxQuote,
} from "../../supabase/functions/_shared/hpay-fx.ts";

const NOW = Date.parse("2026-11-28T19:10:00-05:00");
const FRESH = "2026-11-28T19:02:31-05:00";
const BOUNDS = { min: FX_DEFAULT_MIN_HTG_PER_USD, max: FX_DEFAULT_MAX_HTG_PER_USD };

const OBSERVED_ER_RATE = 131.069642;
/** open.er-api /v6/latest/CAD, rates.HTG, observé le 2026-11-29. */
const OBSERVED_ER_CAD_RATE = 92.277825;
const CAD_BOUNDS = FX_DEFAULT_BOUNDS.CAD;

function quote(partial: Partial<FxQuote> = {}): FxQuote {
  return {
    rate: OBSERVED_ER_RATE,
    currency: "USD",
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
    async readLatest(currency: string) {
      if (!stored) return null;
      return (stored.currency ?? "USD") === currency ? stored : null;
    },
    async write(next) {
      stored = next;
      writes.push(next);
    },
  };
}
/** Hostname only — avoids CodeQL js/incomplete-url-substring-sanitization on URL.includes. */
function hostnameOf(input: RequestInfo | URL): string | null {
  try {
    const raw = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
    return new URL(raw).hostname;
  } catch {
    return null;
  }
}

function isBrhHost(input: RequestInfo | URL): boolean {
  const host = hostnameOf(input);
  return host === "www.brh.ht" || host === "brh.ht";
}

function isOpenErApiHost(input: RequestInfo | URL): boolean {
  return hostnameOf(input) === "open.er-api.com";
}

describe("convertHtgToCharge (CAD)", () => {
  it("converts HTG to CAD at the HTG/CAD rate, rounded up to the cent", () => {
    // 251 / 92.277825 = 2.72004… → 2.73
    expect(convertHtgToCharge(251, OBSERVED_ER_CAD_RATE)).toEqual({ ok: true, amount: "2.73" });
    // 2500 / 92.277825 = 27.0921… → 27.10
    expect(convertHtgToCharge("2500", OBSERVED_ER_CAD_RATE)).toEqual({ ok: true, amount: "27.10" });
    expect(convertHtgToCharge(923, 92.3)).toEqual({ ok: true, amount: "10.00" });
    expect(convertHtgToUsd).toBe(convertHtgToCharge);
  });
});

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
  it("accepts USD or CAD and falls back to USD otherwise", () => {
    expect(hpayChargeCurrency(undefined)).toBe("USD");
    expect(hpayChargeCurrency("usd")).toBe("USD");
    expect(hpayChargeCurrency("CAD")).toBe("CAD");
    expect(hpayChargeCurrency(" cad ")).toBe("CAD");
    expect(hpayChargeCurrency("US")).toBe("USD");
    expect(hpayChargeCurrency("EUR")).toBe("USD");
  });

  it("reads configurable plausible bounds per currency without inventing a rate", () => {
    expect(parseFxBounds(undefined, undefined)).toEqual({ min: 80, max: 200 });
    expect(parseFxBounds("90", "180")).toEqual({ min: 90, max: 180 });
    expect(parseFxBounds("0", "-1")).toEqual({ min: 80, max: 200 });
    expect(parseFxBounds(undefined, undefined, "CAD")).toEqual({ min: 60, max: 150 });
    expect(parseFxBounds("0", "", "CAD")).toEqual({ min: 60, max: 150 });
  });

  it("reads HPAY_FX_MIN/MAX_HTG_PER_<CUR> for the charge currency only", () => {
    const env: Record<string, string> = {
      HPAY_FX_MIN_HTG_PER_USD: "100",
      HPAY_FX_MAX_HTG_PER_USD: "160",
      HPAY_FX_MIN_HTG_PER_CAD: "70",
    };
    const get = (name: string) => env[name];
    expect(fxBoundsFromEnv(get, "USD")).toEqual({ min: 100, max: 160 });
    expect(fxBoundsFromEnv(get, "CAD")).toEqual({ min: 70, max: 150 });
    expect(fxBoundsFromEnv(() => undefined, "CAD")).toEqual({ min: 60, max: 150 });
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

  it("ignores decoy rates in script/style even when the end tag has spaces", () => {
    // Typical BRH page shape (labels + published date + reference rate), plus
    // an injected script/style whose closing tag is "</script >" / "</style >".
    const html = `
      <html><head>
        <script type="text/javascript">var decoy = "Taux de Référence 999.9999 Gourdes pour 1 dollar EU";</script	
 bar>
        <style type="text/css">/* Taux de Référence 888.8888 Gourdes pour 1 dollar EU */</style >
      </head><body>
        <div class="elementor-widget-container">
          <p>28 Novembre 2026</p>
          <h1>130.7568</h1>
          <h6>Taux de Référence</h6>
          <p>Gourdes pour 1 dollar EU</p>
        </div>
      </body></html>
    `;
    expect(parseBrhReferenceHtml(html)).toEqual({
      rate: 130.7568,
      publishedAt: "2026-11-28T12:00:00.000Z",
    });
  });

  it("builds /v6/latest/<CUR> and parses CAD→HTG from rates.HTG", () => {
    expect(openErApiUrl("CAD")).toBe("https://open.er-api.com/v6/latest/CAD");
    const body = {
      result: "success",
      base_code: "CAD",
      time_last_update_unix: 1795910551,
      rates: { HTG: OBSERVED_ER_CAD_RATE, USD: 0.702115 },
    };
    expect(parseOpenErApi(body, "CAD", "2026-11-29T02:30:00.000Z")).toEqual({
      rate: OBSERVED_ER_CAD_RATE,
      currency: "CAD",
      source: "open-er-api",
      fetchedAt: "2026-11-29T02:30:00.000Z",
      publishedAt: "2026-11-29T00:02:31.000Z",
    });
    // base mismatch is refused (never reuse a USD body as CAD)
    expect(parseOpenErApi(body, "USD", "2026-11-29T02:30:00.000Z")).toBeNull();
  });

  it("crosses BRH HTG/USD with CAD per USD", () => {
    const cross = parseOpenErApiUnitsPerUsd({
      result: "success",
      base_code: "USD",
      time_last_update_unix: 1795910551,
      rates: { HTG: OBSERVED_ER_RATE, CAD: 1.42427 },
    }, "CAD");
    expect(cross).toEqual({ unitsPerUsd: 1.42427, publishedAt: "2026-11-29T00:02:31.000Z" });
    const quoteCad = crossBrhRate(
      { rate: 130.7568, publishedAt: "2026-11-28T12:00:00.000Z" },
      cross!,
      "CAD",
      "2026-11-29T02:30:00.000Z",
    );
    // 130.7568 / 1.42427 = 91.8060…
    expect(quoteCad).toMatchObject({
      currency: "CAD",
      source: "brh-cross-open-er-api",
      publishedAt: "2026-11-28T12:00:00.000Z",
    });
    expect(quoteCad!.rate).toBeCloseTo(91.806, 3);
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
      currency: "USD",
      source: "open-er-api",
      fetchedAt: "2026-11-28T19:10:00.000-05:00",
      publishedAt: "2026-11-29T00:02:31.000Z",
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
    // A USD quote is never accepted for CAD.
    expect(validateFxQuote(quote(), NOW, BOUNDS, "CAD")).toEqual({ ok: false, reason: "absent" });
    expect(validateFxQuote(quote({ rate: OBSERVED_ER_CAD_RATE, currency: "CAD" }), NOW, CAD_BOUNDS, "CAD").ok)
      .toBe(true);
    expect(validateFxQuote(quote({ rate: 160, currency: "CAD" }), NOW, CAD_BOUNDS, "CAD")).toEqual({
      ok: false,
      reason: "out_of_range",
    });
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
      if (isBrhHost(input)) return new Response("not html", { status: 200 });
      if (isOpenErApiHost(input)) {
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

  it("resolves CAD from /v6/latest/CAD when BRH fails, and never reuses a USD cache", async () => {
    const cache = memoryCache(quote()); // USD cached, must be ignored for CAD
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (isBrhHost(input)) return new Response("down", { status: 503 });
      if (url === "https://open.er-api.com/v6/latest/CAD") {
        return new Response(JSON.stringify({
          result: "success",
          base_code: "CAD",
          time_last_update_unix: 1795910551,
          rates: { HTG: OBSERVED_ER_CAD_RATE },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("no", { status: 500 });
    }) as unknown as typeof fetch;
    const resolved = await resolveHtgPerUnitRate({
      cache,
      fetchImpl,
      nowMs: NOW,
      bounds: CAD_BOUNDS,
      currency: "CAD",
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.fromCache).toBe(false);
    expect(resolved.quote).toMatchObject({ rate: OBSERVED_ER_CAD_RATE, currency: "CAD", source: "open-er-api" });
    expect(cache.writes).toHaveLength(1);
    expect(cache.writes[0].currency).toBe("CAD");
    expect(calls).toContain("https://open.er-api.com/v6/latest/CAD");
    expect(calls.some((u) => u.includes("frankfurter"))).toBe(false);
    expect(convertHtgToCharge(251, resolved.quote.rate)).toEqual({ ok: true, amount: "2.73" });
  });

  it("uses the BRH cross rate first for CAD", async () => {
    const html = "<p>28 Novembre 2026</p><h1>130.7568</h1><h6>Taux de Référence</h6><p>Gourdes pour 1 dollar EU</p>";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (isBrhHost(input)) return new Response(html, { status: 200 });
      if (url === "https://open.er-api.com/v6/latest/USD") {
        return new Response(JSON.stringify({
          result: "success",
          base_code: "USD",
          time_last_update_unix: 1795910551,
          rates: { HTG: OBSERVED_ER_RATE, CAD: 1.42427 },
        }), { status: 200 });
      }
      return new Response("no", { status: 500 });
    }) as unknown as typeof fetch;
    const resolved = await resolveHtgPerUnitRate({
      cache: memoryCache(null),
      fetchImpl,
      nowMs: Date.parse("2026-11-28T19:10:00-05:00"),
      bounds: CAD_BOUNDS,
      currency: "CAD",
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.quote.source).toBe("brh-cross-open-er-api");
    expect(resolved.quote.rate).toBeCloseTo(91.806, 3);
  });

  it("refuses CAD when every source fails and only a stale CAD cache exists", async () => {
    const stale = memoryCache(quote({
      rate: OBSERVED_ER_CAD_RATE,
      currency: "CAD",
      fetchedAt: new Date(NOW - 49 * 60 * 60 * 1000).toISOString(),
      publishedAt: null,
    }));
    const resolved = await resolveHtgPerUnitRate({
      cache: stale,
      fetchImpl: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch,
      nowMs: NOW,
      bounds: CAD_BOUNDS,
      currency: "CAD",
    });
    expect(resolved).toEqual({ ok: false, reason: "stale" });
    expect(resolveHtgPerUsdRate).toBe(resolveHtgPerUnitRate);
  });
});
