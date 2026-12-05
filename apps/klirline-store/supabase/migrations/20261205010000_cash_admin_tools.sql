/*
  Outils admin Cash (2026-12-05) — KlirMarket, projet KlirlineCore whybbqeeqpkbkatnkjjc.

  Additif et idempotent. Aucun changement sur HPay / Stripe / versements.

  1. Confirmation admin des espèces
     - admin_confirm_cash_received(order, note) : SECURITY DEFINER, admins seulement,
       note obligatoire (>= 5 car.), trace orders.cash_received_by/_at/_note
       + journal cash_order_events.
     - confirm_cash_payment (bouton vendeur « J'ai reçu les espèces ») : même
       comportement, écrit en plus une ligne dans le journal.

  2. Annulation d'une commande Cash jamais retirée
     - cancel_cash_order(order, reason) : admin, ou vendeur de la commande.
       Commande pending + espèces non reçues + fiche non livrée seulement.
       orders.status = cancelled (+ cancelled_at/_by/_reason), fiche vendeur
       status = cancelled. Stock : le catalogue n'a pas de quantités
       (products.in_stock booléen, aucune décrémentation à la commande), donc rien
       à libérer : stock_released = false dans la réponse.
       L'e-mail acheteur part de l'Edge Function cash-order-cancel (Resend).
     - Aucune annulation automatique.

  3. Commission 8 % des ventes Cash
     - order_fulfillments.commission_settled_at/_by/_note
     - vue cash_commissions (security_invoker) : commissions des commandes cash
       dont les espèces ont été reçues ; statut due / settled. Le vendeur ne voit
       que les siennes, l'admin voit tout (RLS des tables + filtre explicite).
     - admin_mark_commission_settled(fulfillment, note) : admins, note >= 5 car.

  Vue admin cash_orders_admin (security_invoker, filtrée is_admin()) : liste des
  commandes Cash. Aucune donnée KYC (vendor_applications n'est pas lue).
*/

-- ---------------------------------------------------------------- colonnes
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS cash_received_note text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS cancel_reason text;

ALTER TABLE public.order_fulfillments
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS commission_settled_at timestamptz,
  ADD COLUMN IF NOT EXISTS commission_settled_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS commission_settled_note text;

ALTER TABLE public.order_fulfillments DROP CONSTRAINT IF EXISTS order_fulfillments_status_check;
ALTER TABLE public.order_fulfillments
  ADD CONSTRAINT order_fulfillments_status_check
  CHECK (status = ANY (ARRAY['awaiting_cash'::text, 'paid'::text, 'preparing'::text, 'shipped'::text, 'delivered'::text, 'payout_ready'::text, 'paid_out'::text, 'disputed'::text, 'cancelled'::text]));

-- ---------------------------------------------------------------- journal
CREATE TABLE IF NOT EXISTS public.cash_order_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  fulfillment_id uuid REFERENCES public.order_fulfillments(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN (
    'cash_confirmed_seller', 'cash_confirmed_admin', 'cancelled_seller', 'cancelled_admin',
    'commission_settled', 'cancel_email_sent', 'cancel_email_skipped', 'cancel_email_failed')),
  actor_id uuid REFERENCES auth.users(id),
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'seller', 'system')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cash_order_events_order_idx ON public.cash_order_events(order_id, created_at DESC);

ALTER TABLE public.cash_order_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cash_order_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cash_order_events TO authenticated;
GRANT ALL ON public.cash_order_events TO service_role;
DROP POLICY IF EXISTS cash_order_events_admin_select ON public.cash_order_events;
CREATE POLICY cash_order_events_admin_select ON public.cash_order_events
  FOR SELECT TO authenticated USING ((SELECT public.is_admin()));

