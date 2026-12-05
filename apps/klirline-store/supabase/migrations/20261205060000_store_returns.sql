/*
  Retours et remboursements (KLI-11, 2026-12-05) — KlirMarket, projet KlirlineCore whybbqeeqpkbkatnkjjc.

  Additif et idempotent. Rollback : supabase/rollbacks/20261205060000_store_returns.rollback.sql
  Tests (BEGIN … ROLLBACK) : supabase/tests/20261205060000_store_returns.test.sql
  Doc : docs/retours/RETOURS.md

  AUCUN remboursement réel ne part d'ici : la base ne fait qu'ENREGISTRER.
  - Remboursement manuel (espèces, virement, portefeuille) : admin uniquement, note obligatoire.
  - Remboursement Stripe / HPay : seulement le rôle service (Edge Function return-refund,
    derrière le secret RETURNS_PROVIDER_REFUNDS_ENABLED, faux par défaut) APRÈS succès chez le prestataire.
  - Jamais avant le statut received.
  - Le trigger order_fulfillments_paid_out_guard n'est pas modifié ; le statut des fiches
    vendeur n'est jamais changé ici (seuls montants / colonnes de remboursement).

  Choix de Philippe (2026-12-05) : délai 7 jours après livraison ; frais de taxi / livreur du retour toujours
  à la charge du client, jamais remboursés ; adresse par défaut = point de retrait du vendeur (pas de repli sur
  le bureau : sans point de retrait, l'approbation est refusée) ; adresse du bureau Klirline laissée vide.

  Statuts : requested → approved | rejected → in_transit → received → refunded | refund_partial
            (cancelled : l'acheteur retire sa demande avant réception).
*/

