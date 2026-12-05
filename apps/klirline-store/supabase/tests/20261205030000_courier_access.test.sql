-- Tests KLI-9 : à exécuter APRÈS la migration, dans BEGIN … ROLLBACK (rien n’est conservé).
-- Ex. : { echo "BEGIN;"; cat migrations/20261205030000_courier_access.sql tests/20261205030000_courier_access.test.sql; echo "ROLLBACK;"; } | API Management /database/query

-- ===== fixtures (postgres)
CREATE TEMP TABLE t(n serial, name text, ok boolean, detail text);
GRANT ALL ON t TO PUBLIC; GRANT ALL ON SEQUENCE t_n_seq TO PUBLIC;
CREATE TEMP TABLE ids(k text primary key, v uuid); GRANT ALL ON ids TO PUBLIC;
INSERT INTO ids VALUES ('S',gen_random_uuid()),('C',gen_random_uuid()),('Z',gen_random_uuid()),('U',gen_random_uuid()),('A',gen_random_uuid()),('S2',gen_random_uuid());
INSERT INTO auth.users (id, email, email_confirmed_at, aud, role, instance_id)
SELECT v, lower(k)||'-kli9test@example.invalid', CASE WHEN k='U' THEN NULL ELSE now() END, 'authenticated','authenticated','00000000-0000-0000-0000-000000000000' FROM ids;
UPDATE auth.users SET email='c-kli9test@example.invalid' WHERE id=(SELECT v FROM ids WHERE k='C');
INSERT INTO public.profiles(id, is_admin) SELECT v, k='A' FROM ids ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin;
INSERT INTO public.vendor_applications(user_id,status,business_name,owner_name,business_category,id_front_url,selfie_url,address_proof_url)
SELECT v,'approved','Boutique '||k,'Test','other','x','x','x' FROM ids WHERE k IN ('S','S2');
INSERT INTO public.products(id,name,description,price,image_url,seller_id,published)
VALUES ('11111111-0000-0000-0000-000000000001','KLI9 P1','t',100,'x',(SELECT v FROM ids WHERE k='S'),false),
       ('11111111-0000-0000-0000-000000000002','KLI9 P2','t',50,'x',(SELECT v FROM ids WHERE k='S2'),false);
-- O1 cash mono-vendeur ; O2 en ligne payée ; O3 en ligne payée (pour retrait) ; O4 cash multi-vendeurs
INSERT INTO public.orders(id,user_id,total,status,payment_method,shipping_full_name,shipping_phone,shipping_city) VALUES
 ('22222222-0000-0000-0000-000000000001',(SELECT v FROM ids WHERE k='Z'),250,'pending','cash','Client Un','+50900000001','Delmas'),
 ('22222222-0000-0000-0000-000000000002',(SELECT v FROM ids WHERE k='Z'),100,'completed','hpay','Client Deux','+50900000002','PV'),
 ('22222222-0000-0000-0000-000000000003',(SELECT v FROM ids WHERE k='Z'),100,'completed','hpay','Client Trois',null,'PV'),
 ('22222222-0000-0000-0000-000000000004',(SELECT v FROM ids WHERE k='Z'),150,'pending','cash','Client Quatre',null,'PV');
INSERT INTO public.order_items(order_id,product_id,quantity,price) VALUES
 ('22222222-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001',2,100),
 ('22222222-0000-0000-0000-000000000002','11111111-0000-0000-0000-000000000001',1,100),
 ('22222222-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000001',1,100),
 ('22222222-0000-0000-0000-000000000004','11111111-0000-0000-0000-000000000001',1,100),
 ('22222222-0000-0000-0000-000000000004','11111111-0000-0000-0000-000000000002',1,50);
SELECT public.create_cash_order_fulfillments('22222222-0000-0000-0000-000000000001');
SELECT public.create_cash_order_fulfillments('22222222-0000-0000-0000-000000000004');
INSERT INTO public.order_fulfillments(order_id,seller_id,status,gross_amount,commission_amount,net_amount,payout_provider) VALUES
 ('22222222-0000-0000-0000-000000000002',(SELECT v FROM ids WHERE k='S'),'paid',100,8,92,'hpay'),
 ('22222222-0000-0000-0000-000000000003',(SELECT v FROM ids WHERE k='S'),'paid',100,8,92,'hpay');
