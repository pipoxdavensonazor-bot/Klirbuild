/*
  Rollback KLI-10 — code-barres produit.
  Inverse de 20261205040000_product_barcodes.sql.
  Ne touche pas aux autres colonnes ni aux 12 produits seed.
*/

DROP TRIGGER IF EXISTS trg_product_barcode_apply ON public.products;

DROP FUNCTION IF EXISTS public.admin_search_products(text);
DROP FUNCTION IF EXISTS public.seller_generate_product_barcode(uuid);
DROP FUNCTION IF EXISTS public.product_barcode_apply();
DROP FUNCTION IF EXISTS public.generate_internal_product_barcode();
DROP FUNCTION IF EXISTS public.parse_product_barcode(text);
DROP FUNCTION IF EXISTS public.normalize_product_barcode(text);
DROP FUNCTION IF EXISTS public.gs1_check_digit(text);

DROP INDEX IF EXISTS public.products_barcode_idx;
DROP INDEX IF EXISTS public.products_internal_barcode_uniq;
DROP INDEX IF EXISTS public.products_seller_barcode_uniq;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_barcode_format_check;
ALTER TABLE public.products DROP COLUMN IF EXISTS barcode_format;
ALTER TABLE public.products DROP COLUMN IF EXISTS barcode;