-- ---------------------------------------------------------------- 0. réglages (une seule ligne)
CREATE TABLE IF NOT EXISTS public.return_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  window_days integer NOT NULL DEFAULT 7 CHECK (window_days BETWEEN 1 AND 90),
  default_destination text NOT NULL DEFAULT 'seller' CHECK (default_destination IN ('seller', 'klirline')),
  office_label text CHECK (office_label IS NULL OR length(office_label) <= 80),
  office_address text CHECK (office_address IS NULL OR length(office_address) BETWEEN 3 AND 300),
  office_city text CHECK (office_city IS NULL OR length(office_city) <= 120),
  office_phone text CHECK (office_phone IS NULL OR length(office_phone) <= 30),
  office_instructions text CHECK (office_instructions IS NULL OR length(office_instructions) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
INSERT INTO public.return_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.return_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.return_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.return_settings TO authenticated;
GRANT ALL ON public.return_settings TO service_role;
DROP POLICY IF EXISTS return_settings_select ON public.return_settings;
CREATE POLICY return_settings_select ON public.return_settings FOR SELECT TO authenticated USING (true);

-- ---------------------------------------------------------------- 1. demandes de retour
CREATE TABLE IF NOT EXISTS public.return_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rma text NOT NULL UNIQUE CHECK (rma ~ '^RET-[A-HJ-NP-Z2-9]{6}$'),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  fulfillment_id uuid REFERENCES public.order_fulfillments(id) ON DELETE SET NULL,
  seller_id uuid NOT NULL REFERENCES auth.users(id),
  buyer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN (
    'requested', 'approved', 'rejected', 'in_transit', 'received', 'refunded', 'refund_partial', 'cancelled')),
  reason text NOT NULL CHECK (reason IN ('defective', 'not_as_described', 'not_satisfied', 'other')),
  description text NOT NULL CHECK (length(description) BETWEEN 10 AND 2000),
  photo_paths text[] NOT NULL CHECK (cardinality(photo_paths) BETWEEN 1 AND 5),
  return_method text NOT NULL CHECK (return_method IN ('office_drop', 'taxi', 'courier')),
  items_amount numeric(12, 2) NOT NULL CHECK (items_amount >= 0),
  -- approbation
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 500),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  destination text CHECK (destination IS NULL OR destination IN ('seller', 'klirline')),
  return_address_label text,
  return_address text,
  return_address_phone text,
  return_instructions text,
  -- ticket / envoi
  ticket_count integer NOT NULL DEFAULT 0,
  ticket_last_at timestamptz,
  shipped_at timestamptz,
  shipping_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  courier_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  courier_assigned_at timestamptz,
  pickup_signature_path text,
  pickup_signed_name text,
  picked_up_at timestamptz,
  -- réception
  received_at timestamptz,
  received_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  received_condition text CHECK (received_condition IS NULL OR received_condition IN (
    'as_new', 'opened_ok', 'damaged', 'incomplete', 'wrong_item')),
  received_note text CHECK (received_note IS NULL OR length(received_note) <= 500),
  -- proposition du vendeur
  refund_requested_amount numeric(12, 2),
  refund_requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  refund_requested_at timestamptz,
  refund_request_note text CHECK (refund_request_note IS NULL OR length(refund_request_note) <= 500),
  -- remboursement enregistré
  refund_amount numeric(12, 2) CHECK (refund_amount IS NULL OR refund_amount > 0),
  refund_method text CHECK (refund_method IS NULL OR refund_method IN (
    'stripe', 'hpay', 'manual_cash', 'manual_transfer', 'manual_wallet')),
  refund_reference text CHECK (refund_reference IS NULL OR length(refund_reference) <= 200),
  refund_note text CHECK (refund_note IS NULL OR length(refund_note) <= 500),
  refunded_at timestamptz,
  refunded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  refund_commission_amount numeric(12, 2),
  refund_net_amount numeric(12, 2),
  seller_already_paid boolean NOT NULL DEFAULT false,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT return_requests_refund_after_received CHECK (
    status NOT IN ('refunded', 'refund_partial') OR (received_at IS NOT NULL AND refund_amount IS NOT NULL AND refunded_at IS NOT NULL)),
  CONSTRAINT return_requests_refund_within_items CHECK (refund_amount IS NULL OR refund_amount <= items_amount)
);
CREATE INDEX IF NOT EXISTS return_requests_buyer_idx ON public.return_requests(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS return_requests_seller_idx ON public.return_requests(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS return_requests_order_idx ON public.return_requests(order_id);
CREATE INDEX IF NOT EXISTS return_requests_status_idx ON public.return_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS return_requests_courier_idx ON public.return_requests(courier_id) WHERE courier_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.return_request_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_id uuid NOT NULL REFERENCES public.return_requests(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  product_id uuid,
  product_name text,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 999),
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  UNIQUE (return_id, order_item_id)
);
CREATE INDEX IF NOT EXISTS return_request_items_order_item_idx ON public.return_request_items(order_item_id);

CREATE TABLE IF NOT EXISTS public.return_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_id uuid NOT NULL REFERENCES public.return_requests(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN (
    'requested', 'approved', 'rejected', 'cancelled', 'ticket_generated', 'courier_assigned', 'courier_unassigned',
    'sent', 'picked_up', 'received', 'refund_requested', 'refunded', 'refund_partial',
    'seller_already_paid', 'commission_already_settled', 'email_sent', 'email_skipped', 'email_failed')),
  from_status text,
  to_status text,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('buyer', 'seller', 'admin', 'courier', 'system')),
  note text CHECK (note IS NULL OR length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS return_events_return_idx ON public.return_events(return_id, created_at);

-- RLS : acheteur = ses retours, vendeur = ceux de sa boutique, admin = tout. Aucune écriture directe.
ALTER TABLE public.return_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.return_requests, public.return_request_items, public.return_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.return_requests, public.return_request_items, public.return_events TO authenticated;
GRANT ALL ON public.return_requests, public.return_request_items, public.return_events TO service_role;

DROP POLICY IF EXISTS return_requests_select ON public.return_requests;
CREATE POLICY return_requests_select ON public.return_requests FOR SELECT TO authenticated
  USING (buyer_id = (SELECT auth.uid()) OR seller_id = (SELECT auth.uid()) OR public.is_admin());
DROP POLICY IF EXISTS return_request_items_select ON public.return_request_items;
CREATE POLICY return_request_items_select ON public.return_request_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.return_requests r WHERE r.id = return_request_items.return_id));
DROP POLICY IF EXISTS return_events_select ON public.return_events;
CREATE POLICY return_events_select ON public.return_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.return_requests r WHERE r.id = return_events.return_id));

-- ---------------------------------------------------------------- 2. colonnes de remboursement sur les fiches vendeur
ALTER TABLE public.order_fulfillments
  ADD COLUMN IF NOT EXISTS refunded_gross_amount numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS refunded_commission_amount numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payout_clawback_amount numeric(12, 2) NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------- 3. helpers internes (non appelables par les clients)
CREATE OR REPLACE FUNCTION public._return_new_rma()
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path = '' AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v text;
  i int;
BEGIN
  LOOP
    v := 'RET-';
    FOR i IN 1..6 LOOP
      v := v || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.return_requests WHERE rma = v);
  END LOOP;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public._return_log(
  p_return_id uuid, p_action text, p_from text, p_to text, p_actor uuid, p_role text, p_note text)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.return_events(return_id, action, from_status, to_status, actor_id, actor_role, note)
  VALUES (p_return_id, p_action, p_from, p_to, p_actor, p_role, left(p_note, 1000));
$$;

/* Rôle de l'appelant sur un retour : admin > seller > buyer > courier, sinon NULL. */
CREATE OR REPLACE FUNCTION public._return_role(r public.return_requests)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL
    WHEN public.is_admin() THEN 'admin'
    WHEN r.seller_id = auth.uid() THEN 'seller'
    WHEN r.buyer_id = auth.uid() THEN 'buyer'
    WHEN r.courier_id = auth.uid() THEN 'courier'
    ELSE NULL END;
$$;

