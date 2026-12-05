-- Tests KLI-10 : à exécuter APRÈS la migration, dans BEGIN … ROLLBACK (rien n’est conservé).
-- Ex. : { echo "BEGIN;"; cat migrations/20261205040000_product_barcodes.sql tests/20261205040000_product_barcodes.test.sql; echo "ROLLBACK;"; } | API Management /database/query

-- ===== fixtures (postgres)
CREATE TEMP TABLE t(n serial, name text, ok boolean, detail text);
GRANT ALL ON t TO PUBLIC; GRANT ALL ON SEQUENCE t_n_seq TO PUBLIC;
CREATE TEMP TABLE ids(k text primary key, v uuid); GRANT ALL ON ids TO PUBLIC;
INSERT INTO ids VALUES
  ('S', gen_random_uuid()),
  ('S2', gen_random_uuid()),
  ('A', gen_random_uuid()),
  ('Z', gen_random_uuid());
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role, instance_id)
SELECT v, lower(k)||'-kli10test@example.invalid', now(), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'
FROM ids;
INSERT INTO public.profiles(id, is_admin)
SELECT v, k='A' FROM ids
ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin;
INSERT INTO public.vendor_applications(user_id,status,business_name,owner_name,business_category,id_front_url,selfie_url,address_proof_url)
SELECT v, 'approved', 'Boutique '||k, 'Test', 'other', 'x', 'x', 'x'
FROM ids WHERE k IN ('S','S2');

