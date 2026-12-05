/*
  Rollback de 20261205030000_courier_access (KLI-9). À exécuter dans une transaction.
  Les preuves déjà enregistrées (client_signature_path, delivery_photo_url) et les
  fichiers du bucket delivery-proofs sont conservés.
  Les lignes de journal cash_confirmed_courier sont conservées en les requalifiant
  (cash_confirmed_seller + note « [livreur] ») pour pouvoir remettre les contraintes.
*/
BEGIN;

DROP POLICY IF EXISTS delivery_proofs_seller_select ON storage.objects;

DROP FUNCTION IF EXISTS public.courier_confirm_delivery(uuid, text, text, text, text, boolean);
DROP FUNCTION IF EXISTS public.get_courier_deliveries(boolean);
DROP FUNCTION IF EXISTS public.seller_assign_courier(uuid, uuid);
DROP FUNCTION IF EXISTS public.seller_revoke_courier(uuid);
DROP FUNCTION IF EXISTS public.courier_accept_invites();
DROP FUNCTION IF EXISTS public.seller_invite_courier(text, text, text);

UPDATE public.cash_order_events
SET action = 'cash_confirmed_seller', actor_role = 'seller',
    note = left('[livreur] ' || COALESCE(note, ''), 500)
WHERE action = 'cash_confirmed_courier' OR actor_role = 'courier';

ALTER TABLE public.cash_order_events DROP CONSTRAINT IF EXISTS cash_order_events_action_check;
ALTER TABLE public.cash_order_events
  ADD CONSTRAINT cash_order_events_action_check CHECK (action IN (
    'cash_confirmed_seller', 'cash_confirmed_admin', 'cancelled_seller', 'cancelled_admin',
    'commission_settled', 'cancel_email_sent', 'cancel_email_skipped', 'cancel_email_failed'));
ALTER TABLE public.cash_order_events DROP CONSTRAINT IF EXISTS cash_order_events_actor_role_check;
ALTER TABLE public.cash_order_events
  ADD CONSTRAINT cash_order_events_actor_role_check CHECK (actor_role IN ('admin', 'seller', 'system'));

DROP INDEX IF EXISTS public.order_fulfillments_courier_idx;
ALTER TABLE public.order_fulfillments DROP CONSTRAINT IF EXISTS order_fulfillments_delivered_by_role_check;
ALTER TABLE public.order_fulfillments
  DROP COLUMN IF EXISTS delivered_by_role,
  DROP COLUMN IF EXISTS delivered_by,
  DROP COLUMN IF EXISTS courier_assigned_at,
  DROP COLUMN IF EXISTS courier_id;

DROP TABLE IF EXISTS public.seller_couriers;

COMMIT;