REVOKE ALL ON FUNCTION public._return_new_rma() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._return_log(uuid, text, text, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._return_role(public.return_requests) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- 4. acheteur : demande
CREATE OR REPLACE FUNCTION public.buyer_create_return(
  p_order_id uuid,
  p_items jsonb,
  p_reason text,
  p_description text,
  p_photo_paths text[],
  p_return_method text
)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  o public.orders;
  f public.order_fulfillments;
  s public.return_settings;
  r public.return_requests;
  v_seller uuid;
  v_sellers int;
  v_desc text := btrim(COALESCE(p_description, ''));
  v_paths text[];
  v_path text;
  v_item jsonb;
  v_oi record;
  v_qty int;
  v_used int;
  v_total numeric(12, 2) := 0;
  v_count int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND OR o.user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;
  IF o.status <> 'completed' THEN
    RAISE EXCEPTION 'Order is not paid (status %)', o.status USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('defective', 'not_as_described', 'not_satisfied', 'other') THEN
    RAISE EXCEPTION 'Invalid reason' USING ERRCODE = '22023';
  END IF;
  IF p_return_method IS NULL OR p_return_method NOT IN ('office_drop', 'taxi', 'courier') THEN
    RAISE EXCEPTION 'Invalid return method' USING ERRCODE = '22023';
  END IF;
  IF length(v_desc) < 10 OR length(v_desc) > 2000 THEN
    RAISE EXCEPTION 'Description must be 10 to 2000 characters' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(DISTINCT btrim(x)) INTO v_paths FROM unnest(COALESCE(p_photo_paths, '{}'::text[])) x WHERE btrim(x) <> '';
  IF v_paths IS NULL OR cardinality(v_paths) < 1 OR cardinality(v_paths) > 5 THEN
    RAISE EXCEPTION 'Between 1 and 5 photos are required' USING ERRCODE = '22023';
  END IF;
  FOREACH v_path IN ARRAY v_paths LOOP
    IF split_part(v_path, '/', 1) <> v_uid::text OR v_path LIKE '%..%' OR NOT EXISTS (
      SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'return-photos' AND so.name = v_path
    ) THEN
      RAISE EXCEPTION 'Invalid photo %', v_path USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Select at least one item' USING ERRCODE = '22023';
  END IF;

  -- un seul vendeur par demande (le front crée une demande par vendeur)
  SELECT count(DISTINCT p.seller_id), min(p.seller_id::text)::uuid INTO v_sellers, v_seller
  FROM jsonb_array_elements(p_items) e
  JOIN public.order_items oi ON oi.id = (e->>'order_item_id')::uuid AND oi.order_id = o.id
  JOIN public.products p ON p.id = oi.product_id;
  IF v_sellers <> 1 OR v_seller IS NULL THEN
    RAISE EXCEPTION 'Items must belong to this order and to a single seller' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO f FROM public.order_fulfillments WHERE order_id = o.id AND seller_id = v_seller
  ORDER BY created_at LIMIT 1;
  IF NOT FOUND OR f.status IN ('cancelled', 'awaiting_cash') THEN
    RAISE EXCEPTION 'This order cannot be returned (seller fulfillment %)', COALESCE(f.status, 'missing') USING ERRCODE = '22023';
  END IF;
  SELECT * INTO s FROM public.return_settings WHERE id;
  IF f.delivered_at IS NOT NULL AND now() > f.delivered_at + make_interval(days => COALESCE(s.window_days, 7)) THEN
    RAISE EXCEPTION 'Return window expired (% days after delivery)', COALESCE(s.window_days, 7) USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO v_count FROM public.return_requests WHERE order_id = o.id;
  IF v_count >= 10 THEN RAISE EXCEPTION 'Too many return requests for this order' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.return_requests(rma, order_id, fulfillment_id, seller_id, buyer_id, reason, description,
    photo_paths, return_method, items_amount)
  VALUES (public._return_new_rma(), o.id, f.id, v_seller, v_uid, p_reason, v_desc, v_paths, p_return_method, 0)
  RETURNING * INTO r;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      v_qty := (v_item->>'quantity')::int;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Invalid quantity' USING ERRCODE = '22023';
    END;
    SELECT oi.id, oi.quantity, oi.price, oi.product_id, p.name, p.seller_id INTO v_oi
    FROM public.order_items oi JOIN public.products p ON p.id = oi.product_id
    WHERE oi.id = (v_item->>'order_item_id')::uuid AND oi.order_id = o.id
    FOR UPDATE OF oi;
    IF NOT FOUND OR v_oi.seller_id <> v_seller THEN RAISE EXCEPTION 'Invalid item' USING ERRCODE = '22023'; END IF;
    SELECT COALESCE(sum(ri.quantity), 0) INTO v_used
    FROM public.return_request_items ri JOIN public.return_requests rr ON rr.id = ri.return_id
    WHERE ri.order_item_id = v_oi.id AND rr.status NOT IN ('rejected', 'cancelled') AND rr.id <> r.id;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > v_oi.quantity - v_used THEN
      RAISE EXCEPTION 'Quantity not returnable for item % (max %)', v_oi.id, GREATEST(v_oi.quantity - v_used, 0) USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.return_request_items(return_id, order_item_id, product_id, product_name, quantity, unit_price)
    VALUES (r.id, v_oi.id, v_oi.product_id, left(v_oi.name, 200), v_qty, v_oi.price);
    v_total := v_total + v_qty * v_oi.price;
  END LOOP;

  UPDATE public.return_requests SET items_amount = v_total WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, 'requested', NULL, 'requested', v_uid, 'buyer', NULL);
  RETURN r;
