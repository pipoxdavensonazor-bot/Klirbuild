/*
  Rollback de 20261205060000_store_returns (KLI-11). À exécuter tel quel (il ouvre sa transaction).

  ATTENTION : supprime les demandes de retour, leurs articles et leur journal. Si des retours
  réels existent déjà, exporter d'abord :
    SELECT * FROM public.return_requests; SELECT * FROM public.return_events;
  Les montants déjà retirés des fiches vendeur (net_amount / commission_amount) ne sont PAS remis :
  un remboursement enregistré reste un fait. Les colonnes refunded_* / payout_clawback_amount sont
  conservées si un montant non nul y figure (sinon supprimées).
  Le bucket return-photos et ses fichiers sont conservés (Storage interdit la suppression SQL des
  objets) ; seules les règles d'accès sont retirées : plus personne ne peut les lire hors service.
*/
BEGIN;

DROP POLICY IF EXISTS delivery_proofs_return_select ON storage.objects;
DROP POLICY IF EXISTS return_photos_select ON storage.objects;
DROP POLICY IF EXISTS return_photos_insert_own ON storage.objects;

DROP FUNCTION IF EXISTS public.admin_set_return_settings(integer, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.admin_record_return_refund(uuid, numeric, text, text, text, uuid);
DROP FUNCTION IF EXISTS public.seller_request_return_refund(uuid, numeric, text);
DROP FUNCTION IF EXISTS public.return_confirm_received(text, text, text);
DROP FUNCTION IF EXISTS public.courier_confirm_return_pickup(uuid, text, text);
DROP FUNCTION IF EXISTS public.get_courier_returns();
DROP FUNCTION IF EXISTS public.return_assign_courier(uuid, uuid);
DROP FUNCTION IF EXISTS public.buyer_mark_return_sent(uuid, jsonb);
DROP FUNCTION IF EXISTS public.return_ticket(uuid);
DROP FUNCTION IF EXISTS public.return_decide(uuid, boolean, text, text);
DROP FUNCTION IF EXISTS public.buyer_cancel_return(uuid);
DROP FUNCTION IF EXISTS public.buyer_create_return(uuid, jsonb, text, text, text[], text);
DROP FUNCTION IF EXISTS public._return_role(public.return_requests);
DROP FUNCTION IF EXISTS public._return_log(uuid, text, text, text, uuid, text, text);
DROP FUNCTION IF EXISTS public._return_new_rma();

DROP TABLE IF EXISTS public.return_events;
DROP TABLE IF EXISTS public.return_request_items;
DROP TABLE IF EXISTS public.return_requests;
DROP TABLE IF EXISTS public.return_settings;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.order_fulfillments
                 WHERE refunded_gross_amount <> 0 OR refunded_commission_amount <> 0 OR payout_clawback_amount <> 0) THEN
    ALTER TABLE public.order_fulfillments
      DROP COLUMN IF EXISTS refunded_gross_amount,
      DROP COLUMN IF EXISTS refunded_commission_amount,
      DROP COLUMN IF EXISTS payout_clawback_amount;
  ELSE
    RAISE NOTICE 'Colonnes refunded_* conservées : des remboursements y sont enregistrés.';
  END IF;
END $$;

COMMIT;
