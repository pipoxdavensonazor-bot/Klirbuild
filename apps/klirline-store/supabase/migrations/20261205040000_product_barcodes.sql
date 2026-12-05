/*
  Code-barres produit (KLI-10, 2026-12-05) — KlirMarket, projet KlirlineCore whybbqeeqpkbkatnkjjc.

  Additif et idempotent. Ne renseigne PAS les produits existants (dont les 12
  produits seed seller_id IS NULL) : aucun UPDATE de catalogue, pas
  d''indexation, pas de publication.

  Rollback : supabase/rollbacks/20261205040000_product_barcodes.rollback.sql

  1. products.barcode / barcode_format. Unique par vendeur. Les codes internes
     KLM + 10 hex sont uniques globalement.
  2. À l''INSERT, si le vendeur laisse le champ vide, un code interne Code128
     est généré. Un produit sans vendeur (seed) ne reçoit jamais de code.
  3. Formats : EAN-13, EAN-8, UPC-A (chiffre de contrôle GS1) et Code128 libre
     ([A-Z0-9._], 64 car. max). Un code uniquement chiffré de 8, 12 ou 13
     chiffres doit être un GTIN valide.
  4. seller_generate_product_barcode : le vendeur (ou l''admin) génère un code
     sur un produit existant encore sans code — jamais sur un seed.
  5. admin_search_products : l''admin cherche par code (normalisé), nom ou id.
*/

-- ---------------------------------------------------------------- 1. colonnes
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS barcode text;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS barcode_format text;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_barcode_format_check;

ALTER TABLE public.products
  ADD CONSTRAINT products_barcode_format_check
  CHECK (
    barcode_format IS NULL
    OR barcode_format IN ('EAN-13', 'EAN-8', 'UPC-A', 'CODE128')
  );

COMMENT ON COLUMN public.products.barcode IS
  'Normalized product barcode. Unique per seller. Null on existing rows until the seller generates or enters one. Seed rows (seller_id IS NULL) stay null.';

COMMENT ON COLUMN public.products.barcode_format IS
  'EAN-13, EAN-8, UPC-A or CODE128. Set by the product_barcode_apply trigger.';

CREATE UNIQUE INDEX IF NOT EXISTS products_seller_barcode_uniq
  ON public.products (seller_id, barcode)
  WHERE barcode IS NOT NULL AND seller_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS products_internal_barcode_uniq
  ON public.products (barcode)
  WHERE barcode ~ '^KLM[0-9A-F]{10}$';

CREATE INDEX IF NOT EXISTS products_barcode_idx
  ON public.products (barcode)
  WHERE barcode IS NOT NULL;