END $$;

-- ---------------------------------------------------------------- 5. acheteur : retirer sa demande
CREATE OR REPLACE FUNCTION public.buyer_cancel_return(p_return_id uuid)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.return_requests; v_from text;
BEGIN
  SELECT * INTO r FROM public.return_requests WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND OR r.buyer_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  IF r.status NOT IN ('requested', 'approved') THEN
    RAISE EXCEPTION 'Cannot cancel a return in status %', r.status USING ERRCODE = '22023';
  END IF;
  v_from := r.status;
  UPDATE public.return_requests SET status = 'cancelled', cancelled_at = now(), updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, 'cancelled', v_from, 'cancelled', auth.uid(), 'buyer', NULL);
  RETURN r;
END $$;

-- ---------------------------------------------------------------- 6. vendeur / admin : approuver ou refuser
CREATE OR REPLACE FUNCTION public.return_decide(
  p_return_id uuid, p_approve boolean, p_note text DEFAULT NULL, p_destination text DEFAULT NULL)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.return_requests;
  s public.return_settings;
  pp public.seller_pickup_points;
  v_role text;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_dest text;
  v_label text; v_addr text; v_phone text; v_instr text;
BEGIN
  SELECT * INTO r FROM public.return_requests WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  v_role := public._return_role(r);
  IF v_role IS NULL OR v_role NOT IN ('admin', 'seller') THEN
    RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002';
  END IF;
  IF r.status <> 'requested' THEN
    RAISE EXCEPTION 'Return already decided (status %)', r.status USING ERRCODE = '22023';
  END IF;

  IF NOT COALESCE(p_approve, false) THEN
    IF v_note IS NULL OR length(v_note) < 5 THEN
      RAISE EXCEPTION 'A reason (>= 5 chars) is required to reject' USING ERRCODE = '22023';
    END IF;
    UPDATE public.return_requests SET status = 'rejected', decision_note = left(v_note, 500),
      decided_by = auth.uid(), decided_at = now(), updated_at = now()
    WHERE id = r.id RETURNING * INTO r;
    PERFORM public._return_log(r.id, 'rejected', 'requested', 'rejected', auth.uid(), v_role, v_note);
    RETURN r;
  END IF;

  SELECT * INTO s FROM public.return_settings WHERE id;
  v_dest := COALESCE(NULLIF(p_destination, ''), s.default_destination, 'seller');
  IF v_dest NOT IN ('seller', 'klirline') THEN RAISE EXCEPTION 'Invalid destination' USING ERRCODE = '22023'; END IF;
  IF v_dest = 'seller' THEN
    -- Pas de repli silencieux : sans point de retrait, le vendeur doit d'abord le renseigner.
    SELECT * INTO pp FROM public.seller_pickup_points WHERE seller_id = r.seller_id;
    IF NOT FOUND OR pp.address IS NULL THEN
      RAISE EXCEPTION 'Seller pickup point missing: the seller must set a pickup point before approving a return' USING ERRCODE = '22023';
    END IF;
    v_label := COALESCE((SELECT va.business_name FROM public.vendor_applications va
                         WHERE va.user_id = r.seller_id AND va.status = 'approved'
                         ORDER BY va.created_at DESC LIMIT 1), 'Boutique du vendeur');
    v_addr := concat_ws(', ', pp.address, pp.city, pp.department);
    v_instr := pp.instructions;
  ELSE
    IF s.office_address IS NULL THEN
      RAISE EXCEPTION 'Klirline office address not configured' USING ERRCODE = '22023';
    END IF;
    v_label := COALESCE(s.office_label, 'Bureau Klirline');
    v_addr := concat_ws(', ', s.office_address, s.office_city);
    v_phone := s.office_phone;
    v_instr := s.office_instructions;
  END IF;

  UPDATE public.return_requests SET status = 'approved', decision_note = left(v_note, 500),
    decided_by = auth.uid(), decided_at = now(), destination = v_dest,
    return_address_label = v_label, return_address = v_addr, return_address_phone = v_phone,
    return_instructions = v_instr, updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, 'approved', 'requested', 'approved', auth.uid(), v_role, v_note);
  RETURN r;
END $$;

