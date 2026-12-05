-- Tests KLI-12 : à exécuter APRÈS la migration, dans BEGIN … ROLLBACK (rien n’est conservé).
-- Ex. : { echo "BEGIN;"; cat migrations/20261205070000_courier_invitations.sql tests/20261205070000_courier_invitations.test.sql; echo "ROLLBACK;"; } | API Management /database/query

-- ===== fixtures (postgres)
CREATE TEMP TABLE t(n serial, name text, ok boolean, detail text);
GRANT ALL ON t TO PUBLIC; GRANT ALL ON SEQUENCE t_n_seq TO PUBLIC;
CREATE TEMP TABLE ids(k text primary key, v uuid); GRANT ALL ON ids TO PUBLIC;
CREATE TEMP TABLE tok(k text primary key, v text); GRANT ALL ON tok TO PUBLIC;
INSERT INTO ids VALUES ('S',gen_random_uuid()),('S2',gen_random_uuid()),('C',gen_random_uuid()),('P',gen_random_uuid()),('Z',gen_random_uuid()),('A',gen_random_uuid());
-- C : compte e-mail ; P : compte sans e-mail (type téléphone) ; Z : acheteur ; A : admin
INSERT INTO auth.users (id, email, phone, email_confirmed_at, aud, role, instance_id)
SELECT v, CASE WHEN k='P' THEN NULL ELSE lower(k)||'-kli12test@example.invalid' END, CASE WHEN k='P' THEN '+50930000012' END, now(),
       'authenticated','authenticated','00000000-0000-0000-0000-000000000000' FROM ids;
INSERT INTO public.profiles(id, is_admin, phone, display_name) SELECT v, k='A', CASE WHEN k='S' THEN '+50931111111' WHEN k='C' THEN '+50933333333' END, CASE WHEN k='C' THEN 'Jean Livreur' END FROM ids ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin, phone = EXCLUDED.phone, display_name = EXCLUDED.display_name;
INSERT INTO public.vendor_applications(user_id,status,business_name,owner_name,business_category,business_phone,id_front_url,selfie_url,address_proof_url)
SELECT v,'approved','Boutique '||k,'Test','other','+50932222222','x','x','x' FROM ids WHERE k IN ('S','S2');
INSERT INTO public.seller_pickup_points(seller_id,address,city,department,instructions)
VALUES ((SELECT v FROM ids WHERE k='S'),'12 rue du Test','Delmas','Ouest','Lun-Sam 9h-17h');
INSERT INTO public.products(id,name,description,price,image_url,seller_id,published,barcode)
VALUES ('11111111-0000-0000-0000-000000000012','KLI12 P1','t',100,'x',(SELECT v FROM ids WHERE k='S'),false,'KLI12CODE1'),
       ('11111111-0000-0000-0000-000000000013','KLI12 P2','t',50,'x',(SELECT v FROM ids WHERE k='S2'),false,NULL);
INSERT INTO public.orders(id,user_id,total,status,payment_method,shipping_full_name,shipping_phone,shipping_street,shipping_city,shipping_department) VALUES
 ('22222222-1200-0000-0000-000000000001',(SELECT v FROM ids WHERE k='Z'),250,'pending','cash','Client Un','+50900000001','5 rue A','Delmas','Ouest'),
 ('22222222-1200-0000-0000-000000000002',(SELECT v FROM ids WHERE k='Z'),100,'completed','hpay','Client Deux','+50900000002','6 rue B','PV','Ouest'),
 ('22222222-1200-0000-0000-000000000003',(SELECT v FROM ids WHERE k='Z'),50,'completed','hpay','Client S2','+50900000003','7 rue C','PV','Ouest');
INSERT INTO public.order_items(order_id,product_id,quantity,price) VALUES
 ('22222222-1200-0000-0000-000000000001','11111111-0000-0000-0000-000000000012',2,100),
 ('22222222-1200-0000-0000-000000000002','11111111-0000-0000-0000-000000000012',1,100),
 ('22222222-1200-0000-0000-000000000003','11111111-0000-0000-0000-000000000013',1,50);
