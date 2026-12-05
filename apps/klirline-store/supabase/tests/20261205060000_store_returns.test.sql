-- Tests KLI-11 : à exécuter APRÈS la migration, dans BEGIN … ROLLBACK (rien n'est conservé).
-- Ex. : { echo "BEGIN;"; cat migrations/20261205060000_store_returns.sql tests/20261205060000_store_returns.test.sql; echo "ROLLBACK;"; } | API Management /database/query

-- ===== fixtures (postgres)
CREATE TEMP TABLE t(n serial, name text, ok boolean, detail text);
GRANT ALL ON t TO PUBLIC; GRANT ALL ON SEQUENCE t_n_seq TO PUBLIC;
CREATE TEMP TABLE ids(k text primary key, v uuid); GRANT ALL ON ids TO PUBLIC;
INSERT INTO ids VALUES ('S',gen_random_uuid()),('S2',gen_random_uuid()),('Z',gen_random_uuid()),('Y',gen_random_uuid()),
  ('A',gen_random_uuid()),('C',gen_random_uuid()),('X',gen_random_uuid());
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role, instance_id)
SELECT v, lower(k)||'-kli11test@example.invalid', now(), 'authenticated','authenticated','00000000-0000-0000-0000-000000000000' FROM ids;
INSERT INTO public.profiles(id, is_admin) SELECT v, k='A' FROM ids ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin;
INSERT INTO public.vendor_applications(user_id,status,business_name,owner_name,business_category,id_front_url,selfie_url,address_proof_url)
SELECT v,'approved','Boutique '||k,'Test','other','x','x','x' FROM ids WHERE k IN ('S','S2');
INSERT INTO public.seller_couriers(seller_id, courier_id, email, status, accepted_at)
VALUES ((SELECT v FROM ids WHERE k='S'), (SELECT v FROM ids WHERE k='C'), 'c-kli11test@example.invalid', 'active', now());
INSERT INTO public.products(id,name,description,price,image_url,seller_id,published) VALUES
 ('11111111-0000-0000-0000-0000000000a1','KLI11 P1','t',100,'x',(SELECT v FROM ids WHERE k='S'),false),
 ('11111111-0000-0000-0000-0000000000a2','KLI11 P2','t',50,'x',(SELECT v FROM ids WHERE k='S2'),false);
-- O1 hpay livrée J-2 · O2 en attente · O3 stripe livrée J-8 · O4 cash livrée · O5 hpay déjà versée · O6 multi-vendeurs · O7 stripe livrée J-1
INSERT INTO public.orders(id,user_id,total,status,payment_method,shipping_full_name,shipping_phone,shipping_street,shipping_city,stripe_payment_intent_id) VALUES
 ('22222222-0000-0000-0000-0000000000b1',(SELECT v FROM ids WHERE k='Z'),200,'completed','hpay','Client Z','+50900000011','Rue 1','Delmas',null),
 ('22222222-0000-0000-0000-0000000000b2',(SELECT v FROM ids WHERE k='Z'),100,'pending','stripe','Client Z',null,null,'PV',null),
 ('22222222-0000-0000-0000-0000000000b3',(SELECT v FROM ids WHERE k='Z'),100,'completed','stripe','Client Z',null,null,'PV','pi_test_kli11_old'),
 ('22222222-0000-0000-0000-0000000000b4',(SELECT v FROM ids WHERE k='Z'),100,'completed','cash','Client Z','+50900000011','Rue 4','Delmas',null),
 ('22222222-0000-0000-0000-0000000000b5',(SELECT v FROM ids WHERE k='Z'),100,'completed','hpay','Client Z',null,null,'PV',null),
 ('22222222-0000-0000-0000-0000000000b6',(SELECT v FROM ids WHERE k='Z'),150,'completed','hpay','Client Z',null,null,'PV',null),
 ('22222222-0000-0000-0000-0000000000b7',(SELECT v FROM ids WHERE k='Z'),200,'completed','stripe','Client Z',null,null,'PV','pi_test_kli11');