-- ---------------------------------------------------------------- 7. ticket de retour (régénérable)
CREATE OR REPLACE FUNCTION public.return_ticket(p_return_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.return_requests; v_role text; o public.orders;
BEGIN
  SELECT * INTO r FROM public.return_requests WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  v_role := public._return_role(r);
  IF v_role IS NULL OR v_role = 'courier' THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  IF r.status NOT IN ('approved', 'in_transit', 'received') THEN
    RAISE EXCEPTION 'Ticket available once the return is approved (status %)', r.status USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = r.order_id;
  UPDATE public.return_requests SET ticket_count = ticket_count + 1, ticket_last_at = now(), updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, 'ticket_generated', r.status, r.status, auth.uid(), v_role, 'Ticket n° ' || r.ticket_count);
  RETURN jsonb_build_object(
    'return_id', r.id, 'rma', r.rma, 'order_id', r.order_id, 'status', r.status,
    'return_method', r.return_method, 'reason', r.reason,
    'buyer_name', o.shipping_full_name, 'buyer_phone', o.shipping_phone,
    'destination', r.destination, 'address_label', r.return_address_label, 'address', r.return_address,
    'address_phone', r.return_address_phone, 'instructions', r.return_instructions,
    'ticket_count', r.ticket_count, 'generated_at', now(),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', ri.product_name, 'quantity', ri.quantity) ORDER BY ri.id)
                       FROM public.return_request_items ri WHERE ri.return_id = r.id), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------- 8. acheteur : colis envoyé (dépôt / taxi)
CREATE OR REPLACE FUNCTION public.buyer_mark_return_sent(p_return_id uuid, p_details jsonb DEFAULT '{}'::jsonb)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.return_requests; v_details jsonb;
BEGIN
  SELECT * INTO r FROM public.return_requests WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND OR r.buyer_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'approved' THEN RAISE EXCEPTION 'Return must be approved first (status %)', r.status USING ERRCODE = '22023'; END IF;
  IF r.return_method = 'courier' THEN
    RAISE EXCEPTION 'Courier returns are marked sent by the courier at pickup' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(jsonb_object_agg(k, left(btrim(v), 120)), '{}'::jsonb) INTO v_details
  FROM jsonb_each_text(COALESCE(p_details, '{}'::jsonb)) AS e(k, v)
  WHERE k IN ('taxi_driver', 'taxi_phone', 'taxi_plate', 'note') AND btrim(COALESCE(v, '')) <> '';
  UPDATE public.return_requests SET status = 'in_transit', shipped_at = now(), shipping_details = v_details, updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, 'sent', 'approved', 'in_transit', auth.uid(), 'buyer', v_details::text);
  RETURN r;
END $$;

-- ---------------------------------------------------------------- 9. livreur (réutilise KLI-9 seller_couriers)
CREATE OR REPLACE FUNCTION public.return_assign_courier(p_return_id uuid, p_courier_id uuid)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.return_requests; v_role text;
BEGIN
  SELECT * INTO r FROM public.return_requests WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  v_role := public._return_role(r);
  IF v_role IS NULL OR v_role NOT IN ('admin', 'seller') THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  IF r.return_method <> 'courier' THEN RAISE EXCEPTION 'This return is not a courier return' USING ERRCODE = '22023'; END IF;
  IF r.status <> 'approved' THEN RAISE EXCEPTION 'Cannot assign a courier from status %', r.status USING ERRCODE = '22023'; END IF;
  IF p_courier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.seller_couriers c WHERE c.seller_id = r.seller_id AND c.courier_id = p_courier_id AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Courier is not an active courier of this seller' USING ERRCODE = '22023';
  END IF;
  UPDATE public.return_requests SET courier_id = p_courier_id,
    courier_assigned_at = CASE WHEN p_courier_id IS NULL THEN NULL ELSE now() END, updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, CASE WHEN p_courier_id IS NULL THEN 'courier_unassigned' ELSE 'courier_assigned' END,
    r.status, r.status, auth.uid(), v_role, NULL);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.get_courier_returns()
RETURNS TABLE (
  return_id uuid, rma text, status text, seller_name text,
  buyer_name text, buyer_phone text, pickup_street text, pickup_city text, pickup_department text,
  destination_label text, destination_address text, destination_phone text, instructions text,
  items jsonb, courier_assigned_at timestamptz, picked_up_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.id, r.rma, r.status,
    COALESCE((SELECT va.business_name FROM public.vendor_applications va WHERE va.user_id = r.seller_id AND va.status = 'approved'
              ORDER BY va.created_at DESC LIMIT 1), 'Vendeur'),
    o.shipping_full_name, o.shipping_phone, o.shipping_street, o.shipping_city, o.shipping_department,
    r.return_address_label, r.return_address, r.return_address_phone, r.return_instructions,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('name', ri.product_name, 'quantity', ri.quantity) ORDER BY ri.id)
              FROM public.return_request_items ri WHERE ri.return_id = r.id), '[]'::jsonb),
    r.courier_assigned_at, r.picked_up_at
  FROM public.return_requests r
  JOIN public.orders o ON o.id = r.order_id
  WHERE auth.uid() IS NOT NULL
    AND r.courier_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.seller_couriers c WHERE c.seller_id = r.seller_id AND c.courier_id = auth.uid() AND c.status = 'active')
    AND (r.status = 'approved' OR (r.status IN ('in_transit', 'received') AND r.picked_up_at > now() - interval '30 days'))
  ORDER BY r.status = 'approved' DESC, r.courier_assigned_at DESC NULLS LAST;