-- ---------------------------------------------------------------- 2. parsing
CREATE OR REPLACE FUNCTION public.gs1_check_digit(p_body text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  i integer;
  total integer := 0;
  from_right integer;
  weight integer;
BEGIN
  IF p_body IS NULL OR p_body !~ '^[0-9]+$' OR length(p_body) = 0 THEN
    RAISE EXCEPTION 'GS1 body must be digits';
  END IF;
  FOR i IN 1..length(p_body) LOOP
    from_right := length(p_body) - i + 1;
    weight := CASE WHEN from_right % 2 = 1 THEN 3 ELSE 1 END;
    total := total + substr(p_body, i, 1)::integer * weight;
  END LOOP;
  RETURN (10 - (total % 10)) % 10;
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_product_barcode(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_raw IS NULL THEN NULL
    WHEN btrim(regexp_replace(p_raw, '[\s-]+', '', 'g')) = '' THEN NULL
    WHEN btrim(regexp_replace(p_raw, '[\s-]+', '', 'g')) ~ '^[0-9]+$'
      THEN btrim(regexp_replace(p_raw, '[\s-]+', '', 'g'))
    ELSE upper(btrim(regexp_replace(p_raw, '[\s-]+', '', 'g')))
  END;
$$;

CREATE OR REPLACE FUNCTION public.parse_product_barcode(p_raw text, OUT value text, OUT format text)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v text := public.normalize_product_barcode(p_raw);
BEGIN
  IF v IS NULL THEN
    RAISE EXCEPTION 'Invalid barcode: empty';
  END IF;
  IF length(v) > 64 THEN
    RAISE EXCEPTION 'Invalid barcode: too long';
  END IF;
  IF v ~ '^[0-9]{13}$' THEN
    IF public.gs1_check_digit(substr(v, 1, 12)) <> substr(v, 13, 1)::integer THEN
      RAISE EXCEPTION 'Invalid EAN-13 check digit';
    END IF;
    value := v; format := 'EAN-13'; RETURN;
  END IF;
  IF v ~ '^[0-9]{12}$' THEN
    IF public.gs1_check_digit(substr(v, 1, 11)) <> substr(v, 12, 1)::integer THEN
      RAISE EXCEPTION 'Invalid UPC-A check digit';
    END IF;
    value := v; format := 'UPC-A'; RETURN;
  END IF;
  IF v ~ '^[0-9]{8}$' THEN
    IF public.gs1_check_digit(substr(v, 1, 7)) <> substr(v, 8, 1)::integer THEN
      RAISE EXCEPTION 'Invalid EAN-8 check digit';
    END IF;
    value := v; format := 'EAN-8'; RETURN;
  END IF;
  IF v ~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Invalid barcode: numeric codes must be a valid EAN-13, EAN-8 or UPC-A';
  END IF;
  IF v !~ '^[A-Z0-9._]+$' THEN
    RAISE EXCEPTION 'Invalid barcode: Code128 allows A-Z, digits, . and _ only';
  END IF;
  value := v; format := 'CODE128';
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_internal_product_barcode()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  candidate text;
  i integer;
BEGIN
  FOR i IN 1..12 LOOP
    candidate := 'KLM' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    IF NOT EXISTS (SELECT 1 FROM public.products p WHERE p.barcode = candidate) THEN
      RETURN candidate;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'Could not generate a unique internal barcode';
END;
$$;

-- ---------------------------------------------------------------- 3. trigger
CREATE OR REPLACE FUNCTION public.product_barcode_apply()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  parsed record;
BEGIN
  IF NEW.barcode IS NOT NULL THEN
    NEW.barcode := public.normalize_product_barcode(NEW.barcode);
  END IF;

  IF TG_OP = 'INSERT'
     AND NEW.barcode IS NULL
     AND NEW.seller_id IS NOT NULL THEN
    NEW.barcode := public.generate_internal_product_barcode();
  END IF;

  IF NEW.barcode IS NULL THEN
    NEW.barcode_format := NULL;
    RETURN NEW;
  END IF;

  SELECT p.value, p.format INTO parsed
  FROM public.parse_product_barcode(NEW.barcode) AS p;
  NEW.barcode := parsed.value;
  NEW.barcode_format := parsed.format;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_barcode_apply ON public.products;
CREATE TRIGGER trg_product_barcode_apply
  BEFORE INSERT OR UPDATE OF barcode, seller_id, barcode_format
  ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.product_barcode_apply();

-- ---------------------------------------------------------------- 4. RPCs
CREATE OR REPLACE FUNCTION public.seller_generate_product_barcode(p_product_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  r_seller uuid;
  r_barcode text;
  code text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  SELECT p.seller_id, p.barcode INTO r_seller, r_barcode
  FROM public.products p
  WHERE p.id = p_product_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;
  IF r_seller IS NULL THEN
    RAISE EXCEPTION 'Seed products cannot receive a barcode';
  END IF;
  IF r_seller IS DISTINCT FROM uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF r_barcode IS NOT NULL THEN
    RAISE EXCEPTION 'Product already has a barcode';
  END IF;
  code := public.generate_internal_product_barcode();
  UPDATE public.products
  SET barcode = code
  WHERE id = p_product_id;
  RETURN code;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_search_products(p_query text)
RETURNS TABLE (
  id uuid,
  name text,
  price numeric,
  image_url text,
  barcode text,
  barcode_format text,
  seller_id uuid,
  seller_shop_name text,
  published boolean,
  in_stock boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  q text := btrim(coalesce(p_query, ''));
  normalized text;
  safe text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF length(q) < 1 THEN
    RAISE EXCEPTION 'Query is required';
  END IF;
  normalized := public.normalize_product_barcode(q);
  safe := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    p.price,
    p.image_url,
    p.barcode,
    p.barcode_format,
    p.seller_id,
    va.business_name,
    p.published,
    p.in_stock,
    p.created_at
  FROM public.products p
  LEFT JOIN LATERAL (
    SELECT a.business_name
    FROM public.vendor_applications a
    WHERE a.user_id = p.seller_id AND a.status = 'approved'
    ORDER BY a.created_at DESC NULLS LAST
    LIMIT 1
  ) va ON true
  WHERE
    (normalized IS NOT NULL AND p.barcode = normalized)
    OR p.name ILIKE '%' || safe || '%' ESCAPE '\'
    OR p.id::text ILIKE safe || '%' ESCAPE '\'
  ORDER BY
    CASE WHEN normalized IS NOT NULL AND p.barcode = normalized THEN 0 ELSE 1 END,
    p.created_at DESC
  LIMIT 50;
END;
$$;

-- ---------------------------------------------------------------- 5. grants
REVOKE ALL ON FUNCTION public.gs1_check_digit(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.normalize_product_barcode(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.parse_product_barcode(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.generate_internal_product_barcode() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.product_barcode_apply() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_generate_product_barcode(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_search_products(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.gs1_check_digit(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_product_barcode(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.parse_product_barcode(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_internal_product_barcode() TO authenticated;
GRANT EXECUTE ON FUNCTION public.seller_generate_product_barcode(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_search_products(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.product_barcode_apply() TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.gs1_check_digit(text) TO service_role;
    GRANT EXECUTE ON FUNCTION public.normalize_product_barcode(text) TO service_role;
    GRANT EXECUTE ON FUNCTION public.parse_product_barcode(text) TO service_role;
    GRANT EXECUTE ON FUNCTION public.generate_internal_product_barcode() TO service_role;
    GRANT EXECUTE ON FUNCTION public.seller_generate_product_barcode(uuid) TO service_role;
    GRANT EXECUTE ON FUNCTION public.admin_search_products(text) TO service_role;
    GRANT EXECUTE ON FUNCTION public.product_barcode_apply() TO service_role;
  END IF;
END $$;
