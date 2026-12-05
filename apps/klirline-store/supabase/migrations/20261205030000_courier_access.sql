/*
  Accès livreur (KLI-9, 2026-12-05) — KlirMarket, projet KlirlineCore whybbqeeqpkbkatnkjjc.

  Additif et idempotent. Ne touche ni HPay, ni Stripe, ni les versements.
  Rollback : supabase/rollbacks/20261205030000_courier_access.rollback.sql

  1. seller_couriers : un vendeur invite un livreur par e-mail (statut invited).
     Le livreur crée/ouvre son compte klirline.com avec CET e-mail (confirmé),
     ouvre /livreur : courier_accept_invites() active le lien (statut active).
     Le vendeur (ou l'admin) peut retirer un livreur (statut revoked) : ses
     livraisons non terminées lui sont retirées.
     RLS : lecture par le vendeur, le livreur concerné ou l'admin. Écritures
     uniquement par les fonctions ci-dessous.

  2. order_fulfillments.courier_id / courier_assigned_at / delivered_by /
     delivered_by_role. Assignation : seller_assign_courier (vendeur ou admin,
     livreur actif du vendeur seulement, fiche non terminée seulement).

  3. get_courier_deliveries() : le livreur ne voit QUE les fiches qui lui sont
     assignées par un vendeur dont il est livreur actif. Adresse, téléphone,
     articles du vendeur, montant à encaisser si Cash.

  4. courier_confirm_delivery() : signature + photo obligatoires (fichiers déjà envoyés
     dans le bucket privé delivery-proofs, dossier du livreur), nom du
     signataire. Cash : le livreur doit cocher « espèces
     reçues » ; la commande passe completed + journal cash_order_events
     (action cash_confirmed_courier, rôle courier). Commande Cash multi-vendeurs :
     refusée (confirmation par l'admin). La fiche passe à payout_ready (comme
     seller_confirm_delivery) — jamais paid_out. Le trigger
     order_fulfillments_paid_out_guard n'est pas modifié.

  5. Storage : le vendeur peut lire la photo / signature référencées par SES
     fiches (le livreur les envoie dans son propre dossier). L'admin les lit
     déjà (delivery_proofs_select), l'acheteur aussi (delivery_proofs_buyer_select).
*/

