/*
  Checkout v2 — Cash (espèces) et mode de livraison (retrait / livraison).
  Projet KlirlineCore whybbqeeqpkbkatnkjjc, storefront KlirMarket.

  Additif et idempotent. MonCash / NatCash restent acceptés en base
  (commandes existantes, frontend production actuel) : rien n'est supprimé.

  orders
  - payment_method : ajoute 'cash'
  - delivery_method : 'shipping' | 'pickup' (NULL = commande historique, livraison)
  - cash_received_at / cash_received_by : confirmation de réception des espèces

  order_fulfillments
  - status : ajoute 'awaiting_cash' (commande cash en attente des espèces)
  - garde-fou : pour une commande cash, net_amount est toujours 0 et
    payout_provider = 'cash'. Le vendeur encaisse les espèces lui-même :
    aucun versement en ligne (seller-payout refuse un net <= 0). La commission
    (commission_amount, 8 %) reste due par le vendeur à Klirline.

  RPC
  - create_cash_order_fulfillments(order) : service_role (checkout-create)
  - confirm_cash_payment(order) : vendeur de la commande ou admin
  - get_pickup_shops(product_ids) : infos boutique publiques pour le retrait
*/

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_method text,
  ADD COLUMN IF NOT EXISTS cash_received_at timestamptz,
  ADD COLUMN IF NOT EXISTS cash_received_by uuid REFERENCES auth.users(id);

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_delivery_method_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_delivery_method_check
  CHECK (delivery_method IS NULL OR delivery_method IN ('shipping', 'pickup'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IS NULL OR payment_method = ANY (ARRAY['hpay'::text, 'moncash'::text, 'stripe'::text, 'natcash'::text, 'cash'::text]));

ALTER TABLE public.order_fulfillments DROP CONSTRAINT IF EXISTS order_fulfillments_status_check;
ALTER TABLE public.order_fulfillments
  ADD CONSTRAINT order_fulfillments_status_check
  CHECK (status = ANY (ARRAY['awaiting_cash'::text, 'paid'::text, 'preparing'::text, 'shipped'::text, 'delivered'::text, 'payout_ready'::text, 'paid_out'::text, 'disputed'::text]));

CREATE OR REPLACE FUNCTION public.guard_cash_fulfillment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = NEW.order_id AND o.payment_method = 'cash'
  ) THEN
    NEW.net_amount := 0;
    NEW.payout_provider := 'cash';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_fulfillments_cash_guard ON public.order_fulfillments;
CREATE TRIGGER order_fulfillments_cash_guard
  BEFORE INSERT OR UPDATE ON public.order_fulfillments
  FOR EACH ROW EXECUTE FUNCTION public.guard_cash_fulfillment();

REVOKE ALL ON FUNCTION public.guard_cash_fulfillment() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_cash_order_fulfillments(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rate numeric := 0.08;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = p_order_id AND o.payment_method = 'cash'
  ) THEN
    RAISE EXCEPTION 'Not a cash order' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.order_fulfillments
    (order_id, seller_id, status, gross_amount, commission_rate, commission_amount, net_amount, payout_provider)
  SELECT oi.order_id, p.seller_id, 'awaiting_cash',
         COALESCE(SUM(oi.price * oi.quantity), 0),
         v_rate,
         ROUND(COALESCE(SUM(oi.price * oi.quantity), 0) * v_rate, 2),
         0,
         'cash'
  FROM public.order_items oi
  JOIN public.products p ON p.id = oi.product_id
  WHERE oi.order_id = p_order_id AND p.seller_id IS NOT NULL
  GROUP BY oi.order_id, p.seller_id
  ON CONFLICT (order_id, seller_id) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.create_cash_order_fulfillments(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_cash_order_fulfillments(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_cash_payment(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  o public.orders;
  v_uid uuid := auth.uid();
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
  IF NOT public.is_admin() AND NOT EXISTS (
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

  -- Espèces remises à la remise du colis : la commande est livrée.
  UPDATE public.order_fulfillments
  SET status = 'delivered',
      delivered_at = COALESCE(delivered_at, now()),
      updated_at = now()
  WHERE order_id = p_order_id
    AND status IN ('awaiting_cash', 'paid', 'preparing', 'shipped');

  RETURN jsonb_build_object('order_id', p_order_id, 'status', 'completed', 'already', false);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_cash_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_cash_payment(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_pickup_shops(p_product_ids uuid[])
RETURNS TABLE(seller_id uuid, business_name text, business_address text, city text, department text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT ON (va.user_id)
    va.user_id, va.business_name, va.business_address, va.city, va.department
  FROM public.products p
  JOIN public.vendor_applications va
    ON va.user_id = p.seller_id AND va.status = 'approved'
  WHERE p.id = ANY (p_product_ids[1:50])
    AND p.seller_id IS NOT NULL
    AND COALESCE(p.published, true)
  ORDER BY va.user_id, va.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_pickup_shops(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_pickup_shops(uuid[]) TO anon, authenticated, service_role;
