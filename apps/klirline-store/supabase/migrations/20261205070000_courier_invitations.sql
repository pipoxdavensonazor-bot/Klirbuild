/*
  Invitation livreur par lien + tableau de bord (KLI-12, 2026-12-05) — KlirMarket,
  projet KlirlineCore whybbqeeqpkbkatnkjjc.

  Additif. Ne touche ni HPay, ni Stripe, ni les versements. Le trigger
  order_fulfillments_paid_out_guard et guard_cash_fulfillment ne sont pas modifiés.
  Rollback : supabase/rollbacks/20261205070000_courier_invitations.rollback.sql

  1. seller_couriers : e-mail FACULTATIF (invitation par lien sans e-mail) + jeton
     d'invitation. Seul le HACHAGE SHA-256 du jeton est stocké (colonne
     invite_token_hash, illisible par les rôles API). Jeton : 64 caractères hex
     (2 × UUID v4 aléatoires), valable 7 jours, à usage unique, régénérable
     (l'ancien jeton devient invalide) et révocable. Un livreur peut avoir un
     lien actif avec plusieurs vendeurs ; un seul lien actif par (vendeur, livreur).
  2. seller_create_courier_invite / seller_regenerate_courier_invite : retournent
     le jeton EN CLAIR une seule fois (au vendeur appelant). seller_revoke_courier
     efface en plus le jeton. seller_assign_courier remet l'étape « récupéré » à zéro
     quand le livreur change.
  3. get_courier_invitation(token) (publique) : nom de la boutique + état
     (valid / expired / used / revoked / invalid / rate_limited).
     accept_courier_invitation(token) (connecté) : valide le jeton côté serveur et
     lie le compte (e-mail OU autre) au vendeur — plus de contrainte « même e-mail ».
     Limite de tentatives : 20 jetons inconnus / 10 min par appelant (compte si connecté, sinon IP).
  4. order_fulfillments.courier_picked_up_at : étape « récupéré chez le vendeur »
     (courier_mark_picked_up). Une fiche payée/en préparation passe à shipped.
  5. get_courier_parcels() / get_courier_sellers() : tableau de bord livreur
     (vendeur, point de retrait, téléphone, articles + code-barres, montants).
     Uniquement les fiches assignées au livreur par un vendeur dont il est livreur actif.
*/

-- ---------------------------------------------------------------- 1. colonnes seller_couriers
ALTER TABLE public.seller_couriers ALTER COLUMN email DROP NOT NULL;
ALTER TABLE public.seller_couriers
  ADD COLUMN IF NOT EXISTS invite_token_hash text,
  ADD COLUMN IF NOT EXISTS invite_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS invite_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS invite_used_at timestamptz;
ALTER TABLE public.seller_couriers DROP CONSTRAINT IF EXISTS seller_couriers_invite_hash_format;
ALTER TABLE public.seller_couriers
  ADD CONSTRAINT seller_couriers_invite_hash_format CHECK (invite_token_hash IS NULL OR invite_token_hash ~ '^[0-9a-f]{64}$');
CREATE UNIQUE INDEX IF NOT EXISTS seller_couriers_invite_hash_uniq ON public.seller_couriers(invite_token_hash) WHERE invite_token_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS seller_couriers_seller_courier_active_uniq ON public.seller_couriers(seller_id, courier_id) WHERE status = 'active';

-- le hachage du jeton n'est lisible par aucun rôle API (lecture par colonnes, RLS inchangée)
REVOKE SELECT ON public.seller_couriers FROM authenticated;
GRANT SELECT (id, seller_id, courier_id, email, display_name, phone, status, invited_at, accepted_at, revoked_at, revoked_by,
              created_at, updated_at, invite_expires_at, invite_created_at, invite_used_at)
  ON public.seller_couriers TO authenticated;

ALTER TABLE public.order_fulfillments ADD COLUMN IF NOT EXISTS courier_picked_up_at timestamptz;

