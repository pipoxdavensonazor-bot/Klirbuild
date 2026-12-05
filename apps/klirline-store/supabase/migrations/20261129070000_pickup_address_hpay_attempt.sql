-- Additif : adresse de retrait dédiée (≠ adresse KYC) + compteur de tentatives HPay.

-- 1) Compteur de tentatives HPay : transaction_id = <orderId>-<n> (HPay refuse les doublons).
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS hpay_attempt integer NOT NULL DEFAULT 0;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_hpay_attempt_range'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_hpay_attempt_range CHECK (hpay_attempt BETWEEN 0 AND 999);
  END IF;
END $$;

-- 2) Adresse de retrait publique, saisie par le vendeur (jamais l'adresse KYC).
CREATE TABLE IF NOT EXISTS public.seller_pickup_points (
  seller_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  address text CHECK (address IS NULL OR char_length(address) BETWEEN 3 AND 300),
  city text CHECK (city IS NULL OR char_length(city) <= 120),
  department text CHECK (department IS NULL OR char_length(department) <= 60),
  instructions text CHECK (instructions IS NULL OR char_length(instructions) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.seller_pickup_points ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seller_pickup_points_own_select ON public.seller_pickup_points;
CREATE POLICY seller_pickup_points_own_select ON public.seller_pickup_points
  FOR SELECT TO authenticated
  USING (seller_id = (SELECT auth.uid()));

REVOKE ALL ON public.seller_pickup_points FROM anon, authenticated;
GRANT SELECT ON public.seller_pickup_points TO authenticated;
GRANT ALL ON public.seller_pickup_points TO service_role;

-- Écriture via RPC : réservée aux vendeurs approuvés, valeurs nettoyées.
CREATE OR REPLACE FUNCTION public.seller_set_pickup_point(
  p_address text,
  p_city text DEFAULT NULL,
  p_department text DEFAULT NULL,
  p_instructions text DEFAULT NULL
)
RETURNS public.seller_pickup_points
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.seller_pickup_points;
  v_address text := NULLIF(btrim(COALESCE(p_address, '')), '');
  v_city text := NULLIF(btrim(COALESCE(p_city, '')), '');
  v_department text := NULLIF(btrim(COALESCE(p_department, '')), '');
  v_instructions text := NULLIF(btrim(COALESCE(p_instructions, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.vendor_applications va
    WHERE va.user_id = v_uid AND va.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'not_a_seller' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.seller_pickup_points AS sp
    (seller_id, address, city, department, instructions, updated_at)
  VALUES (v_uid, v_address, v_city, v_department, v_instructions, now())
  ON CONFLICT (seller_id) DO UPDATE
    SET address = EXCLUDED.address,
        city = EXCLUDED.city,
        department = EXCLUDED.department,
        instructions = EXCLUDED.instructions,
        updated_at = now()
  RETURNING sp.* INTO v_row;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.seller_set_pickup_point(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_set_pickup_point(text, text, text, text)
  TO authenticated, service_role;

-- 3) RPC publique de retrait : n'expose plus business_address (KYC).
--    Adresse de retrait si renseignée, sinon ville/département seulement.
DROP FUNCTION IF EXISTS public.get_pickup_shops(uuid[]);
CREATE FUNCTION public.get_pickup_shops(p_product_ids uuid[])
RETURNS TABLE(
  seller_id uuid,
  business_name text,
  pickup_address text,
  pickup_instructions text,
  city text,
  department text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT DISTINCT ON (va.user_id)
    va.user_id,
    va.business_name,
    sp.address,
    sp.instructions,
    COALESCE(sp.city, va.city),
    COALESCE(sp.department, va.department)
  FROM public.products p
  JOIN public.vendor_applications va
    ON va.user_id = p.seller_id AND va.status = 'approved'
  LEFT JOIN public.seller_pickup_points sp
    ON sp.seller_id = va.user_id
  WHERE p.id = ANY (p_product_ids[1:50])
    AND p.seller_id IS NOT NULL
    AND COALESCE(p.published, true)
  ORDER BY va.user_id, va.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_pickup_shops(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_pickup_shops(uuid[]) TO anon, authenticated, service_role;