INSERT INTO public.order_items(id,order_id,product_id,quantity,price) VALUES
 ('33333333-0000-0000-0000-0000000000c1','22222222-0000-0000-0000-0000000000b1','11111111-0000-0000-0000-0000000000a1',2,100),
 ('33333333-0000-0000-0000-0000000000c2','22222222-0000-0000-0000-0000000000b2','11111111-0000-0000-0000-0000000000a1',1,100),
 ('33333333-0000-0000-0000-0000000000c3','22222222-0000-0000-0000-0000000000b3','11111111-0000-0000-0000-0000000000a1',1,100),
 ('33333333-0000-0000-0000-0000000000c4','22222222-0000-0000-0000-0000000000b4','11111111-0000-0000-0000-0000000000a1',1,100),
 ('33333333-0000-0000-0000-0000000000c5','22222222-0000-0000-0000-0000000000b5','11111111-0000-0000-0000-0000000000a1',1,100),
 ('33333333-0000-0000-0000-0000000000c6','22222222-0000-0000-0000-0000000000b6','11111111-0000-0000-0000-0000000000a1',1,100),
 ('33333333-0000-0000-0000-0000000000c7','22222222-0000-0000-0000-0000000000b6','11111111-0000-0000-0000-0000000000a2',1,50),
 ('33333333-0000-0000-0000-0000000000c8','22222222-0000-0000-0000-0000000000b7','11111111-0000-0000-0000-0000000000a1',2,100);
INSERT INTO public.order_fulfillments(id,order_id,seller_id,status,gross_amount,commission_rate,commission_amount,net_amount,payout_provider,delivered_at,
  payout_reference,payout_attempted_at,commission_settled_at) VALUES
 ('44444444-0000-0000-0000-0000000000f1','22222222-0000-0000-0000-0000000000b1',(SELECT v FROM ids WHERE k='S'),'payout_ready',200,0.08,16,184,'hpay',now()-interval '2 days',null,null,null),
 ('44444444-0000-0000-0000-0000000000f3','22222222-0000-0000-0000-0000000000b3',(SELECT v FROM ids WHERE k='S'),'payout_ready',100,0.08,8,92,'stripe',now()-interval '8 days',null,null,null),
 ('44444444-0000-0000-0000-0000000000f4','22222222-0000-0000-0000-0000000000b4',(SELECT v FROM ids WHERE k='S'),'payout_ready',100,0.08,8,0,'cash',now()-interval '1 day',null,null,now()),
 ('44444444-0000-0000-0000-0000000000f5','22222222-0000-0000-0000-0000000000b5',(SELECT v FROM ids WHERE k='S'),'paid_out',100,0.08,8,92,'manual_admin',now()-interval '3 days','manual:test',now(),null),
 ('44444444-0000-0000-0000-0000000000f6','22222222-0000-0000-0000-0000000000b6',(SELECT v FROM ids WHERE k='S'),'paid',100,0.08,8,92,'hpay',null,null,null,null),
 ('44444444-0000-0000-0000-0000000000f7','22222222-0000-0000-0000-0000000000b7',(SELECT v FROM ids WHERE k='S'),'paid',200,0.08,16,184,'stripe',now()-interval '1 day',null,null,null);
INSERT INTO storage.objects(bucket_id,name,owner) VALUES
 ('return-photos',(SELECT v FROM ids WHERE k='Z')||'/return-1.jpg',(SELECT v FROM ids WHERE k='Z')),
 ('return-photos',(SELECT v FROM ids WHERE k='Z')||'/return-2.jpg',(SELECT v FROM ids WHERE k='Z')),
 ('return-photos',(SELECT v FROM ids WHERE k='Y')||'/return-y.jpg',(SELECT v FROM ids WHERE k='Y')),
 ('delivery-proofs',(SELECT v FROM ids WHERE k='C')||'/signature-ret.png',(SELECT v FROM ids WHERE k='C')),
 ('delivery-proofs',(SELECT v FROM ids WHERE k='Z')||'/signature-z.png',(SELECT v FROM ids WHERE k='Z'));

