/*
  Statut de versement honnête (2026-12-04).

  Constat : seller_claim_payout (bouton vendeur « Marquer versé ») passait le
  fulfillment à paid_out sans aucun versement (payout_provider / reference /
  attempted_at vides). admin_set_fulfillment_status acceptait paid_out sans note
  ni trace.

  Correctifs :
  - trigger guard_fulfillment_paid_out : paid_out exige un fournisseur de
    versement (pas « cash »), une référence et une tentative enregistrées.
    seller-payout (MonCash) les écrit déjà avant de passer à paid_out.
  - seller_claim_payout : devient une DEMANDE de versement (statut payout_ready),
    jamais paid_out. Refusé pour une vente Cash (rien à verser en ligne).
  - admin_set_fulfillment_status : paid_out exige une note (>= 5 car.), un statut
    de départ payout_ready/delivered, et écrit payout_provider = manual_admin,
    payout_reference = manual:<uuid admin>:<epoch>, payout_attempted_at.
  - donnée : fulfillment 0c082004 (commande 00623478) remis à payout_ready.
*/

CREATE OR REPLACE FUNCTION public.guard_fulfillment_paid_out()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE becoming_paid boolean := false;
BEGIN
  IF NEW.status = 'paid_out' THEN
    IF TG_OP = 'INSERT' THEN
      becoming_paid := true;
    ELSIF OLD.status IS DISTINCT FROM 'paid_out' THEN
      becoming_paid := true;
    END IF;
  END IF;

  IF becoming_paid THEN
    IF NEW.payout_provider IS NULL OR NEW.payout_provider = 'cash' THEN
      RAISE EXCEPTION 'paid_out requires a real payout provider (got %)', COALESCE(NEW.payout_provider, 'none')
        USING ERRCODE = '22023';
    END IF;
    IF NEW.payout_reference IS NULL OR NEW.payout_attempted_at IS NULL THEN
      RAISE EXCEPTION 'paid_out requires a recorded payout attempt (reference + attempted_at)'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.paid_out_at IS NULL THEN NEW.paid_out_at := now(); END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_fulfillment_paid_out() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS order_fulfillments_paid_out_guard ON public.order_fulfillments;
CREATE TRIGGER order_fulfillments_paid_out_guard
  BEFORE INSERT OR UPDATE ON public.order_fulfillments
  FOR EACH ROW EXECUTE FUNCTION public.guard_fulfillment_paid_out();

CREATE OR REPLACE FUNCTION public.seller_claim_payout(p_fulfillment_id uuid)
RETURNS public.order_fulfillments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE f public.order_fulfillments; eligible boolean := false;
BEGIN
  SELECT * INTO f FROM public.order_fulfillments WHERE id = p_fulfillment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fulfillment not found'; END IF;
  IF f.seller_id <> auth.uid() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF f.payout_provider = 'cash' OR COALESCE(f.net_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Nothing to pay out online for this sale (cash sale or zero net)';
  END IF;
  IF f.status IN ('payout_ready', 'paid_out') THEN RETURN f; END IF;
  IF f.status = 'shipped' AND f.shipped_at IS NOT NULL AND f.shipped_at <= (now() - interval '7 days') THEN eligible := true;
  ELSIF f.status = 'delivered' THEN eligible := true; END IF;
  IF NOT eligible THEN RAISE EXCEPTION 'Payout not eligible yet (need delivery photo or 7 days after shipped)'; END IF;
  -- Demande de versement seulement : le passage à paid_out ne se fait qu'après un versement confirmé.
  UPDATE public.order_fulfillments
  SET status = 'payout_ready', payout_ready_at = COALESCE(payout_ready_at, now()), updated_at = now()
  WHERE id = p_fulfillment_id RETURNING * INTO f;
  RETURN f;
END; $$;

CREATE OR REPLACE FUNCTION public.admin_set_fulfillment_status(p_fulfillment_id uuid, p_status text, p_note text DEFAULT NULL::text)
RETURNS public.order_fulfillments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE f public.order_fulfillments; cur public.order_fulfillments; clean_note text := NULLIF(trim(p_note), '');
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_status NOT IN ('paid', 'preparing', 'shipped', 'delivered', 'payout_ready', 'paid_out', 'disputed') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  SELECT * INTO cur FROM public.order_fulfillments WHERE id = p_fulfillment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fulfillment not found'; END IF;

  IF p_status = 'paid_out' AND cur.status <> 'paid_out' THEN
    IF clean_note IS NULL OR length(clean_note) < 5 THEN
      RAISE EXCEPTION 'A note (>= 5 chars) is required to mark a payout as done manually';
    END IF;
    IF cur.status NOT IN ('payout_ready', 'delivered') THEN
      RAISE EXCEPTION 'Cannot mark paid_out from status %', cur.status;
    END IF;
    IF cur.payout_provider = 'cash' THEN
      RAISE EXCEPTION 'Cash sale: nothing to pay out online';
    END IF;
    UPDATE public.order_fulfillments SET
      status = 'paid_out',
      delivery_note = clean_note,
      updated_at = now(),
      payout_ready_at = COALESCE(payout_ready_at, now()),
      paid_out_at = now(),
      payout_provider = COALESCE(payout_provider, 'manual_admin'),
      payout_reference = COALESCE(payout_reference, 'manual:' || auth.uid()::text || ':' || extract(epoch FROM now())::bigint::text),
      payout_attempted_at = COALESCE(payout_attempted_at, now())
    WHERE id = p_fulfillment_id RETURNING * INTO f;
    RETURN f;
  END IF;

  UPDATE public.order_fulfillments SET status = p_status,
    delivery_note = COALESCE(clean_note, delivery_note), updated_at = now(),
    payout_ready_at = CASE WHEN p_status = 'payout_ready' THEN COALESCE(payout_ready_at, now()) ELSE payout_ready_at END
  WHERE id = p_fulfillment_id RETURNING * INTO f;
  RETURN f;
END; $$;

-- Donnée : versement jamais tenté (provider/reference/attempted_at vides).
UPDATE public.order_fulfillments
SET status = 'payout_ready', paid_out_at = NULL, updated_at = now()
WHERE id = '0c082004-76cf-42d0-a952-965b9be5b75a'
  AND status = 'paid_out' AND payout_provider IS NULL AND payout_reference IS NULL AND payout_attempted_at IS NULL;