-- ------------------------------------------------- 1a. confirmation vendeur (journal ajouté)
CREATE OR REPLACE FUNCTION public.confirm_cash_payment(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  o public.orders;
  v_uid uuid := auth.uid();
  v_admin boolean := public.is_admin();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;
  IF o.payment_method IS DISTINCT FROM 'cash' THEN
    RAISE EXCEPTION 'Not a cash order' USING ERRCODE = '22023';
  END IF;
  IF NOT v_admin AND NOT EXISTS (
    SELECT 1 FROM public.order_fulfillments f
    WHERE f.order_id = p_order_id AND f.seller_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF o.status = 'completed' THEN
    RETURN jsonb_build_object('order_id', o.id, 'status', o.status, 'already', true);
  END IF;
  IF o.status <> 'pending' THEN
    RAISE EXCEPTION 'Order is not pending' USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
  SET status = 'completed', cash_received_at = now(), cash_received_by = v_uid
  WHERE id = p_order_id;

  PERFORM public.create_cash_order_fulfillments(p_order_id);

  UPDATE public.order_fulfillments
  SET status = 'delivered',
      delivered_at = COALESCE(delivered_at, now()),
      updated_at = now()
  WHERE order_id = p_order_id
    AND status IN ('awaiting_cash', 'paid', 'preparing', 'shipped');

  INSERT INTO public.cash_order_events (order_id, action, actor_id, actor_role)
  VALUES (p_order_id,
          CASE WHEN v_admin THEN 'cash_confirmed_admin' ELSE 'cash_confirmed_seller' END,
          v_uid,
          CASE WHEN v_admin THEN 'admin' ELSE 'seller' END);

  RETURN jsonb_build_object('order_id', p_order_id, 'status', 'completed', 'already', false);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_cash_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_cash_payment(uuid) TO authenticated, service_role;

-- ------------------------------------------------- 1b. confirmation admin avec note
CREATE OR REPLACE FUNCTION public.admin_confirm_cash_received(p_order_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  o public.orders;
  v_uid uuid := auth.uid();
  v_note text := NULLIF(btrim(p_note), '');
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL OR length(v_note) < 5 THEN
    RAISE EXCEPTION 'A note (>= 5 chars) is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;
  IF o.payment_method IS DISTINCT FROM 'cash' THEN
    RAISE EXCEPTION 'Not a cash order' USING ERRCODE = '22023';
  END IF;
  IF o.status = 'completed' THEN
    RETURN jsonb_build_object('order_id', o.id, 'status', o.status, 'already', true);
  END IF;
  IF o.status <> 'pending' THEN
    RAISE EXCEPTION 'Order is not pending (status %)', o.status USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
  SET status = 'completed', cash_received_at = now(), cash_received_by = v_uid,
      cash_received_note = left(v_note, 500)
  WHERE id = p_order_id;

  PERFORM public.create_cash_order_fulfillments(p_order_id);

  UPDATE public.order_fulfillments
  SET status = 'delivered', delivered_at = COALESCE(delivered_at, now()), updated_at = now()
  WHERE order_id = p_order_id
    AND status IN ('awaiting_cash', 'paid', 'preparing', 'shipped');

  INSERT INTO public.cash_order_events (order_id, action, actor_id, actor_role, note)
  VALUES (p_order_id, 'cash_confirmed_admin', v_uid, 'admin', left(v_note, 500));

  RETURN jsonb_build_object('order_id', p_order_id, 'status', 'completed', 'already', false);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_confirm_cash_received(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_confirm_cash_received(uuid, text) TO authenticated;

-- ------------------------------------------------- 2. annulation (admin ou vendeur)
CREATE OR REPLACE FUNCTION public.cancel_cash_order(p_order_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  o public.orders;
  v_uid uuid := auth.uid();
  v_admin boolean := public.is_admin();
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL OR length(v_reason) < 5 THEN
    RAISE EXCEPTION 'A reason (>= 5 chars) is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;
  IF o.payment_method IS DISTINCT FROM 'cash' THEN
    RAISE EXCEPTION 'Not a cash order' USING ERRCODE = '22023';
  END IF;
  -- Vendeur : seulement si toutes les fiches de la commande sont à lui.
  IF NOT v_admin AND (
    NOT EXISTS (SELECT 1 FROM public.order_fulfillments f WHERE f.order_id = p_order_id AND f.seller_id = v_uid)
    OR EXISTS (SELECT 1 FROM public.order_fulfillments f WHERE f.order_id = p_order_id AND f.seller_id <> v_uid)
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF o.status = 'cancelled' THEN
    RETURN jsonb_build_object('order_id', o.id, 'status', o.status, 'already', true, 'stock_released', false);
  END IF;
  IF o.status <> 'pending' OR o.cash_received_at IS NOT NULL THEN
    RAISE EXCEPTION 'Only a pending cash order without received cash can be cancelled' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.order_fulfillments f
    WHERE f.order_id = p_order_id AND f.status NOT IN ('awaiting_cash', 'paid', 'preparing', 'shipped', 'cancelled')
  ) THEN
    RAISE EXCEPTION 'Order already delivered or in payout' USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
  SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, cancel_reason = left(v_reason, 500)
  WHERE id = p_order_id;

  UPDATE public.order_fulfillments
  SET status = 'cancelled', cancelled_at = now(), updated_at = now()
  WHERE order_id = p_order_id AND status <> 'cancelled';

  INSERT INTO public.cash_order_events (order_id, action, actor_id, actor_role, note)
  VALUES (p_order_id,
          CASE WHEN v_admin THEN 'cancelled_admin' ELSE 'cancelled_seller' END,
          v_uid,
          CASE WHEN v_admin THEN 'admin' ELSE 'seller' END,
          left(v_reason, 500));

  -- Stock : pas de quantités gérées (products.in_stock booléen, jamais décrémenté).
  RETURN jsonb_build_object('order_id', p_order_id, 'status', 'cancelled', 'already', false, 'stock_released', false);
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_cash_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_cash_order(uuid, text) TO authenticated;

-- ------------------------------------------------- 3. commission réglée
CREATE OR REPLACE FUNCTION public.admin_mark_commission_settled(p_fulfillment_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  f public.order_fulfillments;
  o public.orders;
  v_uid uuid := auth.uid();
  v_note text := NULLIF(btrim(p_note), '');
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL OR length(v_note) < 5 THEN
    RAISE EXCEPTION 'A note (>= 5 chars) is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO f FROM public.order_fulfillments WHERE id = p_fulfillment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = f.order_id;
  IF o.payment_method IS DISTINCT FROM 'cash' THEN
    RAISE EXCEPTION 'Not a cash sale' USING ERRCODE = '22023';
  END IF;
  IF o.status <> 'completed' OR o.cash_received_at IS NULL THEN
    RAISE EXCEPTION 'Cash not received yet: no commission due' USING ERRCODE = '22023';
  END IF;
  IF f.commission_settled_at IS NOT NULL THEN
    RETURN jsonb_build_object('fulfillment_id', f.id, 'status', 'settled', 'already', true);
  END IF;

  UPDATE public.order_fulfillments
  SET commission_settled_at = now(), commission_settled_by = v_uid,
      commission_settled_note = left(v_note, 500), updated_at = now()
  WHERE id = p_fulfillment_id;

  INSERT INTO public.cash_order_events (order_id, fulfillment_id, action, actor_id, actor_role, note)
  VALUES (f.order_id, f.id, 'commission_settled', v_uid, 'admin', left(v_note, 500));

  RETURN jsonb_build_object('fulfillment_id', f.id, 'status', 'settled', 'already', false,
                            'commission_amount', f.commission_amount);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_mark_commission_settled(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_commission_settled(uuid, text) TO authenticated;

-- ------------------------------------------------- vues (security_invoker)
CREATE OR REPLACE VIEW public.cash_commissions
WITH (security_invoker = true) AS
SELECT
  f.id AS fulfillment_id,
  f.order_id,
  f.seller_id,
  (SELECT max(p.seller_shop_name) FROM public.order_items oi
     JOIN public.products p ON p.id = oi.product_id
    WHERE oi.order_id = f.order_id AND p.seller_id = f.seller_id) AS seller_shop_name,
  f.gross_amount,
  f.commission_rate,
  f.commission_amount,
  o.cash_received_at,
  CASE WHEN f.commission_settled_at IS NULL THEN 'due' ELSE 'settled' END AS commission_status,
  f.commission_settled_at,
  CASE WHEN (SELECT public.is_admin()) THEN f.commission_settled_by END AS commission_settled_by,
  CASE WHEN (SELECT public.is_admin()) THEN f.commission_settled_note END AS commission_settled_note
FROM public.order_fulfillments f
JOIN public.orders o ON o.id = f.order_id
WHERE o.payment_method = 'cash'
  AND o.status = 'completed'
  AND o.cash_received_at IS NOT NULL
  AND f.status <> 'cancelled'
  AND (f.seller_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

REVOKE ALL ON public.cash_commissions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cash_commissions TO authenticated;

CREATE OR REPLACE VIEW public.cash_orders_admin
WITH (security_invoker = true) AS
SELECT
  o.id AS order_id,
  o.created_at,
  o.status AS order_status,
  o.total,
  o.shipping_fee,
  COALESCE(o.delivery_method, 'shipping') AS delivery_method,
  o.shipping_full_name,
  o.shipping_phone,
  o.shipping_city,
  o.shipping_department,
  o.cash_received_at,
  o.cash_received_by,
  o.cash_received_note,
  o.cancelled_at,
  o.cancelled_by,
  o.cancel_reason,
  f.id AS fulfillment_id,
  f.seller_id,
  f.status AS fulfillment_status,
  f.commission_amount,
  f.commission_settled_at,
  (SELECT max(p.seller_shop_name) FROM public.order_items oi
     JOIN public.products p ON p.id = oi.product_id
    WHERE oi.order_id = o.id AND (f.seller_id IS NULL OR p.seller_id = f.seller_id)) AS seller_shop_name,
  (SELECT string_agg(p.name, ', ' ORDER BY p.name) FROM public.order_items oi
     JOIN public.products p ON p.id = oi.product_id
    WHERE oi.order_id = o.id) AS product_names,
  (o.guest_email IS NOT NULL OR o.user_id IS NOT NULL) AS buyer_contactable
FROM public.orders o
LEFT JOIN public.order_fulfillments f ON f.order_id = o.id
WHERE o.payment_method = 'cash'
  AND (SELECT public.is_admin());

REVOKE ALL ON public.cash_orders_admin FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cash_orders_admin TO authenticated;