$$;

CREATE OR REPLACE FUNCTION public.courier_confirm_return_pickup(p_return_id uuid, p_signature_path text, p_signed_name text)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.return_requests;
  v_uid uuid := auth.uid();
  v_sig text := NULLIF(btrim(COALESCE(p_signature_path, '')), '');
  v_name text := NULLIF(btrim(COALESCE(p_signed_name, '')), '');
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.return_requests WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND OR r.courier_id IS DISTINCT FROM v_uid OR NOT EXISTS (
    SELECT 1 FROM public.seller_couriers c WHERE c.seller_id = r.seller_id AND c.courier_id = v_uid AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002';
  END IF;
  IF r.status <> 'approved' THEN RAISE EXCEPTION 'Return is not waiting for pickup (status %)', r.status USING ERRCODE = '22023'; END IF;
  IF v_name IS NULL OR length(v_name) < 2 THEN RAISE EXCEPTION 'Signer name required' USING ERRCODE = '22023'; END IF;
  IF v_sig IS NULL OR split_part(v_sig, '/', 1) <> v_uid::text OR NOT EXISTS (
    SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'delivery-proofs' AND so.name = v_sig
  ) THEN
    RAISE EXCEPTION 'Signature file missing' USING ERRCODE = '22023';
  END IF;
  UPDATE public.return_requests SET status = 'in_transit', shipped_at = now(), picked_up_at = now(),
    pickup_signature_path = v_sig, pickup_signed_name = left(v_name, 120), updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, 'picked_up', 'approved', 'in_transit', v_uid, 'courier', 'Signé par ' || left(v_name, 120));
  RETURN r;
END $$;

-- ---------------------------------------------------------------- 10. réception (scan ou saisie du RMA)
CREATE OR REPLACE FUNCTION public.return_confirm_received(p_rma text, p_condition text, p_note text DEFAULT NULL)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.return_requests;
  v_role text; v_from text;
  v_rma text := upper(regexp_replace(COALESCE(p_rma, ''), '[^A-Za-z0-9]', '', 'g'));
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF v_rma LIKE 'RET%' THEN v_rma := 'RET-' || substr(v_rma, 4); END IF;
  SELECT * INTO r FROM public.return_requests WHERE rma = v_rma FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  v_role := public._return_role(r);
  IF v_role IS NULL OR v_role NOT IN ('admin', 'seller') THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  IF r.status NOT IN ('approved', 'in_transit') THEN
    RAISE EXCEPTION 'Cannot receive a return in status %', r.status USING ERRCODE = '22023';
  END IF;
  IF p_condition IS NULL OR p_condition NOT IN ('as_new', 'opened_ok', 'damaged', 'incomplete', 'wrong_item') THEN
    RAISE EXCEPTION 'Invalid condition' USING ERRCODE = '22023';
  END IF;
  IF p_condition IN ('damaged', 'incomplete', 'wrong_item') AND (v_note IS NULL OR length(v_note) < 5) THEN
    RAISE EXCEPTION 'A note (>= 5 chars) is required for this condition' USING ERRCODE = '22023';
  END IF;
  v_from := r.status;
  UPDATE public.return_requests SET status = 'received', received_at = now(), received_by = auth.uid(),
    received_condition = p_condition, received_note = left(v_note, 500), updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, 'received', v_from, 'received', auth.uid(), v_role, concat_ws(' · ', p_condition, v_note));
  RETURN r;
END $$;

-- ---------------------------------------------------------------- 11. vendeur : proposer un montant (l'admin confirme)
CREATE OR REPLACE FUNCTION public.seller_request_return_refund(p_return_id uuid, p_amount numeric, p_note text DEFAULT NULL)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.return_requests; v_role text;
BEGIN
  SELECT * INTO r FROM public.return_requests WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  v_role := public._return_role(r);
  IF v_role IS NULL OR v_role NOT IN ('admin', 'seller') THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'received' THEN
    RAISE EXCEPTION 'Refund only after the product is received (status %)', r.status USING ERRCODE = '22023';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > r.items_amount THEN
    RAISE EXCEPTION 'Invalid refund amount (max %)', r.items_amount USING ERRCODE = '22023';
  END IF;
  UPDATE public.return_requests SET refund_requested_amount = round(p_amount, 2), refund_requested_by = auth.uid(),
    refund_requested_at = now(), refund_request_note = left(NULLIF(btrim(COALESCE(p_note, '')), ''), 500), updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, 'refund_requested', r.status, r.status, auth.uid(), v_role,
    round(p_amount, 2)::text || ' HTG' || COALESCE(' · ' || NULLIF(btrim(COALESCE(p_note, '')), ''), ''));
  RETURN r;
