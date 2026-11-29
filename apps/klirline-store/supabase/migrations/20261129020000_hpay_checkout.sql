/*
  HPay — session de checkout et confirmation serveur.
  Projet KlirlineCore whybbqeeqpkbkatnkjjc, storefront KlirMarket uniquement.

  - hpay_session_id : identifiant cs_test_ / cs_* renvoyé par POST /checkout/
  - hpay_transaction_id : référence marchande (UUID de commande)
  - hpay_amount : montant confirmé, chaîne à 2 décimales (ex. 2500.00)
  - hpay_currency : devise renvoyée par HPay (exemple officiel : HTG)

  payment_currency reste limité à HTG (migration 20261109173000).
  Cette migration n'applique pas de RLS nouvelle, ne touche pas
  search_products_by_image, ne publie aucun produit.

  À appliquer AVANT de déployer hpay-payment. Cette branche ne l'applique pas.
*/

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS hpay_session_id text,
  ADD COLUMN IF NOT EXISTS hpay_transaction_id text,
  ADD COLUMN IF NOT EXISTS hpay_amount text,
  ADD COLUMN IF NOT EXISTS hpay_currency text;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_hpay_amount_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_hpay_amount_check
  CHECK (hpay_amount IS NULL OR hpay_amount ~ '^[0-9]+\.[0-9]{2}$');

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_hpay_currency_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_hpay_currency_check
  CHECK (hpay_currency IS NULL OR hpay_currency ~ '^[A-Z]{3}$');

CREATE UNIQUE INDEX IF NOT EXISTS orders_hpay_session_id_uidx
  ON public.orders (hpay_session_id)
  WHERE hpay_session_id IS NOT NULL;
