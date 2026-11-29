/*
  HPay — taux HTG générique par devise d'encaissement (USD ou CAD).

  HPAY_CURRENCY choisit la devise ; le taux est « HTG pour 1 unité ».
  - hpay_fx_quotes.currency : devise du taux en cache (défaut USD = lignes
    existantes, toutes HTG/USD).
  - orders.fx_rate_htg_per_unit + orders.fx_currency : taux et devise
    utilisés à la création de session. fx_rate_htg_per_usd est conservé et
    n'est rempli que pour un encaissement USD (sens historique).

  Additif et idempotent. Aucune RLS nouvelle, aucun produit touché.
*/

ALTER TABLE public.hpay_fx_quotes
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD';

ALTER TABLE public.hpay_fx_quotes
  DROP CONSTRAINT IF EXISTS hpay_fx_quotes_currency_check;

ALTER TABLE public.hpay_fx_quotes
  ADD CONSTRAINT hpay_fx_quotes_currency_check
  CHECK (currency ~ '^[A-Z]{3}$');

CREATE INDEX IF NOT EXISTS hpay_fx_quotes_currency_fetched_at_idx
  ON public.hpay_fx_quotes (currency, fetched_at DESC);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS fx_rate_htg_per_unit numeric,
  ADD COLUMN IF NOT EXISTS fx_currency text;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_fx_rate_htg_per_unit_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_fx_rate_htg_per_unit_check
  CHECK (fx_rate_htg_per_unit IS NULL OR fx_rate_htg_per_unit > 0);

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_fx_currency_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_fx_currency_check
  CHECK (fx_currency IS NULL OR fx_currency ~ '^[A-Z]{3}$');

UPDATE public.orders
  SET fx_rate_htg_per_unit = fx_rate_htg_per_usd, fx_currency = 'USD'
  WHERE fx_rate_htg_per_usd IS NOT NULL AND fx_rate_htg_per_unit IS NULL;