END $$;

-- ---------------------------------------------------------------- 12. enregistrer un remboursement (admin / service)
/*
  - JWT admin : méthodes manual_* seulement, note >= 5 car. obligatoire.
  - Rôle service (Edge Function return-refund, après succès Stripe/HPay) : stripe | hpay, référence
    obligatoire, p_actor_id = admin qui a déclenché.
  - Statut received obligatoire. Montant <= items_amount et <= reste remboursable de la commande.
  - Fiche vendeur : jamais de changement de statut. Si paid_out : rien n'est retiré du versement
    (déjà parti), payout_clawback_amount est augmenté et l'admin est alerté (journal seller_already_paid).
    Sinon net_amount et commission_amount sont réduits (commission au prorata du taux de la fiche).
*/
CREATE OR REPLACE FUNCTION public.admin_record_return_refund(
  p_return_id uuid, p_amount numeric, p_method text, p_reference text DEFAULT NULL, p_note text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL)
RETURNS public.return_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.return_requests;
  f public.order_fulfillments;
  o public.orders;
  v_service boolean := COALESCE(auth.jwt() ->> 'role', '') = 'service_role';
  v_actor uuid;
  v_amount numeric(12, 2) := round(COALESCE(p_amount, 0), 2);
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_ref text := NULLIF(btrim(COALESCE(p_reference, '')), '');
  v_already numeric(12, 2);
  v_rate numeric;
  v_comm numeric(12, 2);
  v_net numeric(12, 2);
  v_status text;
  v_paid boolean := false;
BEGIN
  IF v_service THEN
    v_actor := p_actor_id;
    IF v_actor IS NULL OR NOT COALESCE((SELECT p.is_admin FROM public.profiles p WHERE p.id = v_actor), false) THEN
      RAISE EXCEPTION 'Actor must be an admin' USING ERRCODE = '42501';
    END IF;
    IF p_method NOT IN ('stripe', 'hpay') OR v_ref IS NULL THEN
      RAISE EXCEPTION 'Service refunds must be stripe/hpay with a provider reference' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_actor := auth.uid();
    IF v_actor IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501'; END IF;
    IF p_method IS NULL OR p_method NOT IN ('manual_cash', 'manual_transfer', 'manual_wallet') THEN
      RAISE EXCEPTION 'Only manual refunds can be recorded here (stripe/hpay go through return-refund)' USING ERRCODE = '22023';
    END IF;
    IF v_note IS NULL OR length(v_note) < 5 THEN
      RAISE EXCEPTION 'A note (>= 5 chars) is required for a manual refund' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT * INTO r FROM public.return_requests WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return not found' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'received' THEN
    RAISE EXCEPTION 'Refund only after the product is received (status %)', r.status USING ERRCODE = '22023';
  END IF;
  IF v_amount <= 0 OR v_amount > r.items_amount THEN
    RAISE EXCEPTION 'Invalid refund amount (max %)', r.items_amount USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = r.order_id FOR UPDATE;
  SELECT COALESCE(sum(refund_amount), 0) INTO v_already FROM public.return_requests
  WHERE order_id = r.order_id AND status IN ('refunded', 'refund_partial');
  IF v_already + v_amount > o.total THEN
    RAISE EXCEPTION 'Refund exceeds the order total (already refunded %)', v_already USING ERRCODE = '22023';
  END IF;
  IF p_method = 'stripe' AND (o.payment_method <> 'stripe' OR o.stripe_payment_intent_id IS NULL) THEN
    RAISE EXCEPTION 'Order was not paid with Stripe' USING ERRCODE = '22023';
  END IF;
  IF p_method = 'hpay' AND o.payment_method <> 'hpay' THEN
    RAISE EXCEPTION 'Order was not paid with HPay' USING ERRCODE = '22023';
  END IF;

  IF r.fulfillment_id IS NOT NULL THEN
    SELECT * INTO f FROM public.order_fulfillments WHERE id = r.fulfillment_id FOR UPDATE;
  END IF;
  v_rate := COALESCE(f.commission_rate, 0.08);
  v_comm := round(v_amount * v_rate, 2);
  v_net := v_amount - v_comm;
  v_status := CASE WHEN v_amount = r.items_amount THEN 'refunded' ELSE 'refund_partial' END;

  IF f.id IS NOT NULL THEN
    v_paid := f.status = 'paid_out';
    IF v_paid THEN
      UPDATE public.order_fulfillments SET
        refunded_gross_amount = refunded_gross_amount + v_amount,
        refunded_commission_amount = refunded_commission_amount + v_comm,
        payout_clawback_amount = payout_clawback_amount + v_net,
        updated_at = now()
      WHERE id = f.id;
    ELSE
      UPDATE public.order_fulfillments SET
        refunded_gross_amount = refunded_gross_amount + v_amount,
        refunded_commission_amount = refunded_commission_amount + v_comm,
        net_amount = GREATEST(net_amount - v_net, 0),
        commission_amount = GREATEST(commission_amount - v_comm, 0),
        updated_at = now()
      WHERE id = f.id;
    END IF;
  END IF;

  UPDATE public.return_requests SET status = v_status, refund_amount = v_amount, refund_method = p_method,
    refund_reference = left(v_ref, 200), refund_note = left(v_note, 500), refunded_at = now(), refunded_by = v_actor,
    refund_commission_amount = v_comm, refund_net_amount = v_net, seller_already_paid = v_paid, updated_at = now()
  WHERE id = r.id RETURNING * INTO r;
  PERFORM public._return_log(r.id, v_status, 'received', v_status, v_actor, CASE WHEN v_service THEN 'system' ELSE 'admin' END,
    v_amount::text || ' HTG · ' || p_method || COALESCE(' · ' || v_ref, '') || COALESCE(' · ' || v_note, ''));
  IF v_paid THEN
    PERFORM public._return_log(r.id, 'seller_already_paid', v_status, v_status, v_actor, 'system',
      'Vendeur déjà versé : ' || v_net::text || ' HTG à récupérer auprès du vendeur.');
  END IF;
  IF f.id IS NOT NULL AND f.commission_settled_at IS NOT NULL THEN
    PERFORM public._return_log(r.id, 'commission_already_settled', v_status, v_status, v_actor, 'system',
      'Commission déjà réglée par le vendeur : ' || v_comm::text || ' HTG à lui rendre ou déduire.');
  END IF;
  RETURN r;