CREATE OR REPLACE FUNCTION pg_temp.as_user(k text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub',(SELECT v FROM ids WHERE ids.k=as_user.k),'role','authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', (SELECT v FROM ids WHERE ids.k=as_user.k)::text, true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_err(name text, sql text, pat text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; INSERT INTO t(name,ok,detail) VALUES (name,false,'no error');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t(name,ok,detail) VALUES (name, SQLERRM ~* pat, SQLERRM); END;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(name text, cond boolean, detail text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t(name,ok,detail) VALUES (name, coalesce(cond,false), detail); $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;

-- ===== parsing (rôle postgres)
SELECT pg_temp.check('check digit UPC-A', public.gs1_check_digit('03600029145')=2);
SELECT pg_temp.check('check digit EAN-8', public.gs1_check_digit('9638507')=4);
SELECT pg_temp.check('check digit EAN-13', public.gs1_check_digit('978020137962')=4);
SELECT pg_temp.check('normalize espaces', public.normalize_product_barcode('  5901 2341-23457 ')='5901234123457');
SELECT pg_temp.check('normalize Code128', public.normalize_product_barcode('klmab12cd34')='KLMAB12CD34');
SELECT pg_temp.check('parse EAN-13', (SELECT format='EAN-13' AND value='9780201379624' FROM public.parse_product_barcode('9780201379624')));
SELECT pg_temp.check('parse EAN-8', (SELECT format='EAN-8' AND value='96385074' FROM public.parse_product_barcode('9638 5074')));
SELECT pg_temp.check('parse UPC-A', (SELECT format='UPC-A' AND value='036000291452' FROM public.parse_product_barcode('036000291452')));
SELECT pg_temp.check('parse Code128 interne', (SELECT format='CODE128' AND value='KLM0123456789' FROM public.parse_product_barcode('klm0123456789')));
SELECT pg_temp.expect_err('EAN-13 check invalide', $q$SELECT public.parse_product_barcode('9780201379625')$q$, 'EAN-13 check digit');
SELECT pg_temp.expect_err('chiffres trop courts', $q$SELECT public.parse_product_barcode('1234567')$q$, 'numeric codes must be');
SELECT pg_temp.expect_err('Code128 illégal', $q$SELECT public.parse_product_barcode('ABC*DEF')$q$, 'Code128');

SELECT pg_temp.check(
  'seeds existants restent sans code',
  NOT EXISTS (SELECT 1 FROM public.products WHERE seller_id IS NULL AND barcode IS NOT NULL)
);

INSERT INTO public.products(id,name,description,price,image_url,seller_id,published)
VALUES ('11111111-0010-0000-0000-000000000099','KLI10 seed','t',1,'x',NULL,false);
SELECT pg_temp.check('insert seed sans vendeur : barcode null', (SELECT barcode IS NULL AND barcode_format IS NULL FROM public.products WHERE id='11111111-0010-0000-0000-000000000099'));

-- ===== scénarios authentifiés
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('S');

INSERT INTO public.products(id,name,description,price,image_url,seller_id,published)
VALUES ('11111111-0010-0000-0000-000000000001','KLI10 auto','Produit test auto',10,'x',(SELECT v FROM ids WHERE k='S'),false);
SELECT pg_temp.check(
  'INSERT vide génère KLM Code128',
  (SELECT barcode ~ '^KLM[0-9A-F]{10}$' AND barcode_format='CODE128' FROM public.products WHERE id='11111111-0010-0000-0000-000000000001')
);

INSERT INTO public.products(id,name,description,price,image_url,seller_id,published,barcode)
VALUES ('11111111-0010-0000-0000-000000000002','KLI10 ean','Produit test ean',20,'x',(SELECT v FROM ids WHERE k='S'),false,'978 0201-379624');
SELECT pg_temp.check(
  'INSERT EAN-13 normalisé',
  (SELECT barcode='9780201379624' AND barcode_format='EAN-13' FROM public.products WHERE id='11111111-0010-0000-0000-000000000002')
);

SELECT pg_temp.expect_err(
  'EAN-13 invalide refusé à l''insert',
  format($q$INSERT INTO public.products(id,name,description,price,image_url,seller_id,published,barcode)
     VALUES ('11111111-0010-0000-0000-000000000003','bad','t',1,'x',%L,false,'9780201379625')$q$, (SELECT v FROM ids WHERE k='S')),
  'EAN-13 check digit'
);

SELECT pg_temp.expect_err(
  'même EAN chez le même vendeur refusé',
  format($q$INSERT INTO public.products(id,name,description,price,image_url,seller_id,published,barcode)
     VALUES ('11111111-0010-0000-0000-000000000004','dup','t',1,'x',%L,false,'9780201379624')$q$, (SELECT v FROM ids WHERE k='S')),
  'products_seller_barcode_uniq|duplicate key'
);

-- Produit existant sans code (UPDATE sans toucher barcode : le trigger OF barcode ne doit pas générer)
INSERT INTO public.products(id,name,description,price,image_url,seller_id,published,barcode)
VALUES ('11111111-0010-0000-0000-000000000005','KLI10 ancien','Produit déjà en ligne',15,'x',(SELECT v FROM ids WHERE k='S'),false,NULL);
-- The INSERT trigger WILL generate because seller_id is set. To simulate an existing
-- pre-migration row we clear the barcode as postgres after insert.
RESET ROLE;
UPDATE public.products SET barcode = NULL WHERE id='11111111-0010-0000-0000-000000000005';
SELECT pg_temp.check('produit existant remis sans code', (SELECT barcode IS NULL AND barcode_format IS NULL FROM public.products WHERE id='11111111-0010-0000-0000-000000000005'));

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('S');
UPDATE public.products SET description = 'Produit déjà en ligne (maj)' WHERE id='11111111-0010-0000-0000-000000000005';
SELECT pg_temp.check('UPDATE hors barcode ne génère pas', (SELECT barcode IS NULL FROM public.products WHERE id='11111111-0010-0000-0000-000000000005'));

SELECT pg_temp.check(
  'generate sur existant',
  public.seller_generate_product_barcode('11111111-0010-0000-0000-000000000005') ~ '^KLM[0-9A-F]{10}$'
);
SELECT pg_temp.check(
  'code persisté après generate',
  (SELECT barcode ~ '^KLM[0-9A-F]{10}$' AND barcode_format='CODE128' FROM public.products WHERE id='11111111-0010-0000-0000-000000000005')
);
SELECT pg_temp.expect_err(
  'generate refuse un produit déjà codé',
  $q$SELECT public.seller_generate_product_barcode('11111111-0010-0000-0000-000000000005')$q$,
  'already has a barcode'
);

SELECT pg_temp.as_user('S2');
INSERT INTO public.products(id,name,description,price,image_url,seller_id,published,barcode)
VALUES ('11111111-0010-0000-0000-000000000006','KLI10 ean S2','t',20,'x',(SELECT v FROM ids WHERE k='S2'),false,'9780201379624');
SELECT pg_temp.check(
  'même EAN chez un autre vendeur accepté',
  (SELECT barcode='9780201379624' FROM public.products WHERE id='11111111-0010-0000-0000-000000000006')
);

SELECT pg_temp.expect_err(
  'S2 ne génère pas sur le produit de S',
  $q$SELECT public.seller_generate_product_barcode('11111111-0010-0000-0000-000000000001')$q$,
  'Forbidden|already has'
);
-- 000001 already has a barcode, so the error might be "already has". Use a product of S without code.
RESET ROLE;
INSERT INTO public.products(id,name,description,price,image_url,seller_id,published)
VALUES ('11111111-0010-0000-0000-000000000007','KLI10 privé S','t',8,'x',(SELECT v FROM ids WHERE k='S'),false);
UPDATE public.products SET barcode = NULL WHERE id='11111111-0010-0000-0000-000000000007';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('S2');
SELECT pg_temp.expect_err(
  'S2 ne génère pas sur un produit de S sans code',
  $q$SELECT public.seller_generate_product_barcode('11111111-0010-0000-0000-000000000007')$q$,
  'Forbidden'
);
SELECT pg_temp.as_user('Z');
SELECT pg_temp.expect_err(
  'non-vendeur ne génère pas',
  $q$SELECT public.seller_generate_product_barcode('11111111-0010-0000-0000-000000000007')$q$,
  'Forbidden'
);
SELECT pg_temp.expect_err(
  'non-admin ne cherche pas',
  $q$SELECT * FROM public.admin_search_products('KLI10')$q$,
  'Forbidden'
);

SELECT pg_temp.expect_err(
  'generate refusé sur un seed',
  $q$SELECT public.seller_generate_product_barcode('11111111-0010-0000-0000-000000000099')$q$,
  'Seed products'
);

SELECT pg_temp.as_user('A');
SELECT pg_temp.check(
  'admin peut générer sur le produit sans code',
  public.seller_generate_product_barcode('11111111-0010-0000-0000-000000000007') ~ '^KLM[0-9A-F]{10}$'
);
SELECT pg_temp.check(
  'admin trouve par EAN normalisé',
  (SELECT count(*)>=2 AND bool_or(id='11111111-0010-0000-0000-000000000002')
     FROM public.admin_search_products('978 0201-379624'))
);
SELECT pg_temp.check(
  'admin trouve par nom',
  (SELECT count(*)>=1 AND bool_or(id='11111111-0010-0000-0000-000000000001')
     FROM public.admin_search_products('KLI10 auto'))
);
SELECT pg_temp.check(
  'recherche admin : seed sans code n''est pas indexé par inventaire (visible par nom seulement)',
  (SELECT barcode IS NULL FROM public.admin_search_products('KLI10 seed') WHERE id='11111111-0010-0000-0000-000000000099')
);

RESET ROLE;
SELECT pg_temp.check(
  'aucun backfill des seeds réels',
  NOT EXISTS (
    SELECT 1 FROM public.products
    WHERE seller_id IS NULL
      AND id <> '11111111-0010-0000-0000-000000000099'
      AND barcode IS NOT NULL
  )
);

SELECT n, name, ok, detail FROM t ORDER BY n;
