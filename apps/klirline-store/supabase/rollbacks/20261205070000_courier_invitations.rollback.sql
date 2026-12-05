/*
  Rollback de 20261205070000_courier_invitations (KLI-12). À exécuter dans une transaction.
  Les liens vendeur ↔ livreur déjà actifs sont conservés (un lien actif sans e-mail reçoit
  un e-mail technique @unknown.invalid pour remettre NOT NULL) ; les invitations en attente
  SANS e-mail (créées par lien) sont supprimées. Les anciennes fonctions
  seller_revoke_courier / seller_assign_courier (KLI-9) sont restaurées.
  À lancer AVANT le rollback 20261205030000 si celui-ci doit aussi être annulé.
*/
BEGIN;

DROP FUNCTION IF EXISTS public.get_courier_parcels(boolean);
DROP FUNCTION IF EXISTS public.get_courier_sellers();
DROP FUNCTION IF EXISTS public.courier_mark_picked_up(uuid);
DROP FUNCTION IF EXISTS public.accept_courier_invitation(text);
DROP FUNCTION IF EXISTS public.get_courier_invitation(text);
DROP FUNCTION IF EXISTS public.seller_regenerate_courier_invite(uuid);
DROP FUNCTION IF EXISTS public.seller_create_courier_invite(text, text, text);

-- restaure les versions KLI-9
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

DROP FUNCTION IF EXISTS public._courier_seller_name(uuid);
DROP FUNCTION IF EXISTS public._courier_invite_log_failure(text);
DROP FUNCTION IF EXISTS public._courier_invite_rate_limited(text);
DROP FUNCTION IF EXISTS public._courier_invite_caller_key();
DROP FUNCTION IF EXISTS public._courier_invite_new_token();
DROP FUNCTION IF EXISTS public._courier_invite_hash(text);
DROP TABLE IF EXISTS public.courier_invite_attempts;

ALTER TABLE public.order_fulfillments DROP COLUMN IF EXISTS courier_picked_up_at;

DROP INDEX IF EXISTS public.seller_couriers_seller_courier_active_uniq;
DROP INDEX IF EXISTS public.seller_couriers_invite_hash_uniq;
ALTER TABLE public.seller_couriers DROP CONSTRAINT IF EXISTS seller_couriers_invite_hash_format;

-- e-mail à nouveau obligatoire
DELETE FROM public.seller_couriers WHERE email IS NULL AND status <> 'active';
UPDATE public.seller_couriers SET email = 'courier-' || id::text || '@unknown.invalid' WHERE email IS NULL;
ALTER TABLE public.seller_couriers ALTER COLUMN email SET NOT NULL;

ALTER TABLE public.seller_couriers
  DROP COLUMN IF EXISTS invite_token_hash,
  DROP COLUMN IF EXISTS invite_expires_at,
  DROP COLUMN IF EXISTS invite_created_at,
  DROP COLUMN IF EXISTS invite_used_at;

REVOKE SELECT ON public.seller_couriers FROM authenticated;
GRANT SELECT ON public.seller_couriers TO authenticated;


COMMIT;