END $$;

-- ---------------------------------------------------------------- 13. réglages admin
CREATE OR REPLACE FUNCTION public.admin_set_return_settings(
  p_window_days integer, p_default_destination text, p_office_label text DEFAULT NULL, p_office_address text DEFAULT NULL,
  p_office_city text DEFAULT NULL, p_office_phone text DEFAULT NULL, p_office_instructions text DEFAULT NULL)
RETURNS public.return_settings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.return_settings;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.return_settings(id) VALUES (true) ON CONFLICT (id) DO NOTHING;
  UPDATE public.return_settings SET
    window_days = COALESCE(p_window_days, window_days),
    default_destination = COALESCE(NULLIF(p_default_destination, ''), default_destination),
    office_label = NULLIF(btrim(COALESCE(p_office_label, '')), ''),
    office_address = NULLIF(btrim(COALESCE(p_office_address, '')), ''),
    office_city = NULLIF(btrim(COALESCE(p_office_city, '')), ''),
    office_phone = NULLIF(btrim(COALESCE(p_office_phone, '')), ''),
    office_instructions = NULLIF(btrim(COALESCE(p_office_instructions, '')), ''),
    updated_at = now(), updated_by = auth.uid()
  WHERE id RETURNING * INTO s;
  RETURN s;
END $$;

-- droits d'exécution
DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.buyer_create_return(uuid, jsonb, text, text, text[], text)',
    'public.buyer_cancel_return(uuid)',
    'public.return_decide(uuid, boolean, text, text)',
    'public.return_ticket(uuid)',
    'public.buyer_mark_return_sent(uuid, jsonb)',
    'public.return_assign_courier(uuid, uuid)',
    'public.get_courier_returns()',
    'public.courier_confirm_return_pickup(uuid, text, text)',
    'public.return_confirm_received(text, text, text)',
    'public.seller_request_return_refund(uuid, numeric, text)',
    'public.admin_record_return_refund(uuid, numeric, text, text, text, uuid)',
    'public.admin_set_return_settings(integer, text, text, text, text, text, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', fn);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- 14. storage : photos de retour (bucket privé)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('return-photos', 'return-photos', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS return_photos_insert_own ON storage.objects;
CREATE POLICY return_photos_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'return-photos' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS return_photos_select ON storage.objects;
CREATE POLICY return_photos_select ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'return-photos'
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      OR public.is_admin()
      OR EXISTS (SELECT 1 FROM public.return_requests r
                 WHERE r.seller_id = (SELECT auth.uid()) AND storage.objects.name = ANY (r.photo_paths))
    )
  );
-- signature de remise du colis retour au livreur (fichier dans delivery-proofs/<livreur>/…)
DROP POLICY IF EXISTS delivery_proofs_return_select ON storage.objects;
CREATE POLICY delivery_proofs_return_select ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'delivery-proofs'
    AND EXISTS (SELECT 1 FROM public.return_requests r
                WHERE (r.seller_id = (SELECT auth.uid()) OR r.buyer_id = (SELECT auth.uid()))
                  AND r.pickup_signature_path = storage.objects.name)
  );
