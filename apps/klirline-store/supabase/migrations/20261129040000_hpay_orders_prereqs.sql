/*
  HPay — prérequis sur public.orders (KlirlineCore whybbqeeqpkbkatnkjjc).

  Constaté en production le 29 nov. 2026 :
  - orders_payment_method_check n'autorisait que moncash / stripe / natcash,
    donc checkout-create ne pouvait pas insérer payment_method = 'hpay' ;
  - la colonne payment_currency (migration 20261109173000, non appliquée)
    manquait, alors que checkout-create et hpay-payment l'utilisent.

  Additif et idempotent. Compatible avec 20261109173000 (mêmes définitions,
  IF NOT EXISTS / DROP CONSTRAINT IF EXISTS). Aucune RLS, aucun produit.
*/

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_currency text;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_payment_currency_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_currency_check
  CHECK (payment_currency IS NULL OR payment_currency = 'HTG');

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_payment_method_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IS NULL OR payment_method = ANY (ARRAY['hpay'::text, 'moncash'::text, 'stripe'::text, 'natcash'::text]));