INSERT INTO ids SELECT 'F'||right(order_id::text,1), id FROM public.order_fulfillments WHERE order_id::text LIKE '22222222-%' AND seller_id=(SELECT v FROM ids WHERE k='S');
INSERT INTO storage.objects(bucket_id,name,owner) VALUES
 ('delivery-proofs',(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png',(SELECT v FROM ids WHERE k='C')),
 ('delivery-proofs',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg',(SELECT v FROM ids WHERE k='C')),
 ('delivery-proofs',(SELECT v FROM ids WHERE k='Z')||'/signature-kli9.png',(SELECT v FROM ids WHERE k='Z')),
 ('delivery-proofs',(SELECT v FROM ids WHERE k='Z')||'/delivery-kli9.jpg',(SELECT v FROM ids WHERE k='Z'));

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

-- ===== scénarios
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('invite normalise e-mail', (SELECT email='c-kli9test@example.invalid' AND status='invited' FROM public.seller_invite_courier('  C-KLI9TEST@Example.INVALID ','Jean','+509 1')));
SELECT pg_temp.check('invite idempotent', (SELECT status='invited' FROM public.seller_invite_courier('c-kli9test@example.invalid',null,null)) AND (SELECT count(*)=1 FROM public.seller_couriers));
SELECT pg_temp.expect_err('invite soi-même refusé', $q$SELECT public.seller_invite_courier('s-kli9test@example.invalid')$q$, 'yourself');
SELECT pg_temp.expect_err('invite e-mail invalide', $q$SELECT public.seller_invite_courier('pas-un-mail')$q$, 'Invalid e-mail');
SELECT public.seller_invite_courier('u-kli9test@example.invalid');
SELECT pg_temp.as_user('Z');
SELECT pg_temp.expect_err('non-vendeur ne peut pas inviter', $q$SELECT public.seller_invite_courier('x@example.invalid')$q$, 'approved sellers');
SELECT pg_temp.check('Z ne voit aucun lien', (SELECT count(*)=0 FROM public.seller_couriers));
SELECT pg_temp.as_user('U');
SELECT pg_temp.check('e-mail non confirmé : 0 acceptation', public.courier_accept_invites()=0);
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('C voit son invitation avant acceptation ? (non, courier_id null)', (SELECT count(*)=0 FROM public.seller_couriers));
SELECT pg_temp.check('C accepte 1 invitation', public.courier_accept_invites()=1);
SELECT pg_temp.check('C voit son lien actif', (SELECT count(*)=1 AND bool_and(status='active') FROM public.seller_couriers));
SELECT pg_temp.check('C : 0 livraison avant assignation', (SELECT count(*)=0 FROM public.get_courier_deliveries()));
SELECT pg_temp.expect_err('C ne peut pas écrire seller_couriers', $q$UPDATE public.seller_couriers SET status='active'$q$, 'permission denied');
SELECT pg_temp.as_user('Z');
SELECT pg_temp.expect_err('Z ne peut pas assigner', format('SELECT public.seller_assign_courier(%L,%L)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='Z')), 'Forbidden');
SELECT pg_temp.as_user('S');
SELECT pg_temp.expect_err('assigner un non-livreur refusé', format('SELECT public.seller_assign_courier(%L,%L)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='Z')), 'not an active courier');
SELECT pg_temp.check('assigner C sur F1', (SELECT courier_id=(SELECT v FROM ids WHERE k='C') FROM public.seller_assign_courier((SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C'))));
SELECT public.seller_assign_courier((SELECT v FROM ids WHERE k='F2'),(SELECT v FROM ids WHERE k='C'));
SELECT public.seller_assign_courier((SELECT v FROM ids WHERE k='F3'),(SELECT v FROM ids WHERE k='C'));
SELECT public.seller_assign_courier((SELECT v FROM ids WHERE k='F4'),(SELECT v FROM ids WHERE k='C'));
SELECT pg_temp.check('vendeur voit courier_id via RLS', (SELECT count(*)=4 FROM public.order_fulfillments WHERE courier_id=(SELECT v FROM ids WHERE k='C')));
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('C voit 4 livraisons', (SELECT count(*)=4 FROM public.get_courier_deliveries()));
SELECT pg_temp.check('montant à encaisser F1 = 250', (SELECT cash_to_collect=250 AND jsonb_array_length(items)=1 AND shipping_phone='+50900000001' FROM public.get_courier_deliveries() WHERE fulfillment_id=(SELECT v FROM ids WHERE k='F1')));
SELECT pg_temp.check('montant à encaisser F2 = 0 (payé en ligne)', (SELECT cash_to_collect=0 FROM public.get_courier_deliveries() WHERE fulfillment_id=(SELECT v FROM ids WHERE k='F2')));
SELECT pg_temp.check('C ne lit pas order_fulfillments en direct', (SELECT count(*)=0 FROM public.order_fulfillments));
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('Z : 0 livraison', (SELECT count(*)=0 FROM public.get_courier_deliveries()));
SELECT pg_temp.expect_err('Z ne peut pas confirmer F1', format('SELECT public.courier_confirm_delivery(%L,%L,%L,%L,null,true)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='Z')||'/signature-kli9.png','Client',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg'), 'Forbidden');
SELECT pg_temp.as_user('C');
SELECT pg_temp.expect_err('Cash sans espèces cochées refusé', format('SELECT public.courier_confirm_delivery(%L,%L,%L,%L,null,false)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png','Client Un',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg'), 'Cash must be collected');
SELECT pg_temp.expect_err('signature dans le dossier d''un autre refusée', format('SELECT public.courier_confirm_delivery(%L,%L,%L,%L,null,true)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='Z')||'/signature-kli9.png','Client Un',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg'), 'signature is required');
SELECT pg_temp.expect_err('signature inexistante refusée', format('SELECT public.courier_confirm_delivery(%L,%L,%L,%L,null,true)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C')||'/nope.png','Client Un',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg'), 'signature is required');
SELECT pg_temp.expect_err('nom signataire obligatoire', format('SELECT public.courier_confirm_delivery(%L,%L,%L,%L,null,true)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png',' ',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg'), 'Signer name');
SELECT pg_temp.expect_err('photo obligatoire', format('SELECT public.courier_confirm_delivery(%L,%L,%L,null,null,true)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png','Client Un'), 'photo is required');
SELECT pg_temp.expect_err('photo d''un autre refusée', format('SELECT public.courier_confirm_delivery(%L,%L,%L,%L,null,true)',(SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png','Client Un',(SELECT v FROM ids WHERE k='Z')||'/delivery-kli9.jpg'), 'Invalid delivery photo');
SELECT pg_temp.expect_err('Cash multi-vendeurs refusé', format('SELECT public.courier_confirm_delivery(%L,%L,%L,%L,null,true)',(SELECT v FROM ids WHERE k='F4'),(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png','Client Quatre',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg'), 'Multi-seller');
SELECT pg_temp.check('remise Cash F1 OK -> payout_ready', (SELECT (r->>'status')='payout_ready' AND (r->>'cash_confirmed')::boolean FROM public.courier_confirm_delivery((SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png','Client Un',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg','remis en main propre',true) r));
SELECT pg_temp.check('remise F1 idempotente', (SELECT (r->>'already')::boolean FROM public.courier_confirm_delivery((SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png','Client Un',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg',null,true) r));
SELECT pg_temp.check('remise en ligne F2 OK -> payout_ready', (SELECT (r->>'status')='payout_ready' AND NOT (r->>'cash_confirmed')::boolean FROM public.courier_confirm_delivery((SELECT v FROM ids WHERE k='F2'),(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png','Client Deux',(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg') r));
SELECT pg_temp.expect_err('C ne peut pas passer paid_out (UPDATE direct)', format('UPDATE public.order_fulfillments SET status=%L WHERE id=%L','paid_out',(SELECT v FROM ids WHERE k='F2')), 'permission denied');
SELECT pg_temp.expect_err('C ne peut pas demander le versement', format('SELECT public.seller_claim_payout(%L)',(SELECT v FROM ids WHERE k='F2')), 'Forbidden');
SELECT pg_temp.check('C ne lit pas cash_order_events', (SELECT count(*)=0 FROM public.cash_order_events));
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('vendeur lit la signature du livreur (storage)', (SELECT count(*)=1 FROM storage.objects WHERE bucket_id='delivery-proofs' AND name=(SELECT v FROM ids WHERE k='C')||'/signature-kli9.png'));
SELECT pg_temp.check('vendeur ne lit pas un fichier non lié', (SELECT count(*)=0 FROM storage.objects WHERE bucket_id='delivery-proofs' AND name=(SELECT v FROM ids WHERE k='Z')||'/signature-kli9.png'));
SELECT pg_temp.check('seller_claim_payout idempotent (déjà payout_ready)', (SELECT status='payout_ready' FROM public.seller_claim_payout((SELECT v FROM ids WHERE k='F2'))));
SELECT pg_temp.check('vendeur lit la photo du livreur (storage)', (SELECT count(*)=1 FROM storage.objects WHERE bucket_id='delivery-proofs' AND name=(SELECT v FROM ids WHERE k='C')||'/delivery-kli9.jpg'));
SELECT pg_temp.as_user('S2');
SELECT pg_temp.expect_err('autre vendeur ne peut pas retirer le livreur', format('SELECT public.seller_revoke_courier(%L)',(SELECT id FROM public.seller_couriers LIMIT 1)), 'not found|Forbidden');
RESET ROLE;
SELECT pg_temp.expect_err('S2 retrait refusé (id réel)', format($q$SET LOCAL ROLE authenticated; SELECT pg_temp.as_user('S2'); SELECT public.seller_revoke_courier(%L)$q$,(SELECT id FROM public.seller_couriers WHERE email='c-kli9test@example.invalid')), 'Forbidden');
RESET ROLE;
SELECT pg_temp.check('O1 completed, encaissé par C', (SELECT status='completed' AND cash_received_by=(SELECT v FROM ids WHERE k='C') FROM public.orders WHERE id='22222222-0000-0000-0000-000000000001'));
SELECT pg_temp.check('journal cash_confirmed_courier', (SELECT count(*)=1 FROM public.cash_order_events WHERE order_id='22222222-0000-0000-0000-000000000001' AND action='cash_confirmed_courier' AND actor_role='courier'));
SELECT pg_temp.check('F1 payout_ready par livreur', (SELECT status='payout_ready' AND payout_ready_at IS NOT NULL AND delivery_photo_url IS NOT NULL AND delivered_by_role='courier' AND client_signed_name='Client Un' AND client_signed_at IS NOT NULL FROM public.order_fulfillments WHERE id=(SELECT v FROM ids WHERE k='F1')));
SELECT pg_temp.expect_err('garde-fou paid_out intact', format('UPDATE public.order_fulfillments SET status=%L WHERE id=%L','paid_out',(SELECT v FROM ids WHERE k='F2')), 'paid_out requires');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('retrait du livreur', (SELECT status='revoked' FROM public.seller_revoke_courier((SELECT id FROM public.seller_couriers WHERE email='c-kli9test@example.invalid'))));
SELECT pg_temp.check('F3 désassignée au retrait', (SELECT courier_id IS NULL FROM public.order_fulfillments WHERE id=(SELECT v FROM ids WHERE k='F3')));
SELECT pg_temp.check('F1 (livrée) garde son livreur', (SELECT courier_id IS NOT NULL FROM public.order_fulfillments WHERE id=(SELECT v FROM ids WHERE k='F1')));
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('C retiré : 0 livraison', (SELECT count(*)=0 FROM public.get_courier_deliveries()));
SELECT pg_temp.as_user('S');
SELECT pg_temp.expect_err('assigner un livreur retiré refusé', format('SELECT public.seller_assign_courier(%L,%L)',(SELECT v FROM ids WHERE k='F3'),(SELECT v FROM ids WHERE k='C')), 'not an active courier');
SELECT pg_temp.check('réinvitation après retrait', (SELECT status='invited' AND courier_id IS NULL FROM public.seller_invite_courier('c-kli9test@example.invalid')));
SELECT pg_temp.as_user('A');
SELECT pg_temp.check('admin voit tous les liens', (SELECT count(*)>=2 FROM public.seller_couriers));
SELECT pg_temp.check('admin peut retirer', (SELECT status='revoked' FROM public.seller_revoke_courier((SELECT id FROM public.seller_couriers WHERE email='u-kli9test@example.invalid'))));
SELECT pg_temp.as_user('Z');
SELECT pg_temp.expect_err('anon/Z : seller_revoke refusé', format('SELECT public.seller_revoke_courier(%L)',(SELECT v FROM ids WHERE k='S')), 'not found');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.expect_err('anon ne peut pas appeler get_courier_deliveries', 'SELECT * FROM public.get_courier_deliveries()', 'permission denied');
RESET ROLE;
SELECT n, name, ok, detail FROM t ORDER BY n;