-- ---------------------------------------------------------------- 1. liens vendeur ↔ livreur
CREATE TABLE IF NOT EXISTS public.seller_couriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  courier_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  email text NOT NULL CHECK (
    email = lower(btrim(email))
    AND length(email) BETWEEN 6 AND 254
    AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  display_name text CHECK (display_name IS NULL OR length(display_name) <= 80),
  phone text CHECK (phone IS NULL OR length(phone) <= 30),
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'revoked')),
  invited_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_couriers_active_has_courier CHECK (status <> 'active' OR courier_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_couriers_seller_email_uniq ON public.seller_couriers(seller_id, email);
CREATE INDEX IF NOT EXISTS seller_couriers_courier_active_idx ON public.seller_couriers(courier_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS seller_couriers_email_invited_idx ON public.seller_couriers(email) WHERE status = 'invited';

ALTER TABLE public.seller_couriers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_couriers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_couriers TO authenticated;
GRANT ALL ON public.seller_couriers TO service_role;
DROP POLICY IF EXISTS seller_couriers_select ON public.seller_couriers;
CREATE POLICY seller_couriers_select ON public.seller_couriers
  FOR SELECT TO authenticated
  USING (
    seller_id = (SELECT auth.uid())
    OR courier_id = (SELECT auth.uid())
    OR (SELECT public.is_admin())
  );

-- ---------------------------------------------------------------- 2. colonnes fiche
ALTER TABLE public.order_fulfillments
  ADD COLUMN IF NOT EXISTS courier_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS courier_assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delivered_by_role text;
ALTER TABLE public.order_fulfillments DROP CONSTRAINT IF EXISTS order_fulfillments_delivered_by_role_check;
ALTER TABLE public.order_fulfillments
  ADD CONSTRAINT order_fulfillments_delivered_by_role_check
  CHECK (delivered_by_role IS NULL OR delivered_by_role IN ('seller', 'courier', 'admin'));
CREATE INDEX IF NOT EXISTS order_fulfillments_courier_idx ON public.order_fulfillments(courier_id) WHERE courier_id IS NOT NULL;

-- journal Cash : action + rôle livreur
ALTER TABLE public.cash_order_events DROP CONSTRAINT IF EXISTS cash_order_events_action_check;
ALTER TABLE public.cash_order_events
  ADD CONSTRAINT cash_order_events_action_check CHECK (action IN (
    'cash_confirmed_seller', 'cash_confirmed_admin', 'cash_confirmed_courier',
    'cancelled_seller', 'cancelled_admin',
    'commission_settled', 'cancel_email_sent', 'cancel_email_skipped', 'cancel_email_failed'));
ALTER TABLE public.cash_order_events DROP CONSTRAINT IF EXISTS cash_order_events_actor_role_check;
ALTER TABLE public.cash_order_events
  ADD CONSTRAINT cash_order_events_actor_role_check CHECK (actor_role IN ('admin', 'seller', 'courier', 'system'));

-- ---------------------------------------------------------------- 3. invitation (vendeur)
CREATE OR REPLACE FUNCTION public.seller_invite_courier(p_email text, p_display_name text DEFAULT NULL, p_phone text DEFAULT NULL)
RETURNS public.seller_couriers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_self text;
  r public.seller_couriers;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.vendor_applications va WHERE va.user_id = v_uid AND va.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Only approved sellers can invite couriers' USING ERRCODE = '42501';
  END IF;
  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' OR length(v_email) > 254 THEN
    RAISE EXCEPTION 'Invalid e-mail' USING ERRCODE = '22023';
  END IF;
  SELECT lower(u.email) INTO v_self FROM auth.users u WHERE u.id = v_uid;
  IF v_self = v_email THEN
    RAISE EXCEPTION 'You cannot invite yourself' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.seller_couriers c WHERE c.seller_id = v_uid AND c.status <> 'revoked') >= 50 THEN
    RAISE EXCEPTION 'Too many couriers (max 50)' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.seller_couriers (seller_id, email, display_name, phone)
  VALUES (v_uid, v_email, NULLIF(left(btrim(p_display_name), 80), ''), NULLIF(left(btrim(p_phone), 30), ''))
  ON CONFLICT (seller_id, email) DO UPDATE
    SET display_name = COALESCE(EXCLUDED.display_name, public.seller_couriers.display_name),
        phone = COALESCE(EXCLUDED.phone, public.seller_couriers.phone),
        status = CASE WHEN public.seller_couriers.status = 'revoked' THEN 'invited' ELSE public.seller_couriers.status END,
        courier_id = CASE WHEN public.seller_couriers.status = 'revoked' THEN NULL ELSE public.seller_couriers.courier_id END,
        invited_at = CASE WHEN public.seller_couriers.status = 'revoked' THEN now() ELSE public.seller_couriers.invited_at END,
        accepted_at = CASE WHEN public.seller_couriers.status = 'revoked' THEN NULL ELSE public.seller_couriers.accepted_at END,
        revoked_at = NULL,
        revoked_by = NULL,
        updated_at = now()
  RETURNING * INTO r;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.seller_invite_courier(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_invite_courier(text, text, text) TO authenticated;

-- ---------------------------------------------------------------- 3b. acceptation (livreur)
CREATE OR REPLACE FUNCTION public.courier_accept_invites()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  n integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  -- E-mail CONFIRMÉ seulement : impossible de réclamer une invitation avec un e-mail non vérifié.
  SELECT lower(u.email) INTO v_email
  FROM auth.users u
  WHERE u.id = v_uid AND u.email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN
    RETURN 0;
  END IF;
  UPDATE public.seller_couriers
  SET status = 'active', courier_id = v_uid, accepted_at = now(), updated_at = now()
  WHERE email = v_email AND status = 'invited' AND seller_id <> v_uid;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.courier_accept_invites() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.courier_accept_invites() TO authenticated;

-- ---------------------------------------------------------------- 3c. retrait (vendeur ou admin)
CREATE OR REPLACE FUNCTION public.seller_revoke_courier(p_link_id uuid)
RETURNS public.seller_couriers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  r public.seller_couriers;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.seller_couriers WHERE id = p_link_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Courier link not found' USING ERRCODE = 'P0002';
  END IF;
  IF r.seller_id <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF r.status = 'revoked' THEN
    RETURN r;
  END IF;

  IF r.courier_id IS NOT NULL THEN
    UPDATE public.order_fulfillments
    SET courier_id = NULL, courier_assigned_at = NULL, updated_at = now()
    WHERE seller_id = r.seller_id
      AND courier_id = r.courier_id
      AND status IN ('awaiting_cash', 'paid', 'preparing', 'shipped');
  END IF;

  UPDATE public.seller_couriers
  SET status = 'revoked', revoked_at = now(), revoked_by = v_uid, updated_at = now()
  WHERE id = p_link_id
  RETURNING * INTO r;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.seller_revoke_courier(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_revoke_courier(uuid) TO authenticated;

-- ---------------------------------------------------------------- 3d. assignation (vendeur ou admin)
CREATE OR REPLACE FUNCTION public.seller_assign_courier(p_fulfillment_id uuid, p_courier_id uuid)
RETURNS public.order_fulfillments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  f public.order_fulfillments;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO f FROM public.order_fulfillments WHERE id = p_fulfillment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment not found' USING ERRCODE = 'P0002';
  END IF;
  IF f.seller_id <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF f.status NOT IN ('awaiting_cash', 'paid', 'preparing', 'shipped') THEN
    RAISE EXCEPTION 'Cannot assign a courier from status %', f.status USING ERRCODE = '22023';
  END IF;
  IF p_courier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.seller_couriers c
    WHERE c.seller_id = f.seller_id AND c.courier_id = p_courier_id AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Courier is not an active courier of this seller' USING ERRCODE = '22023';
  END IF;

  UPDATE public.order_fulfillments
  SET courier_id = p_courier_id,
      courier_assigned_at = CASE WHEN p_courier_id IS NULL THEN NULL ELSE now() END,
      updated_at = now()
  WHERE id = p_fulfillment_id
  RETURNING * INTO f;
  RETURN f;
END;
$$;
REVOKE ALL ON FUNCTION public.seller_assign_courier(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_assign_courier(uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------- 4. vue livreur
CREATE OR REPLACE FUNCTION public.get_courier_deliveries(p_include_done boolean DEFAULT true)
RETURNS TABLE (
  fulfillment_id uuid,
  order_id uuid,
  fulfillment_status text,
  order_status text,
  payment_method text,
  order_date timestamptz,
  seller_name text,
  shipping_full_name text,
  shipping_phone text,
  shipping_street text,
  shipping_city text,
  shipping_department text,
  order_delivery_method text,
  items jsonb,
  gross_amount numeric,
  order_total numeric,
  cash_to_collect numeric,
  order_seller_count integer,
  delivery_route text,
  delivery_note text,
  estimated_delivery_at timestamptz,
  courier_assigned_at timestamptz,
  delivered_at timestamptz,
  client_signed_name text,
  client_signed_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    f.id,
    f.order_id,
    f.status,
    o.status,
    o.payment_method,
    o.created_at,
    COALESCE(
      (SELECT va.business_name FROM public.vendor_applications va
        WHERE va.user_id = f.seller_id AND va.status = 'approved'
        ORDER BY va.created_at DESC LIMIT 1),
      'Vendeur'),
    o.shipping_full_name,
    o.shipping_phone,
    o.shipping_street,
    o.shipping_city,
    o.shipping_department,
    o.delivery_method,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', p.name, 'quantity', oi.quantity) ORDER BY p.name)
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      WHERE oi.order_id = f.order_id AND p.seller_id = f.seller_id
    ), '[]'::jsonb),
    f.gross_amount,
    o.total,
    CASE WHEN o.payment_method = 'cash' AND o.status = 'pending' THEN o.total ELSE 0 END,
    (SELECT count(*)::integer FROM public.order_fulfillments f2 WHERE f2.order_id = f.order_id),
    f.delivery_route,
    f.delivery_note,
    f.estimated_delivery_at,
    f.courier_assigned_at,
    f.delivered_at,
    f.client_signed_name,
    f.client_signed_at
  FROM public.order_fulfillments f
  JOIN public.orders o ON o.id = f.order_id
  WHERE auth.uid() IS NOT NULL
    AND f.courier_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.seller_couriers c
      WHERE c.seller_id = f.seller_id AND c.courier_id = auth.uid() AND c.status = 'active'
    )
    AND (
      f.status IN ('awaiting_cash', 'paid', 'preparing', 'shipped')
      OR (COALESCE(p_include_done, true)
          AND f.status IN ('delivered', 'payout_ready', 'paid_out')
          AND f.delivered_at > now() - interval '30 days')
    )
  ORDER BY (f.status IN ('awaiting_cash', 'paid', 'preparing', 'shipped')) DESC,
           COALESCE(f.estimated_delivery_at, f.courier_assigned_at, f.created_at) ASC
  LIMIT 100;
$$;
REVOKE ALL ON FUNCTION public.get_courier_deliveries(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_courier_deliveries(boolean) TO authenticated;

-- ---------------------------------------------------------------- 4b. remise + signature (livreur)
CREATE OR REPLACE FUNCTION public.courier_confirm_delivery(
  p_fulfillment_id uuid,
  p_signature_path text,
  p_signed_name text,
  p_photo_path text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_cash_received boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  f public.order_fulfillments;
  o public.orders;
  v_sig text := NULLIF(btrim(p_signature_path), '');
  v_photo text := NULLIF(btrim(p_photo_path), '');
  v_name text := NULLIF(btrim(p_signed_name), '');
  v_note text := NULLIF(btrim(p_note), '');
  v_cash boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO f FROM public.order_fulfillments WHERE id = p_fulfillment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment not found' USING ERRCODE = 'P0002';
  END IF;
  IF f.courier_id IS DISTINCT FROM v_uid OR NOT EXISTS (
    SELECT 1 FROM public.seller_couriers c
    WHERE c.seller_id = f.seller_id AND c.courier_id = v_uid AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF f.status IN ('delivered', 'payout_ready', 'paid_out') AND f.delivered_by = v_uid THEN
    RETURN jsonb_build_object('fulfillment_id', f.id, 'status', f.status, 'already', true);
  END IF;
  IF f.status NOT IN ('awaiting_cash', 'paid', 'preparing', 'shipped') THEN
    RAISE EXCEPTION 'Cannot confirm delivery from status %', f.status USING ERRCODE = '22023';
  END IF;

  IF v_name IS NULL OR length(v_name) < 2 THEN
    RAISE EXCEPTION 'Signer name is required' USING ERRCODE = '22023';
  END IF;
  -- La signature doit être un fichier réellement envoyé par CE livreur dans le bucket privé.
  IF v_sig IS NULL
     OR split_part(v_sig, '/', 1) <> v_uid::text
     OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'delivery-proofs' AND so.name = v_sig) THEN
    RAISE EXCEPTION 'Client signature is required' USING ERRCODE = '22023';
  END IF;
  -- Photo de livraison OBLIGATOIRE (comme pour le vendeur), envoyée par CE livreur.
  IF v_photo IS NULL THEN
    RAISE EXCEPTION 'Delivery photo is required' USING ERRCODE = '22023';
  END IF;
  IF split_part(v_photo, '/', 1) <> v_uid::text
     OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'delivery-proofs' AND so.name = v_photo) THEN
    RAISE EXCEPTION 'Invalid delivery photo' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = f.order_id FOR UPDATE;

  IF o.payment_method = 'cash' THEN
    IF o.status = 'pending' THEN
      IF NOT COALESCE(p_cash_received, false) THEN
        RAISE EXCEPTION 'Cash must be collected before confirming delivery' USING ERRCODE = '22023';
      END IF;
      IF (SELECT count(*) FROM public.order_fulfillments f2 WHERE f2.order_id = o.id) <> 1 THEN
        RAISE EXCEPTION 'Multi-seller cash order: cash must be confirmed by an admin' USING ERRCODE = '22023';
      END IF;
      UPDATE public.orders
      SET status = 'completed', cash_received_at = now(), cash_received_by = v_uid,
          cash_received_note = left('Encaissé par le livreur à la livraison' || COALESCE(' — ' || v_note, ''), 500)
      WHERE id = o.id;
      INSERT INTO public.cash_order_events (order_id, fulfillment_id, action, actor_id, actor_role, note)
      VALUES (o.id, f.id, 'cash_confirmed_courier', v_uid, 'courier', left(v_note, 500));
      v_cash := true;
    ELSIF o.status <> 'completed' THEN
      RAISE EXCEPTION 'Order is not payable (status %)', o.status USING ERRCODE = '22023';
    END IF;
  ELSIF o.status <> 'completed' THEN
    RAISE EXCEPTION 'Order is not paid (status %)', o.status USING ERRCODE = '22023';
  END IF;

  -- payout_ready comme seller_confirm_delivery ; JAMAIS paid_out (garde-fou intact :
  -- seul un versement réel enregistré par l'admin peut y mener).
  UPDATE public.order_fulfillments
  SET status = 'payout_ready',
      payout_ready_at = COALESCE(payout_ready_at, now()),
      delivered_at = now(),
      shipped_at = COALESCE(shipped_at, now()),
      client_signature_path = v_sig,
      client_signed_name = left(v_name, 120),
      client_signed_at = now(),
      delivery_photo_url = COALESCE(v_photo, delivery_photo_url),
      delivery_note = COALESCE(left(v_note, 500), delivery_note),
      delivered_by = v_uid,
      delivered_by_role = 'courier',
      updated_at = now()
  WHERE id = f.id
  RETURNING * INTO f;

  RETURN jsonb_build_object(
    'fulfillment_id', f.id, 'status', f.status, 'already', false,
    'cash_confirmed', v_cash, 'delivered_at', f.delivered_at);
END;
$$;
REVOKE ALL ON FUNCTION public.courier_confirm_delivery(uuid, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.courier_confirm_delivery(uuid, text, text, text, text, boolean) TO authenticated;

-- ---------------------------------------------------------------- 5. storage : le vendeur lit les preuves de SES fiches
DROP POLICY IF EXISTS delivery_proofs_seller_select ON storage.objects;
CREATE POLICY delivery_proofs_seller_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'delivery-proofs'
    AND EXISTS (
      SELECT 1 FROM public.order_fulfillments f
      WHERE f.seller_id = (SELECT auth.uid())
        AND (f.delivery_photo_url = storage.objects.name OR f.client_signature_path = storage.objects.name)
    )
  );