CREATE OR REPLACE FUNCTION pg_temp.as_user(k text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub',(SELECT v FROM ids WHERE ids.k=as_user.k),'role','authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', (SELECT v FROM ids WHERE ids.k=as_user.k)::text, true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_service() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role','service_role')::text, true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_err(name text, sql text, pat text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; INSERT INTO t(name,ok,detail) VALUES (name,false,'no error');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t(name,ok,detail) VALUES (name, SQLERRM ~* pat, SQLERRM); END;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(name text, cond boolean, detail text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t(name,ok,detail) VALUES (name, coalesce(cond,false), detail); $$;
CREATE OR REPLACE FUNCTION pg_temp.photos(k text) RETURNS text[] LANGUAGE sql AS $$
  SELECT ARRAY[(SELECT v FROM ids WHERE ids.k=photos.k)||'/return-1.jpg'] $$;
CREATE OR REPLACE FUNCTION pg_temp.create_sql(o text, oi text, qty int, method text, photo text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.buyer_create_return(%L, %L::jsonb, %L, %L, %L::text[], %L)',
    o, json_build_array(json_build_object('order_item_id', oi, 'quantity', qty))::text, 'defective',
    'Produit arrivé cassé, ne fonctionne pas.',
    COALESCE(photo, ARRAY[(SELECT v FROM ids WHERE k='Z')||'/return-1.jpg']::text), method) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;
CREATE TEMP TABLE rid(k text primary key, v uuid, rma text); GRANT ALL ON rid TO PUBLIC;

-- ===== 1. création (acheteur)
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('Z');
SELECT pg_temp.expect_err('commande non payée refusée', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b2','33333333-0000-0000-0000-0000000000c2',1,'taxi'), 'not paid');
SELECT pg_temp.expect_err('photo d''un autre utilisateur refusée', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b1','33333333-0000-0000-0000-0000000000c1',1,'taxi', ARRAY[(SELECT v FROM ids WHERE k='Y')||'/return-y.jpg']::text), 'Invalid photo');
SELECT pg_temp.expect_err('photo inexistante refusée', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b1','33333333-0000-0000-0000-0000000000c1',1,'taxi', ARRAY[(SELECT v FROM ids WHERE k='Z')||'/nope.jpg']::text), 'Invalid photo');
SELECT pg_temp.expect_err('sans photo refusé', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b1','33333333-0000-0000-0000-0000000000c1',1,'taxi', '{}'), '1 and 5 photos');
SELECT pg_temp.expect_err('quantité > commandée refusée', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b1','33333333-0000-0000-0000-0000000000c1',3,'taxi'), 'Quantity not returnable');
SELECT pg_temp.expect_err('délai 7 j dépassé (livrée il y a 8 j)', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b3','33333333-0000-0000-0000-0000000000c3',1,'taxi'), 'window expired');
SELECT pg_temp.expect_err('mode de retour invalide', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b1','33333333-0000-0000-0000-0000000000c1',1,'drone'), 'Invalid return method');
SELECT pg_temp.expect_err('multi-vendeurs dans une demande refusé', format('SELECT public.buyer_create_return(%L, %L::jsonb, %L, %L, %L::text[], %L)',
  '22222222-0000-0000-0000-0000000000b6', '[{"order_item_id":"33333333-0000-0000-0000-0000000000c6","quantity":1},{"order_item_id":"33333333-0000-0000-0000-0000000000c7","quantity":1}]',
  'other', 'Je ne veux plus ces deux produits.', ARRAY[(SELECT v FROM ids WHERE k='Z')||'/return-1.jpg']::text, 'taxi'), 'single seller');
INSERT INTO rid SELECT 'R1', id, rma FROM public.buyer_create_return('22222222-0000-0000-0000-0000000000b1',
  '[{"order_item_id":"33333333-0000-0000-0000-0000000000c1","quantity":1}]', 'not_satisfied', '  Pas à la hauteur de la description.  ',
  ARRAY[(SELECT v FROM ids WHERE k='Z')||'/return-1.jpg',(SELECT v FROM ids WHERE k='Z')||'/return-2.jpg'], 'taxi');
SELECT pg_temp.check('R1 créé : RMA RET-XXXXXX, requested, 100 HTG, 2 photos', (SELECT rma ~ '^RET-[A-HJ-NP-Z2-9]{6}$' AND status='requested' AND items_amount=100
  AND cardinality(photo_paths)=2 AND description='Pas à la hauteur de la description.' FROM public.return_requests WHERE id=(SELECT v FROM rid WHERE k='R1')));
SELECT pg_temp.expect_err('quantité déjà en retour refusée', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b1','33333333-0000-0000-0000-0000000000c1',2,'taxi'), 'max 1');
SELECT pg_temp.as_user('Y');
SELECT pg_temp.expect_err('autre acheteur : commande introuvable', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b1','33333333-0000-0000-0000-0000000000c1',1,'taxi'), 'Order not found');

-- ===== 2. RLS lecture / écriture
SELECT pg_temp.check('Y ne voit aucun retour', (SELECT count(*)=0 FROM public.return_requests));
SELECT pg_temp.check('Y ne voit aucun journal', (SELECT count(*)=0 FROM public.return_events));
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('Z voit son retour + articles + journal', (SELECT count(*)=1 FROM public.return_requests) AND (SELECT count(*)=1 FROM public.return_request_items) AND (SELECT count(*)=1 FROM public.return_events));
SELECT pg_temp.expect_err('Z ne peut pas modifier le statut directement', format('UPDATE public.return_requests SET status=%L WHERE id=%L','refunded',(SELECT v FROM rid WHERE k='R1')), 'permission denied');
SELECT pg_temp.expect_err('Z ne peut pas insérer directement', format('INSERT INTO public.return_events(return_id,action,actor_role) VALUES (%L,%L,%L)',(SELECT v FROM rid WHERE k='R1'),'refunded','admin'), 'permission denied');
SELECT pg_temp.expect_err('Z ne peut pas modifier les réglages', 'UPDATE public.return_settings SET window_days=90', 'permission denied');
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('vendeur S voit le retour de sa boutique', (SELECT count(*)=1 FROM public.return_requests) AND (SELECT count(*)=1 FROM public.return_request_items));
SELECT pg_temp.check('vendeur S lit la photo du retour', (SELECT count(*)=2 FROM storage.objects WHERE bucket_id='return-photos'));
SELECT pg_temp.as_user('S2');
SELECT pg_temp.check('autre vendeur S2 ne voit rien', (SELECT count(*)=0 FROM public.return_requests) AND (SELECT count(*)=0 FROM public.return_request_items));
SELECT pg_temp.check('S2 ne lit pas les photos', (SELECT count(*)=0 FROM storage.objects WHERE bucket_id='return-photos'));
SELECT pg_temp.as_user('Y');
SELECT pg_temp.check('Y ne lit que sa photo', (SELECT count(*)=1 FROM storage.objects WHERE bucket_id='return-photos'));
SELECT pg_temp.expect_err('Y ne peut pas déposer dans le dossier de Z', format($q$INSERT INTO storage.objects(bucket_id,name,owner) VALUES ('return-photos', %L, %L)$q$,(SELECT v FROM ids WHERE k='Z')||'/evil.jpg',(SELECT v FROM ids WHERE k='Y')), 'row-level security');
SELECT pg_temp.as_user('A');
SELECT pg_temp.check('admin voit tout', (SELECT count(*)>=1 FROM public.return_requests WHERE id=(SELECT v FROM rid WHERE k='R1')));
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.expect_err('anon : lecture refusée', 'SELECT count(*) FROM public.return_requests', 'permission denied');
SELECT pg_temp.expect_err('anon : création refusée', pg_temp.create_sql('22222222-0000-0000-0000-0000000000b1','33333333-0000-0000-0000-0000000000c1',1,'taxi'), 'permission denied');
RESET ROLE;

-- ===== 3. remboursement impossible avant received ; décision
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('A');
SELECT pg_temp.expect_err('admin : remboursement avant réception refusé', format('SELECT public.admin_record_return_refund(%L, 50, %L, null, %L)',(SELECT v FROM rid WHERE k='R1'),'manual_cash','Remis en main propre'), 'only after the product is received');
SELECT pg_temp.as_user('S');
SELECT pg_temp.expect_err('vendeur : proposition avant réception refusée', format('SELECT public.seller_request_return_refund(%L, 50)',(SELECT v FROM rid WHERE k='R1')), 'only after the product is received');
SELECT pg_temp.as_user('Z');
SELECT pg_temp.expect_err('ticket avant approbation refusé', format('SELECT public.return_ticket(%L)',(SELECT v FROM rid WHERE k='R1')), 'once the return is approved');
SELECT pg_temp.expect_err('acheteur ne peut pas approuver', format('SELECT public.return_decide(%L, true)',(SELECT v FROM rid WHERE k='R1')), 'not found');
SELECT pg_temp.as_user('S2');
SELECT pg_temp.expect_err('autre vendeur ne peut pas approuver', format('SELECT public.return_decide(%L, true)',(SELECT v FROM rid WHERE k='R1')), 'not found');
SELECT pg_temp.as_user('S');
SELECT pg_temp.expect_err('refus sans motif refusé', format('SELECT public.return_decide(%L, false, %L)',(SELECT v FROM rid WHERE k='R1'),'non'), 'reason');
SELECT pg_temp.check('réglages par défaut : 7 jours, destination vendeur, bureau vide', (SELECT window_days=7 AND default_destination='seller' AND office_address IS NULL FROM public.return_settings));
SELECT pg_temp.expect_err('vendeur sans point de retrait : approbation refusée (message clair)', format('SELECT public.return_decide(%L, true)',(SELECT v FROM rid WHERE k='R1')), 'Seller pickup point missing');
SELECT pg_temp.expect_err('destination bureau sans adresse de bureau refusée', format('SELECT public.return_decide(%L, true, null, %L)',(SELECT v FROM rid WHERE k='R1'),'klirline'), 'office address not configured');
SELECT pg_temp.expect_err('vendeur ne peut pas changer les réglages', 'SELECT public.admin_set_return_settings(14, ''klirline'', null, ''Rue X'')', 'Admin only');
SELECT pg_temp.as_user('A');
SELECT pg_temp.check('admin pose l''adresse du bureau', (SELECT office_address='12 rue Test' AND window_days=7 FROM public.admin_set_return_settings(7,'seller','Bureau Klirline','12 rue Test','Pétion-Ville','+50900000000','Lun-Ven 9h-17h')));
SELECT pg_temp.expect_err('défaut vendeur : toujours refusé sans point de retrait (pas de repli bureau)', format('SELECT public.return_decide(%L, true)',(SELECT v FROM rid WHERE k='R1')), 'Seller pickup point missing');
SELECT pg_temp.as_user('S');
SELECT pg_temp.expect_err('vendeur : idem', format('SELECT public.return_decide(%L, true)',(SELECT v FROM rid WHERE k='R1')), 'Seller pickup point missing');
SELECT pg_temp.check('approbation vers le bureau Klirline (choix explicite)', (SELECT status='approved' AND destination='klirline' AND return_address LIKE '12 rue Test%' AND decided_by=(SELECT v FROM ids WHERE k='S') FROM public.return_decide((SELECT v FROM rid WHERE k='R1'), true, null, 'klirline')));
SELECT pg_temp.expect_err('double décision refusée', format('SELECT public.return_decide(%L, false, %L)',(SELECT v FROM rid WHERE k='R1'),'trop tard'), 'already decided');

-- ===== 4. ticket + envoi taxi
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('ticket généré (RMA, adresse, articles)', (SELECT t->>'rma'=(SELECT rma FROM rid WHERE k='R1') AND (t->>'ticket_count')::int=1 AND t->>'address' LIKE '12 rue Test%' AND jsonb_array_length(t->'items')=1 FROM public.return_ticket((SELECT v FROM rid WHERE k='R1')) t));
SELECT pg_temp.check('ticket régénéré', (SELECT (t->>'ticket_count')::int=2 FROM public.return_ticket((SELECT v FROM rid WHERE k='R1')) t));
SELECT pg_temp.as_user('Y');
SELECT pg_temp.expect_err('Y ne peut pas générer le ticket', format('SELECT public.return_ticket(%L)',(SELECT v FROM rid WHERE k='R1')), 'not found');
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('envoi par taxi : in_transit + détails filtrés', (SELECT status='in_transit' AND shipping_details->>'taxi_driver'='Jean' AND NOT shipping_details ? 'evil' AND shipped_at IS NOT NULL
  FROM public.buyer_mark_return_sent((SELECT v FROM rid WHERE k='R1'), '{"taxi_driver":" Jean ","taxi_phone":"+509 1","evil":"x"}')));
SELECT pg_temp.expect_err('annulation après envoi refusée', format('SELECT public.buyer_cancel_return(%L)',(SELECT v FROM rid WHERE k='R1')), 'Cannot cancel');

-- ===== 5. retour par livreur (KLI-9) sur commande Cash
INSERT INTO rid SELECT 'R2', id, rma FROM public.buyer_create_return('22222222-0000-0000-0000-0000000000b4',
  '[{"order_item_id":"33333333-0000-0000-0000-0000000000c4","quantity":1}]', 'defective', 'Ne s''allume pas du tout.', pg_temp.photos('Z'), 'courier');
RESET ROLE;
INSERT INTO public.seller_pickup_points(seller_id,address,city,department,instructions) VALUES ((SELECT v FROM ids WHERE k='S'),'5 rue Vendeur','Delmas','Ouest','Sonner');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('R2 approuvé : adresse du vendeur', (SELECT destination='seller' AND return_address LIKE '5 rue Vendeur%' AND return_address_label='Boutique S' FROM public.return_decide((SELECT v FROM rid WHERE k='R2'), true)));
SELECT pg_temp.expect_err('assigner un non-livreur refusé', format('SELECT public.return_assign_courier(%L,%L)',(SELECT v FROM rid WHERE k='R2'),(SELECT v FROM ids WHERE k='X')), 'not an active courier');
SELECT pg_temp.expect_err('assigner un livreur sur un retour taxi refusé', format('SELECT public.return_assign_courier(%L,%L)',(SELECT v FROM rid WHERE k='R1'),(SELECT v FROM ids WHERE k='C')), 'not a courier return');
SELECT pg_temp.check('livreur C assigné', (SELECT courier_id=(SELECT v FROM ids WHERE k='C') FROM public.return_assign_courier((SELECT v FROM rid WHERE k='R2'),(SELECT v FROM ids WHERE k='C'))));
SELECT pg_temp.as_user('Z');
SELECT pg_temp.expect_err('acheteur ne marque pas envoyé un retour livreur', format('SELECT public.buyer_mark_return_sent(%L)',(SELECT v FROM rid WHERE k='R2')), 'marked sent by the courier');
SELECT pg_temp.check('acheteur : aucune collecte livreur', (SELECT count(*)=0 FROM public.get_courier_returns()));
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('livreur voit la collecte (adresse client + destination)', (SELECT count(*)=1 AND bool_and(pickup_street='Rue 4' AND destination_address LIKE '5 rue Vendeur%') FROM public.get_courier_returns()));
SELECT pg_temp.check('livreur ne lit pas la table des retours', (SELECT count(*)=0 FROM public.return_requests));
SELECT pg_temp.expect_err('signature d''un autre dossier refusée', format('SELECT public.courier_confirm_return_pickup(%L,%L,%L)',(SELECT v FROM rid WHERE k='R2'),(SELECT v FROM ids WHERE k='Z')||'/signature-z.png','Client Z'), 'Signature file missing');
SELECT pg_temp.check('collecte signée : in_transit', (SELECT status='in_transit' AND picked_up_at IS NOT NULL AND pickup_signed_name='Client Z' FROM public.courier_confirm_return_pickup((SELECT v FROM rid WHERE k='R2'),(SELECT v FROM ids WHERE k='C')||'/signature-ret.png','Client Z')));
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('vendeur lit la signature de collecte', (SELECT count(*)=1 FROM storage.objects WHERE bucket_id='delivery-proofs' AND name=(SELECT v FROM ids WHERE k='C')||'/signature-ret.png'));
SELECT pg_temp.as_user('Y');
SELECT pg_temp.check('Y ne lit pas la signature de collecte', (SELECT count(*)=0 FROM storage.objects WHERE bucket_id='delivery-proofs' AND name=(SELECT v FROM ids WHERE k='C')||'/signature-ret.png'));

-- ===== 6. réception (scan RMA)
SELECT pg_temp.as_user('S2');
SELECT pg_temp.expect_err('autre vendeur ne peut pas réceptionner', format('SELECT public.return_confirm_received(%L,%L)',(SELECT rma FROM rid WHERE k='R1'),'as_new'), 'not found');
SELECT pg_temp.as_user('S');
SELECT pg_temp.expect_err('état abîmé sans note refusé', format('SELECT public.return_confirm_received(%L,%L)',(SELECT rma FROM rid WHERE k='R1'),'damaged'), 'note');
SELECT pg_temp.check('réception via scan (minuscules, sans tiret)', (SELECT status='received' AND received_condition='damaged' AND received_by=(SELECT v FROM ids WHERE k='S')
  FROM public.return_confirm_received(lower(replace((SELECT rma FROM rid WHERE k='R1'),'-',' ')),'damaged','Coin cabossé')));
SELECT pg_temp.expect_err('double réception refusée', format('SELECT public.return_confirm_received(%L,%L)',(SELECT rma FROM rid WHERE k='R1'),'as_new'), 'Cannot receive');

-- ===== 7. remboursement R1 (HPay, partiel, manuel)
SELECT pg_temp.check('vendeur propose 60 HTG', (SELECT refund_requested_amount=60 FROM public.seller_request_return_refund((SELECT v FROM rid WHERE k='R1'), 60, 'Coin abîmé : remboursement partiel')));
SELECT pg_temp.expect_err('vendeur ne peut pas enregistrer le remboursement', format('SELECT public.admin_record_return_refund(%L, 60, %L, null, %L)',(SELECT v FROM rid WHERE k='R1'),'manual_cash','Remis en main propre'), 'Admin only');
SELECT pg_temp.as_user('A');
SELECT pg_temp.expect_err('admin JWT : Stripe/HPay direct refusé', format('SELECT public.admin_record_return_refund(%L, 60, %L, %L, %L)',(SELECT v FROM rid WHERE k='R1'),'hpay','fake','Test note'), 'Only manual refunds');
SELECT pg_temp.expect_err('manuel sans note refusé', format('SELECT public.admin_record_return_refund(%L, 60, %L)',(SELECT v FROM rid WHERE k='R1'),'manual_transfer'), 'note');
SELECT pg_temp.expect_err('montant > articles refusé', format('SELECT public.admin_record_return_refund(%L, 150, %L, null, %L)',(SELECT v FROM rid WHERE k='R1'),'manual_transfer','Virement test'), 'Invalid refund amount');
SELECT pg_temp.check('remboursement partiel enregistré', (SELECT status='refund_partial' AND refund_amount=60 AND refund_commission_amount=4.80 AND refund_net_amount=55.20 AND NOT seller_already_paid
  FROM public.admin_record_return_refund((SELECT v FROM rid WHERE k='R1'), 60, 'manual_transfer', 'VIR-1', 'Virement MonCash au client')));
RESET ROLE;
SELECT pg_temp.check('F1 : dû vendeur et commission réduits, statut inchangé', (SELECT status='payout_ready' AND net_amount=128.80 AND commission_amount=11.20 AND refunded_gross_amount=60 AND refunded_commission_amount=4.80 AND payout_clawback_amount=0
  FROM public.order_fulfillments WHERE id='44444444-0000-0000-0000-0000000000f1'));
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('A');
SELECT pg_temp.expect_err('second remboursement du même retour refusé', format('SELECT public.admin_record_return_refund(%L, 10, %L, null, %L)',(SELECT v FROM rid WHERE k='R1'),'manual_cash','Encore un essai'), 'only after the product is received');

-- ===== 8. R2 Cash : commission déjà réglée
SELECT pg_temp.check('R2 reçu par l''admin', (SELECT status='received' FROM public.return_confirm_received((SELECT rma FROM rid WHERE k='R2'),'as_new')));
SELECT pg_temp.check('R2 remboursé en espèces (total)', (SELECT status='refunded' AND refund_method='manual_cash' FROM public.admin_record_return_refund((SELECT v FROM rid WHERE k='R2'), 100, 'manual_cash', null, 'Espèces rendues au bureau')));
RESET ROLE;
SELECT pg_temp.check('F4 cash : net 0, commission 0', (SELECT net_amount=0 AND commission_amount=0 AND status='payout_ready' FROM public.order_fulfillments WHERE id='44444444-0000-0000-0000-0000000000f4'));
SELECT pg_temp.check('alerte commission déjà réglée', (SELECT count(*)=1 FROM public.return_events WHERE return_id=(SELECT v FROM rid WHERE k='R2') AND action='commission_already_settled'));

-- ===== 9. R3 : vendeur déjà versé (paid_out)
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('Z');
INSERT INTO rid SELECT 'R3', id, rma FROM public.buyer_create_return('22222222-0000-0000-0000-0000000000b5',
  '[{"order_item_id":"33333333-0000-0000-0000-0000000000c5","quantity":1}]', 'not_as_described', 'Couleur différente de la photo.', pg_temp.photos('Z'), 'office_drop');
SELECT pg_temp.as_user('A');
SELECT pg_temp.check('admin approuve vers le bureau Klirline', (SELECT destination='klirline' FROM public.return_decide((SELECT v FROM rid WHERE k='R3'), true, 'OK', 'klirline')));
SELECT pg_temp.check('dépôt au bureau : réception directe depuis approved', (SELECT status='received' FROM public.return_confirm_received((SELECT rma FROM rid WHERE k='R3'),'opened_ok')));
SELECT pg_temp.check('remboursement : vendeur déjà versé signalé', (SELECT status='refunded' AND seller_already_paid FROM public.admin_record_return_refund((SELECT v FROM rid WHERE k='R3'), 100, 'manual_wallet', 'MC-1', 'Renvoyé sur MonCash client')));
RESET ROLE;
SELECT pg_temp.check('F5 reste paid_out, versement intact, 92 HTG à récupérer', (SELECT status='paid_out' AND net_amount=92 AND payout_clawback_amount=92 FROM public.order_fulfillments WHERE id='44444444-0000-0000-0000-0000000000f5'));
SELECT pg_temp.check('journal seller_already_paid', (SELECT count(*)=1 FROM public.return_events WHERE return_id=(SELECT v FROM rid WHERE k='R3') AND action='seller_already_paid'));
SELECT pg_temp.expect_err('garde-fou paid_out intact', 'UPDATE public.order_fulfillments SET status=''paid_out'' WHERE id=''44444444-0000-0000-0000-0000000000f1''', 'paid_out requires');

-- ===== 10. Stripe via rôle service (Edge Function return-refund) + annulation
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('Z');
INSERT INTO rid SELECT 'R4', id, rma FROM public.buyer_create_return('22222222-0000-0000-0000-0000000000b7',
  '[{"order_item_id":"33333333-0000-0000-0000-0000000000c8","quantity":1}]', 'other', 'Erreur de taille, trop petit.', pg_temp.photos('Z'), 'office_drop');
INSERT INTO rid SELECT 'R5', id, rma FROM public.buyer_create_return('22222222-0000-0000-0000-0000000000b7',
  '[{"order_item_id":"33333333-0000-0000-0000-0000000000c8","quantity":1}]', 'other', 'Le deuxième aussi finalement.', pg_temp.photos('Z'), 'office_drop');
SELECT pg_temp.check('acheteur retire R5', (SELECT status='cancelled' FROM public.buyer_cancel_return((SELECT v FROM rid WHERE k='R5'))));
SELECT pg_temp.expect_err('retirer deux fois refusé', format('SELECT public.buyer_cancel_return(%L)',(SELECT v FROM rid WHERE k='R5')), 'Cannot cancel');
SELECT pg_temp.check('quantité libérée après retrait', (SELECT status='requested' FROM public.buyer_create_return('22222222-0000-0000-0000-0000000000b7',
  '[{"order_item_id":"33333333-0000-0000-0000-0000000000c8","quantity":1}]', 'other', 'Je le renvoie quand même.', pg_temp.photos('Z'), 'office_drop')));
SELECT pg_temp.as_user('A');
SELECT pg_temp.check('R4 approuvé', (SELECT status='approved' FROM public.return_decide((SELECT v FROM rid WHERE k='R4'), true)));
SELECT pg_temp.check('R4 reçu', (SELECT status='received' FROM public.return_confirm_received((SELECT rma FROM rid WHERE k='R4'),'as_new')));
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
SELECT pg_temp.expect_err('service : méthode manuelle refusée', format('SELECT public.admin_record_return_refund(%L, 100, %L, %L, null, %L)',(SELECT v FROM rid WHERE k='R4'),'manual_cash','x',(SELECT v FROM ids WHERE k='A')), 'stripe/hpay');
SELECT pg_temp.expect_err('service : sans référence refusé', format('SELECT public.admin_record_return_refund(%L, 100, %L, null, null, %L)',(SELECT v FROM rid WHERE k='R4'),'stripe',(SELECT v FROM ids WHERE k='A')), 'stripe/hpay');
SELECT pg_temp.expect_err('service : acteur non admin refusé', format('SELECT public.admin_record_return_refund(%L, 100, %L, %L, null, %L)',(SELECT v FROM rid WHERE k='R4'),'stripe','re_x',(SELECT v FROM ids WHERE k='Z')), 'Actor must be an admin');
SELECT pg_temp.expect_err('service : HPay sur commande Stripe refusé', format('SELECT public.admin_record_return_refund(%L, 100, %L, %L, null, %L)',(SELECT v FROM rid WHERE k='R4'),'hpay','x',(SELECT v FROM ids WHERE k='A')), 'not paid with HPay');
SELECT pg_temp.check('service : remboursement Stripe enregistré', (SELECT status='refunded' AND refund_method='stripe' AND refund_reference='re_test_1' AND refunded_by=(SELECT v FROM ids WHERE k='A')
  FROM public.admin_record_return_refund((SELECT v FROM rid WHERE k='R4'), 100, 'stripe', 're_test_1', null, (SELECT v FROM ids WHERE k='A'))));
RESET ROLE;

-- ===== 11. journal complet
SELECT pg_temp.check('journal R1 : 8 étapes dans l''ordre', (SELECT string_agg(action, ',' ORDER BY id) = 'requested,approved,ticket_generated,ticket_generated,sent,received,refund_requested,refund_partial'
  FROM public.return_events WHERE return_id=(SELECT v FROM rid WHERE k='R1')), (SELECT string_agg(action, ',' ORDER BY id) FROM public.return_events WHERE return_id=(SELECT v FROM rid WHERE k='R1')));
SELECT pg_temp.check('contrainte : refunded sans received impossible', NOT EXISTS (SELECT 1 FROM public.return_requests WHERE status IN ('refunded','refund_partial') AND received_at IS NULL));

SELECT n, name, ok, detail FROM t ORDER BY n;