SELECT public.create_cash_order_fulfillments('22222222-1200-0000-0000-000000000001');
INSERT INTO public.order_fulfillments(order_id,seller_id,status,gross_amount,commission_amount,net_amount,payout_provider) VALUES
 ('22222222-1200-0000-0000-000000000002',(SELECT v FROM ids WHERE k='S'),'paid',100,8,92,'hpay'),
 ('22222222-1200-0000-0000-000000000003',(SELECT v FROM ids WHERE k='S2'),'paid',50,4,46,'hpay');
INSERT INTO ids SELECT 'F'||right(order_id::text,1), id FROM public.order_fulfillments WHERE order_id::text LIKE '22222222-1200%';

CREATE OR REPLACE FUNCTION pg_temp.as_user(k text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub',(SELECT v FROM ids WHERE ids.k=as_user.k),'role','authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', (SELECT v FROM ids WHERE ids.k=as_user.k)::text, true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_anon() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_err(name text, sql text, pat text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; INSERT INTO t(name,ok,detail) VALUES (name,false,'no error');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t(name,ok,detail) VALUES (name, SQLERRM ~* pat, SQLERRM); END;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(name text, cond boolean, detail text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  INSERT INTO t(name,ok,detail) VALUES (name, coalesce(cond,false), detail); $$;
CREATE OR REPLACE FUNCTION pg_temp.state(k text) RETURNS text LANGUAGE sql AS $$ SELECT (public.get_courier_invitation((SELECT v FROM tok WHERE tok.k=state.k)))->>'state' $$;
CREATE OR REPLACE FUNCTION pg_temp.accept(k text) RETURNS text LANGUAGE sql AS $$ SELECT (public.accept_courier_invitation((SELECT v FROM tok WHERE tok.k=accept.k)))->>'state' $$;
CREATE OR REPLACE FUNCTION pg_temp.state_raw(tk text) RETURNS text LANGUAGE sql AS $$ SELECT (public.get_courier_invitation(tk))->>'state' $$;
INSERT INTO storage.objects(bucket_id,name,owner) VALUES
 ('delivery-proofs',(SELECT v FROM ids WHERE k='C')||'/signature-kli12.png',(SELECT v FROM ids WHERE k='C')),
 ('delivery-proofs',(SELECT v FROM ids WHERE k='C')||'/delivery-kli12.jpg',(SELECT v FROM ids WHERE k='C'));
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;

-- ===== 1. création (vendeur) : e-mail facultatif, jeton en clair une seule fois, haché en base
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('Z');
SELECT pg_temp.expect_err('non-vendeur ne peut pas créer une invitation', $q$SELECT public.seller_create_courier_invite()$q$, 'approved sellers');
SELECT pg_temp.as_user('S');
INSERT INTO tok SELECT 'T1', (public.seller_create_courier_invite(null,'Livreur sans mail','+509 4'))->>'token';
SELECT pg_temp.check('invitation SANS e-mail créée, jeton 64 hex', (SELECT length(v)=64 AND v ~ '^[0-9a-f]{64}$' FROM tok WHERE k='T1'));
SELECT pg_temp.check('ligne en attente, e-mail NULL, expire dans ~7 jours', (SELECT status='invited' AND email IS NULL AND courier_id IS NULL AND invite_expires_at BETWEEN now()+interval '6 days 23 hours' AND now()+interval '7 days 1 hour' FROM public.seller_couriers));
SELECT pg_temp.expect_err('le hachage du jeton est illisible (colonne)', $q$SELECT invite_token_hash FROM public.seller_couriers$q$, 'permission denied');
SELECT pg_temp.expect_err('SELECT * refusé (hash non exposé)', $q$SELECT * FROM public.seller_couriers$q$, 'permission denied');
SELECT pg_temp.expect_err('invitation e-mail invalide', $q$SELECT public.seller_create_courier_invite('pas-un-mail')$q$, 'Invalid e-mail');
SELECT pg_temp.expect_err('s''inviter soi-même refusé', $q$SELECT public.seller_create_courier_invite('s-kli12test@example.invalid')$q$, 'yourself');
INSERT INTO tok SELECT 'T2', (public.seller_create_courier_invite('  C-KLI12TEST@Example.INVALID '))->>'token';
SELECT pg_temp.check('invitation avec e-mail normalisé', (SELECT count(*)=1 FROM public.seller_couriers WHERE email='c-kli12test@example.invalid'));
SELECT pg_temp.check('2 invitations pour le vendeur', (SELECT count(*)=2 FROM public.seller_couriers));
RESET ROLE;
SELECT pg_temp.check('le jeton n''est stocké nulle part en clair', NOT EXISTS (SELECT 1 FROM public.seller_couriers c WHERE c::text LIKE '%'||(SELECT v FROM tok WHERE k='T1')||'%' OR c::text LIKE '%'||(SELECT v FROM tok WHERE k='T2')||'%'));
SELECT pg_temp.check('hachage = sha256(jeton)', (SELECT count(*)=1 FROM public.seller_couriers WHERE invite_token_hash = encode(sha256(convert_to((SELECT v FROM tok WHERE k='T1'),'UTF8')),'hex')));

-- ===== 2. page publique : anon voit seulement le nom de la boutique
SET LOCAL ROLE anon;
SELECT pg_temp.as_anon();
SELECT pg_temp.check('anon : invitation valide + nom boutique', (SELECT (r->>'state')='valid' AND (r->>'seller_name')='Boutique S' AND NOT (r ? 'email') AND NOT (r ? 'seller_id') FROM public.get_courier_invitation((SELECT v FROM tok WHERE k='T1')) r));
SELECT pg_temp.check('anon : jeton inconnu = invalid', pg_temp.state_raw('0000000000000000000000000000000000000000000000000000000000000000') = 'invalid');
SELECT pg_temp.expect_err('anon ne peut pas accepter', format('SELECT public.accept_courier_invitation(%L)',(SELECT v FROM tok WHERE k='T1')), 'permission denied');
SELECT pg_temp.expect_err('anon ne lit pas seller_couriers', 'SELECT count(*) FROM public.seller_couriers', 'permission denied');
SELECT pg_temp.expect_err('anon ne lit pas les tentatives', 'SELECT count(*) FROM public.courier_invite_attempts', 'permission denied');
RESET ROLE;

-- ===== 3. acceptation : compte e-mail (C) et compte sans e-mail (P) ; plus de contrainte « même e-mail »
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('P');
SELECT pg_temp.check('P (sans e-mail) : invitation valide visible', pg_temp.state('T1') = 'valid');
SELECT pg_temp.check('P (compte téléphone) accepte T1', pg_temp.accept('T1') = 'accepted');
SELECT pg_temp.check('P : lien actif lié à son compte, nom donné par le vendeur conservé', (SELECT count(*)=1 AND bool_and(status='active' AND email IS NULL AND display_name='Livreur sans mail') FROM public.seller_couriers));
SELECT pg_temp.check('T1 : usage unique (réutilisation refusée)', pg_temp.accept('T1') = 'accepted' AND (SELECT (public.accept_courier_invitation((SELECT v FROM tok WHERE k='T1')))->>'already')='true');
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('Z ne peut pas réutiliser T1 (used)', pg_temp.accept('T1') = 'used');
SELECT pg_temp.check('Z : T1 apparaît comme déjà utilisé', pg_temp.state('T1') = 'used');
SELECT pg_temp.as_user('C');
-- l'e-mail du compte C est c-kli12test@..., mais un autre e-mail ne bloquerait pas non plus : le jeton suffit
SELECT pg_temp.check('C accepte T2', pg_temp.accept('T2') = 'accepted');
SELECT pg_temp.check('C voit son lien actif', (SELECT count(*)=1 AND bool_and(status='active') FROM public.seller_couriers));
SELECT pg_temp.check('nom/téléphone repris du profil du livreur (invitation sans nom)', (SELECT display_name='Jean Livreur' AND phone='+50933333333' FROM public.seller_couriers));
SELECT pg_temp.expect_err('C ne peut pas écrire seller_couriers', $q$UPDATE public.seller_couriers SET status='revoked'$q$, 'permission denied');
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('Z ne voit aucun lien', (SELECT count(*)=0 FROM public.seller_couriers));

-- ===== 4. expiration, régénération
SELECT pg_temp.as_user('S');
INSERT INTO tok SELECT 'T3', (public.seller_create_courier_invite(null,'Expire'))->>'token';
RESET ROLE;
UPDATE public.seller_couriers SET invite_expires_at = now() - interval '1 minute' WHERE invite_token_hash = encode(sha256(convert_to((SELECT v FROM tok WHERE k='T3'),'UTF8')),'hex');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('invitation expirée : state expired', pg_temp.state('T3') = 'expired');
SELECT pg_temp.check('invitation expirée : acceptation refusée', pg_temp.accept('T3') = 'expired');
SELECT pg_temp.check('expirée : toujours aucun lien pour Z', (SELECT count(*)=0 FROM public.seller_couriers));
SELECT pg_temp.as_user('S2');
SELECT pg_temp.expect_err('autre vendeur ne peut pas régénérer', format('SELECT public.seller_regenerate_courier_invite(%L)',(SELECT id FROM public.seller_couriers LIMIT 1)), 'not found|Forbidden');
SELECT pg_temp.as_user('S');
INSERT INTO tok SELECT 'T3b', (public.seller_regenerate_courier_invite((SELECT id FROM public.seller_couriers WHERE status='invited' AND email IS NULL)))->>'token';
SELECT pg_temp.check('régénération : nouveau jeton différent', (SELECT a.v <> b.v FROM tok a, tok b WHERE a.k='T3' AND b.k='T3b'));
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('ancien jeton invalide après régénération', pg_temp.state('T3') = 'invalid');
SELECT pg_temp.check('nouveau jeton valide', pg_temp.state('T3b') = 'valid');
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('nouvelle échéance ~7 jours', (SELECT invite_expires_at > now() + interval '6 days 23 hours' FROM public.seller_couriers WHERE status='invited'));
SELECT pg_temp.expect_err('régénérer un lien actif refusé', format('SELECT public.seller_regenerate_courier_invite(%L)',(SELECT id FROM public.seller_couriers WHERE status='active' LIMIT 1)), 'already active');

-- ===== 5. révocation
SELECT pg_temp.check('retrait d''une invitation en attente', (SELECT status='revoked' AND invite_token_hash IS NULL FROM public.seller_revoke_courier((SELECT id FROM public.seller_couriers WHERE status='invited'))) );
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('jeton révoqué : plus utilisable', pg_temp.accept('T3b') = 'invalid');
SELECT pg_temp.as_user('S');
INSERT INTO tok SELECT 'T3c', (public.seller_regenerate_courier_invite((SELECT id FROM public.seller_couriers WHERE status='revoked')))->>'token';
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('révoquée puis régénérée : valide à nouveau', pg_temp.state('T3c') = 'valid');
SELECT pg_temp.as_user('S');
SELECT public.seller_revoke_courier((SELECT id FROM public.seller_couriers WHERE status='invited'));

-- ===== 6. invitation à soi-même, plusieurs vendeurs pour un livreur
SELECT pg_temp.as_user('S2');
INSERT INTO tok SELECT 'T5', (public.seller_create_courier_invite())->>'token';
SELECT pg_temp.check('le vendeur ne peut pas accepter sa propre invitation', pg_temp.accept('T5') = 'own');
INSERT INTO tok SELECT 'T6', (public.seller_create_courier_invite(null,'Pour C'))->>'token';
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('C accepte aussi l''invitation de S2 (2 vendeurs)', pg_temp.accept('T6') = 'accepted');
SELECT pg_temp.check('C a 2 liens actifs (S et S2)', (SELECT count(*)=2 AND count(DISTINCT seller_id)=2 FROM public.seller_couriers WHERE status='active' AND courier_id=(SELECT v FROM ids WHERE k='C')));
SELECT pg_temp.as_user('S');
INSERT INTO tok SELECT 'T7', (public.seller_create_courier_invite())->>'token';
SELECT pg_temp.expect_err('e-mail d''un livreur déjà actif refusé', $q$SELECT public.seller_create_courier_invite('c-kli12test@example.invalid')$q$, 'already active');
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('déjà livreur de S : lien existant conservé', (SELECT (r->>'state')='accepted' AND (r->>'already')='true' FROM public.accept_courier_invitation((SELECT v FROM tok WHERE k='T7')) r));
SELECT pg_temp.check('toujours 1 seul lien actif C↔S', (SELECT count(*)=1 FROM public.seller_couriers WHERE seller_id=(SELECT v FROM ids WHERE k='S') AND courier_id=(SELECT v FROM ids WHERE k='C') AND status='active'));

-- ===== 7. colis, étape « récupéré », tableau de bord
SELECT pg_temp.as_user('S');
SELECT public.seller_assign_courier((SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C'));
SELECT public.seller_assign_courier((SELECT v FROM ids WHERE k='F2'),(SELECT v FROM ids WHERE k='C'));
SELECT pg_temp.as_user('S2');
SELECT public.seller_assign_courier((SELECT v FROM ids WHERE k='F3'),(SELECT v FROM ids WHERE k='C'));
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('C voit 3 colis de 2 vendeurs', (SELECT count(*)=3 AND count(DISTINCT seller_id)=2 FROM public.get_courier_parcels()));
SELECT pg_temp.check('détails colis F1 (client, adresse, code-barres, Cash, point de retrait, horaires)', (SELECT
   seller_name='Boutique S' AND seller_phone='+50931111111' AND pickup_address='12 rue du Test' AND pickup_city='Delmas' AND pickup_instructions='Lun-Sam 9h-17h'
   AND shipping_full_name='Client Un' AND shipping_phone='+50900000001' AND shipping_street='5 rue A'
   AND items->0->>'barcode'='KLI12CODE1' AND (items->0->>'quantity')::int=2
   AND cash_to_collect=250 AND order_total=250 AND courier_picked_up_at IS NULL
   FROM public.get_courier_parcels() WHERE fulfillment_id=(SELECT v FROM ids WHERE k='F1')));
SELECT pg_temp.check('F3 (S2) : téléphone = business_phone, pas de point de retrait', (SELECT seller_name='Boutique S2' AND seller_phone='+50932222222' AND pickup_address IS NULL AND items->0->>'barcode' ~ '^KLM[0-9A-F]{10}$'
   FROM public.get_courier_parcels() WHERE fulfillment_id=(SELECT v FROM ids WHERE k='F3')),
   (SELECT seller_phone||'|'||coalesce(pickup_address,'-')||'|'||items::text FROM public.get_courier_parcels() WHERE fulfillment_id=(SELECT v FROM ids WHERE k='F3')));
SELECT pg_temp.check('get_courier_sellers : 2 boutiques', (SELECT count(*)=2 FROM public.get_courier_sellers()));
SELECT pg_temp.check('C ne lit pas order_fulfillments en direct', (SELECT count(*)=0 FROM public.order_fulfillments));
SELECT pg_temp.as_user('P');
SELECT pg_temp.check('P (lié à S, rien d''assigné) : 0 colis', (SELECT count(*)=0 FROM public.get_courier_parcels()));
SELECT pg_temp.expect_err('P ne peut pas marquer récupéré F1 (non assigné)', format('SELECT public.courier_mark_picked_up(%L)',(SELECT v FROM ids WHERE k='F1')), 'Forbidden');
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('Z : 0 colis', (SELECT count(*)=0 FROM public.get_courier_parcels()));
SELECT pg_temp.expect_err('Z ne peut pas marquer récupéré', format('SELECT public.courier_mark_picked_up(%L)',(SELECT v FROM ids WHERE k='F2')), 'Forbidden');
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('récupéré F1 (Cash : statut inchangé, heure enregistrée)', (SELECT NOT (r->>'already')::boolean AND (r->>'status')='awaiting_cash' AND r->>'picked_up_at' IS NOT NULL FROM public.courier_mark_picked_up((SELECT v FROM ids WHERE k='F1')) r));
SELECT pg_temp.check('récupéré F2 (payé -> shipped)', (SELECT (r->>'status')='shipped' FROM public.courier_mark_picked_up((SELECT v FROM ids WHERE k='F2')) r));
SELECT pg_temp.check('récupéré idempotent', (SELECT (r->>'already')::boolean FROM public.courier_mark_picked_up((SELECT v FROM ids WHERE k='F2')) r));
SELECT pg_temp.check('le colis affiche l''heure de récupération', (SELECT courier_picked_up_at IS NOT NULL FROM public.get_courier_parcels() WHERE fulfillment_id=(SELECT v FROM ids WHERE k='F1')));
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('le vendeur voit l''étape « récupéré » (RLS)', (SELECT count(*)=2 FROM public.order_fulfillments WHERE courier_picked_up_at IS NOT NULL AND seller_id=(SELECT v FROM ids WHERE k='S')));
SELECT pg_temp.as_user('S2');
SELECT pg_temp.check('l''autre vendeur ne voit pas les fiches de S', (SELECT count(*)=1 FROM public.order_fulfillments));
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('réassigner F2 à P remet « récupéré » à zéro', (SELECT courier_picked_up_at IS NULL FROM public.seller_assign_courier((SELECT v FROM ids WHERE k='F2'),(SELECT id FROM (SELECT courier_id AS id FROM public.seller_couriers WHERE seller_id=(SELECT v FROM ids WHERE k='S') AND status='active' AND courier_id=(SELECT v FROM ids WHERE k='P')) x))));
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('F2 n''est plus chez C', (SELECT count(*)=2 FROM public.get_courier_parcels()));
-- remise après récupération (fonction KLI-9 inchangée)
SELECT pg_temp.check('remise F1 après récupération -> payout_ready, jamais paid_out', (SELECT (r->>'status')='payout_ready' AND (r->>'cash_confirmed')::boolean FROM public.courier_confirm_delivery((SELECT v FROM ids WHERE k='F1'),(SELECT v FROM ids WHERE k='C')||'/signature-kli12.png','Client Un',(SELECT v FROM ids WHERE k='C')||'/delivery-kli12.jpg','ok',true) r));
SELECT pg_temp.check('colis livré : conserve l''heure de récupération', (SELECT courier_picked_up_at IS NOT NULL AND delivered_at IS NOT NULL FROM public.get_courier_parcels() WHERE fulfillment_id=(SELECT v FROM ids WHERE k='F1')));
SELECT pg_temp.expect_err('C ne peut pas passer paid_out (UPDATE direct)', format('UPDATE public.order_fulfillments SET status=%L WHERE id=%L','paid_out',(SELECT v FROM ids WHERE k='F1')), 'permission denied');
SELECT pg_temp.check('re-récupérer un colis livré : sans effet (already)', (SELECT (r->>'already')::boolean AND (r->>'status')='payout_ready' FROM public.courier_mark_picked_up((SELECT v FROM ids WHERE k='F1')) r));
RESET ROLE;
SELECT pg_temp.expect_err('garde-fou paid_out intact', format('UPDATE public.order_fulfillments SET status=%L WHERE id=%L','paid_out',(SELECT v FROM ids WHERE k='F1')), 'paid_out requires');

-- ===== 8. retrait du lien C↔S : les colis de S disparaissent, ceux de S2 restent
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('S');
SELECT pg_temp.check('retrait du livreur C', (SELECT status='revoked' FROM public.seller_revoke_courier((SELECT id FROM public.seller_couriers WHERE courier_id=(SELECT v FROM ids WHERE k='C') AND seller_id=(SELECT v FROM ids WHERE k='S') AND status='active'))));
SELECT pg_temp.as_user('C');
SELECT pg_temp.check('C : seuls les colis de S2 restent', (SELECT count(*)=1 AND bool_and(seller_name='Boutique S2') FROM public.get_courier_parcels()));
SELECT pg_temp.check('C : 1 boutique liée', (SELECT count(*)=1 FROM public.get_courier_sellers()));
SELECT pg_temp.as_user('A');
SELECT pg_temp.check('admin voit tous les liens', (SELECT count(*)>=4 FROM public.seller_couriers));
SELECT pg_temp.expect_err('admin ne reçoit pas le jeton en clair d''un vendeur', format('SELECT public.seller_regenerate_courier_invite(%L)',(SELECT id FROM public.seller_couriers LIMIT 1)), 'Forbidden');

-- ===== 9. limite de tentatives (20 jetons inconnus / 10 min / appelant)
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('S2');
INSERT INTO tok SELECT 'T8', (public.seller_create_courier_invite())->>'token';
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.as_anon();
SELECT set_config('request.headers','{"cf-connecting-ip":"203.0.113.9"}', true);
DO $$ BEGIN FOR i IN 1..20 LOOP PERFORM public.get_courier_invitation(lpad(i::text,64,'0')); END LOOP; END $$;
SELECT pg_temp.check('après 20 échecs : rate_limited', pg_temp.state_raw(repeat('a',64)) = 'rate_limited');
SELECT pg_temp.check('même appelant avec un VRAI jeton : bloqué aussi', pg_temp.state('T8') = 'rate_limited');
SELECT set_config('request.headers','{"cf-connecting-ip":"203.0.113.10"}', true);
SELECT pg_temp.check('autre appelant (autre IP) : pas bloqué', pg_temp.state('T8') = 'valid');
SELECT pg_temp.check('format invalide compte comme échec', pg_temp.state_raw('xyz') = 'invalid');
RESET ROLE;
SELECT pg_temp.check('tentatives journalisées (20 + 1)', (SELECT count(*)=21 FROM public.courier_invite_attempts WHERE caller_key LIKE 'anon|203.0.113.%'));
SELECT pg_temp.check('RLS activée sur courier_invite_attempts', (SELECT relrowsecurity FROM pg_class WHERE oid='public.courier_invite_attempts'::regclass));
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('C');
SELECT set_config('request.headers','{"cf-connecting-ip":"203.0.113.11"}', true);
-- connecté : la limite suit le compte, même si l'IP change
DO $$ BEGIN FOR i IN 1..20 LOOP PERFORM set_config('request.headers', format('{"cf-connecting-ip":"198.51.100.%s"}', i), true); PERFORM public.accept_courier_invitation(lpad((i+100)::text,64,'0')); END LOOP; END $$;
SELECT set_config('request.headers','{"cf-connecting-ip":"198.51.100.200"}', true);
SELECT pg_temp.check('connecté : bloqué après 20 échecs même en changeant d''IP', pg_temp.accept('T1') = 'rate_limited');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('Z');
SELECT pg_temp.check('accept : jeton inconnu = invalid (pas d''exception)', pg_temp.accept('T1') IS NOT NULL AND (public.accept_courier_invitation('0'))->>'state'='invalid');
RESET ROLE;

-- ===== 10. droits d'exécution
SELECT pg_temp.check('anon : exécute seulement get_courier_invitation', (
  SELECT array_agg(p.proname::text ORDER BY p.proname) = ARRAY['get_courier_invitation']::text[]
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN ('get_courier_invitation','accept_courier_invitation','seller_create_courier_invite','seller_regenerate_courier_invite','courier_mark_picked_up','get_courier_parcels','get_courier_sellers','seller_revoke_courier','seller_assign_courier')
    AND has_function_privilege('anon', p.oid, 'EXECUTE')));
SELECT pg_temp.check('fonctions internes non exécutables par authenticated', NOT EXISTS (
  SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname LIKE '\_courier\_%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')));
SELECT n, name, ok, detail FROM t ORDER BY n;