-- tentatives infructueuses (limite de débit) : aucune lecture/écriture par les rôles API
CREATE TABLE IF NOT EXISTS public.courier_invite_attempts (
  id bigserial PRIMARY KEY,
  caller_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS courier_invite_attempts_key_idx ON public.courier_invite_attempts(caller_key, created_at);
ALTER TABLE public.courier_invite_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.courier_invite_attempts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.courier_invite_attempts_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.courier_invite_attempts TO service_role;
GRANT ALL ON SEQUENCE public.courier_invite_attempts_id_seq TO service_role;

-- ---------------------------------------------------------------- 2. aides internes
CREATE OR REPLACE FUNCTION public._courier_invite_hash(p_token text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT encode(sha256(convert_to(lower(btrim(coalesce(p_token, ''))), 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION public._courier_invite_new_token()
RETURNS text LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

CREATE OR REPLACE FUNCTION public._courier_invite_caller_key()
RETURNS text LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  h json;
  v_ip text;
BEGIN
  BEGIN
    h := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN OTHERS THEN
    h := NULL;
  END;
  v_ip := COALESCE(h ->> 'cf-connecting-ip', h ->> 'x-real-ip', split_part(COALESCE(h ->> 'x-forwarded-for', ''), ',', 1), '');
  -- connecté : clé = compte (stable, non contournable en changeant d'IP) ; anonyme : clé = IP
  RETURN CASE WHEN auth.uid() IS NOT NULL THEN auth.uid()::text ELSE 'anon|' || btrim(v_ip) END;
END $$;

CREATE OR REPLACE FUNCTION public._courier_invite_rate_limited(p_key text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (SELECT count(*) FROM public.courier_invite_attempts a
          WHERE a.caller_key = p_key AND a.created_at > now() - interval '10 minutes') >= 20;
$$;

CREATE OR REPLACE FUNCTION public._courier_invite_log_failure(p_key text)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  INSERT INTO public.courier_invite_attempts(caller_key) VALUES (p_key);
  DELETE FROM public.courier_invite_attempts WHERE created_at < now() - interval '1 day';
END $$;

REVOKE ALL ON FUNCTION public._courier_invite_hash(text), public._courier_invite_new_token(),
  public._courier_invite_caller_key(), public._courier_invite_rate_limited(text), public._courier_invite_log_failure(text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._courier_seller_name(p_seller uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT COALESCE((SELECT va.business_name FROM public.vendor_applications va
                   WHERE va.user_id = p_seller AND va.status = 'approved' ORDER BY va.created_at DESC LIMIT 1), 'Vendeur');
$$;
REVOKE ALL ON FUNCTION public._courier_seller_name(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- 3. création / régénération (vendeur)
CREATE OR REPLACE FUNCTION public.seller_create_courier_invite(
  p_email text DEFAULT NULL, p_display_name text DEFAULT NULL, p_phone text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := NULLIF(lower(btrim(coalesce(p_email, ''))), '');
  v_self text;
  v_token text := public._courier_invite_new_token();
  r public.seller_couriers;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vendor_applications va WHERE va.user_id = v_uid AND va.status = 'approved') THEN
    RAISE EXCEPTION 'Only approved sellers can invite couriers' USING ERRCODE = '42501';
  END IF;
  IF v_email IS NOT NULL THEN
    IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' OR length(v_email) > 254 THEN
      RAISE EXCEPTION 'Invalid e-mail' USING ERRCODE = '22023';
    END IF;
    SELECT lower(u.email) INTO v_self FROM auth.users u WHERE u.id = v_uid;
    IF v_self = v_email THEN RAISE EXCEPTION 'You cannot invite yourself' USING ERRCODE = '22023'; END IF;
  END IF;
  IF (SELECT count(*) FROM public.seller_couriers c WHERE c.seller_id = v_uid AND c.status <> 'revoked') >= 50 THEN
    RAISE EXCEPTION 'Too many couriers (max 50)' USING ERRCODE = '22023';
  END IF;

  IF v_email IS NOT NULL THEN
    SELECT * INTO r FROM public.seller_couriers c WHERE c.seller_id = v_uid AND c.email = v_email FOR UPDATE;
  END IF;
  IF r.id IS NOT NULL AND r.status = 'active' THEN
    RAISE EXCEPTION 'Courier already active' USING ERRCODE = '22023';
  END IF;

  IF r.id IS NULL THEN
    INSERT INTO public.seller_couriers (seller_id, email, display_name, phone, invite_token_hash, invite_created_at, invite_expires_at)
    VALUES (v_uid, v_email, NULLIF(left(btrim(p_display_name), 80), ''), NULLIF(left(btrim(p_phone), 30), ''),
            public._courier_invite_hash(v_token), now(), now() + interval '7 days')
    RETURNING * INTO r;
  ELSE
    UPDATE public.seller_couriers
    SET display_name = COALESCE(NULLIF(left(btrim(p_display_name), 80), ''), display_name),
        phone = COALESCE(NULLIF(left(btrim(p_phone), 30), ''), phone),
        status = 'invited', courier_id = NULL, accepted_at = NULL, revoked_at = NULL, revoked_by = NULL,
        invited_at = now(), invite_token_hash = public._courier_invite_hash(v_token),
        invite_created_at = now(), invite_expires_at = now() + interval '7 days', invite_used_at = NULL,
        updated_at = now()
    WHERE id = r.id
    RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('link_id', r.id, 'token', v_token, 'expires_at', r.invite_expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.seller_create_courier_invite(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_create_courier_invite(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.seller_regenerate_courier_invite(p_link_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_token text := public._courier_invite_new_token();
  r public.seller_couriers;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.seller_couriers WHERE id = p_link_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Courier link not found' USING ERRCODE = 'P0002'; END IF;
  IF r.seller_id <> v_uid THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501'; END IF; -- le lien en clair n'est remis qu'au vendeur
  IF r.status = 'active' THEN RAISE EXCEPTION 'Courier already active' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.seller_couriers c WHERE c.seller_id = v_uid AND c.status <> 'revoked') >= 50 AND r.status = 'revoked' THEN
    RAISE EXCEPTION 'Too many couriers (max 50)' USING ERRCODE = '22023';
  END IF;
  UPDATE public.seller_couriers
  SET status = 'invited', courier_id = NULL, accepted_at = NULL, revoked_at = NULL, revoked_by = NULL,
      invited_at = now(), invite_token_hash = public._courier_invite_hash(v_token),
      invite_created_at = now(), invite_expires_at = now() + interval '7 days', invite_used_at = NULL, updated_at = now()
  WHERE id = r.id
  RETURNING * INTO r;
  RETURN jsonb_build_object('link_id', r.id, 'token', v_token, 'expires_at', r.invite_expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.seller_regenerate_courier_invite(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_regenerate_courier_invite(uuid) TO authenticated;

-- retrait : efface aussi le jeton ; libère l'étape « récupéré » des fiches retirées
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
    SET courier_id = NULL, courier_assigned_at = NULL, courier_picked_up_at = NULL, updated_at = now()
    WHERE seller_id = r.seller_id
      AND courier_id = r.courier_id
      AND status IN ('awaiting_cash', 'paid', 'preparing', 'shipped');
  END IF;

  UPDATE public.seller_couriers
  SET status = 'revoked', revoked_at = now(), revoked_by = v_uid, updated_at = now(),
      invite_token_hash = NULL, invite_expires_at = NULL
  WHERE id = p_link_id
  RETURNING * INTO r;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.seller_revoke_courier(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_revoke_courier(uuid) TO authenticated;

-- assignation : changer de livreur remet l'étape « récupéré » à zéro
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
      courier_assigned_at = CASE WHEN p_courier_id IS NULL THEN NULL
                                 WHEN p_courier_id IS NOT DISTINCT FROM f.courier_id THEN f.courier_assigned_at
                                 ELSE now() END,
      courier_picked_up_at = CASE WHEN p_courier_id IS NOT DISTINCT FROM f.courier_id THEN f.courier_picked_up_at ELSE NULL END,
      updated_at = now()
  WHERE id = p_fulfillment_id
  RETURNING * INTO f;
  RETURN f;
END;
$$;
REVOKE ALL ON FUNCTION public.seller_assign_courier(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_assign_courier(uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------- 4. page publique + acceptation
CREATE OR REPLACE FUNCTION public.get_courier_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key text := public._courier_invite_caller_key();
  v_tok text := lower(btrim(coalesce(p_token, '')));
  r public.seller_couriers;
BEGIN
  IF public._courier_invite_rate_limited(v_key) THEN
    RETURN jsonb_build_object('state', 'rate_limited');
  END IF;
  IF v_tok !~ '^[0-9a-f]{64}$' THEN
    PERFORM public._courier_invite_log_failure(v_key);
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  SELECT * INTO r FROM public.seller_couriers c WHERE c.invite_token_hash = public._courier_invite_hash(v_tok);
  IF NOT FOUND THEN
    PERFORM public._courier_invite_log_failure(v_key);
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  RETURN jsonb_build_object(
    'state', CASE
      WHEN r.status = 'revoked' THEN 'revoked'
      WHEN r.status = 'active' OR r.invite_used_at IS NOT NULL THEN 'used'
      WHEN r.invite_expires_at IS NULL OR r.invite_expires_at <= now() THEN 'expired'
      ELSE 'valid' END,
    'seller_name', public._courier_seller_name(r.seller_id),
    'expires_at', r.invite_expires_at,
    'mine', (auth.uid() IS NOT NULL AND r.courier_id = auth.uid()));
END;
$$;
REVOKE ALL ON FUNCTION public.get_courier_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_courier_invitation(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.accept_courier_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_key text;
  v_tok text := lower(btrim(coalesce(p_token, '')));
  r public.seller_couriers;
  e public.seller_couriers;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  v_key := public._courier_invite_caller_key();
  IF public._courier_invite_rate_limited(v_key) THEN
    RETURN jsonb_build_object('state', 'rate_limited');
  END IF;
  IF v_tok !~ '^[0-9a-f]{64}$' THEN
    PERFORM public._courier_invite_log_failure(v_key);
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  SELECT * INTO r FROM public.seller_couriers c WHERE c.invite_token_hash = public._courier_invite_hash(v_tok) FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public._courier_invite_log_failure(v_key);
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  IF r.status = 'revoked' THEN RETURN jsonb_build_object('state', 'revoked'); END IF;
  IF r.status = 'active' OR r.invite_used_at IS NOT NULL THEN
    IF r.courier_id = v_uid AND r.status = 'active' THEN
      RETURN jsonb_build_object('state', 'accepted', 'already', true, 'link_id', r.id, 'seller_name', public._courier_seller_name(r.seller_id));
    END IF;
    RETURN jsonb_build_object('state', 'used');
  END IF;
  IF r.invite_expires_at IS NULL OR r.invite_expires_at <= now() THEN RETURN jsonb_build_object('state', 'expired'); END IF;
  IF r.seller_id = v_uid THEN RETURN jsonb_build_object('state', 'own'); END IF;

  -- déjà livreur actif de ce vendeur : on garde le lien existant et on consomme l'invitation
  SELECT * INTO e FROM public.seller_couriers c WHERE c.seller_id = r.seller_id AND c.courier_id = v_uid AND c.status = 'active';
  IF FOUND THEN
    DELETE FROM public.seller_couriers WHERE id = r.id;
    RETURN jsonb_build_object('state', 'accepted', 'already', true, 'link_id', e.id, 'seller_name', public._courier_seller_name(e.seller_id));
  END IF;

  UPDATE public.seller_couriers
  SET status = 'active', courier_id = v_uid, accepted_at = now(), invite_used_at = now(), updated_at = now(),
      display_name = COALESCE(display_name, NULLIF(left(btrim((SELECT p.display_name FROM public.profiles p WHERE p.id = v_uid)), 80), '')),
      phone = COALESCE(phone, NULLIF(left(btrim((SELECT p.phone FROM public.profiles p WHERE p.id = v_uid)), 30), ''))
  WHERE id = r.id
  RETURNING * INTO r;
  RETURN jsonb_build_object('state', 'accepted', 'already', false, 'link_id', r.id, 'seller_name', public._courier_seller_name(r.seller_id));
END;
$$;
REVOKE ALL ON FUNCTION public.accept_courier_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_courier_invitation(text) TO authenticated;

-- ---------------------------------------------------------------- 5. étape « récupéré chez le vendeur »
CREATE OR REPLACE FUNCTION public.courier_mark_picked_up(p_fulfillment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  f public.order_fulfillments;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO f FROM public.order_fulfillments WHERE id = p_fulfillment_id FOR UPDATE;
  IF NOT FOUND OR f.courier_id IS DISTINCT FROM v_uid OR NOT EXISTS (
    SELECT 1 FROM public.seller_couriers c WHERE c.seller_id = f.seller_id AND c.courier_id = v_uid AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF f.courier_picked_up_at IS NOT NULL THEN
    RETURN jsonb_build_object('fulfillment_id', f.id, 'status', f.status, 'already', true, 'picked_up_at', f.courier_picked_up_at);
  END IF;
  IF f.status NOT IN ('awaiting_cash', 'paid', 'preparing', 'shipped') THEN
    RAISE EXCEPTION 'Cannot pick up from status %', f.status USING ERRCODE = '22023';
  END IF;
  UPDATE public.order_fulfillments
  SET courier_picked_up_at = now(),
      status = CASE WHEN status IN ('paid', 'preparing') THEN 'shipped' ELSE status END,
      shipped_at = CASE WHEN status IN ('paid', 'preparing') THEN COALESCE(shipped_at, now()) ELSE shipped_at END,
      updated_at = now()
  WHERE id = f.id
  RETURNING * INTO f;
  RETURN jsonb_build_object('fulfillment_id', f.id, 'status', f.status, 'already', false, 'picked_up_at', f.courier_picked_up_at);
END;
$$;
REVOKE ALL ON FUNCTION public.courier_mark_picked_up(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.courier_mark_picked_up(uuid) TO authenticated;

-- ---------------------------------------------------------------- 6. tableau de bord livreur
CREATE OR REPLACE FUNCTION public.get_courier_sellers()
RETURNS TABLE (
  link_id uuid, seller_id uuid, seller_name text, seller_phone text,
  pickup_address text, pickup_city text, pickup_department text, pickup_instructions text, linked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.seller_id, public._courier_seller_name(c.seller_id),
         COALESCE(NULLIF(btrim(p.phone), ''), NULLIF(btrim((SELECT va.business_phone FROM public.vendor_applications va
            WHERE va.user_id = c.seller_id AND va.status = 'approved' ORDER BY va.created_at DESC LIMIT 1)), '')),
         pp.address, pp.city, pp.department, pp.instructions, c.accepted_at
  FROM public.seller_couriers c
  LEFT JOIN public.profiles p ON p.id = c.seller_id
  LEFT JOIN public.seller_pickup_points pp ON pp.seller_id = c.seller_id
  WHERE auth.uid() IS NOT NULL AND c.courier_id = auth.uid() AND c.status = 'active'
  ORDER BY c.accepted_at DESC NULLS LAST;
$$;
REVOKE ALL ON FUNCTION public.get_courier_sellers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_courier_sellers() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_courier_parcels(p_include_done boolean DEFAULT true)
RETURNS TABLE (
  fulfillment_id uuid, order_id uuid, order_ref text,
  fulfillment_status text, order_status text, payment_method text, order_date timestamptz,
  seller_id uuid, seller_name text, seller_phone text,
  pickup_address text, pickup_city text, pickup_department text, pickup_instructions text,
  shipping_full_name text, shipping_phone text, shipping_street text, shipping_city text, shipping_department text,
  order_delivery_method text, items jsonb,
  gross_amount numeric, order_total numeric, cash_to_collect numeric, order_seller_count integer,
  delivery_route text, delivery_note text, estimated_delivery_at timestamptz,
  courier_assigned_at timestamptz, courier_picked_up_at timestamptz, delivered_at timestamptz,
  client_signed_name text, client_signed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT
    f.id, f.order_id, upper(left(f.order_id::text, 8)),
    f.status, o.status, o.payment_method, o.created_at,
    f.seller_id, public._courier_seller_name(f.seller_id),
    COALESCE(NULLIF(btrim(sp.phone), ''), NULLIF(btrim((SELECT va.business_phone FROM public.vendor_applications va
       WHERE va.user_id = f.seller_id AND va.status = 'approved' ORDER BY va.created_at DESC LIMIT 1)), '')),
    pp.address, pp.city, pp.department, pp.instructions,
    o.shipping_full_name, o.shipping_phone, o.shipping_street, o.shipping_city, o.shipping_department,
    o.delivery_method,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', p.name, 'quantity', oi.quantity, 'barcode', p.barcode) ORDER BY p.name)
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      WHERE oi.order_id = f.order_id AND p.seller_id = f.seller_id
    ), '[]'::jsonb),
    f.gross_amount, o.total,
    CASE WHEN o.payment_method = 'cash' AND o.status = 'pending' THEN o.total ELSE 0 END,
    (SELECT count(*)::integer FROM public.order_fulfillments f2 WHERE f2.order_id = f.order_id),
    f.delivery_route, f.delivery_note, f.estimated_delivery_at,
    f.courier_assigned_at, f.courier_picked_up_at, f.delivered_at,
    f.client_signed_name, f.client_signed_at
  FROM public.order_fulfillments f
  JOIN public.orders o ON o.id = f.order_id
  LEFT JOIN public.profiles sp ON sp.id = f.seller_id
  LEFT JOIN public.seller_pickup_points pp ON pp.seller_id = f.seller_id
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
  LIMIT 200;
$$;
REVOKE ALL ON FUNCTION public.get_courier_parcels(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_courier_parcels(boolean) TO authenticated;
