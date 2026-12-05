# Accès livreur (KLI-9)

## Vendeur — onglet Livraisons
1. « Mes livreurs » : ajouter un livreur par e-mail (+ nom, téléphone). Statut **Invité**.
2. Envoyer l'invitation (bouton « Copier l'invitation » ou WhatsApp) : le livreur crée / ouvre
   son compte klirline.com **avec cet e-mail confirmé**, puis ouvre `/livreur` → statut **Actif**.
3. Dans chaque fiche livraison : bloc « Livreur » → choisir le livreur → Enregistrer.
4. Après la remise : la fiche passe **Versement prêt**, signature + photo visibles dans la fiche.
   Le versement reste à effectuer par Klirline (le garde-fou interdit « versé » sans versement réel).
5. « Retirer » un livreur : ses livraisons non terminées lui sont retirées.

## Livreur — `/livreur` (mobile)
- Ne voit que les livraisons qui lui sont assignées par un vendeur dont il est livreur actif.
- Adresse (lien Google Maps), téléphone (bouton Appeler), articles, montant Cash à encaisser.
- Remise : nom du signataire, signature au doigt, photo facultative, note. Cash : case
  « J'ai reçu X HTG » obligatoire → commande `completed` + journal `cash_order_events`
  (`cash_confirmed_courier`, rôle `courier`). Cash multi-vendeurs : refusé (admin).
- Photo obligatoire. La fiche passe à `payout_ready` (jamais `paid_out`).

## Admin — onglet « Livreurs »
Tous les liens vendeur ↔ livreur, nombre de livraisons en cours / livrées, bouton Retirer.

## Base (migration `20261205030000_courier_access.sql`)
- Table `seller_couriers` (RLS : vendeur, livreur concerné, admin ; écritures par RPC seulement).
- `order_fulfillments.courier_id / courier_assigned_at / delivered_by / delivered_by_role`.
- RPC : `seller_invite_courier`, `courier_accept_invites`, `seller_revoke_courier`,
  `seller_assign_courier`, `get_courier_deliveries`, `courier_confirm_delivery`.
- Storage : politique `delivery_proofs_seller_select` (le vendeur lit les preuves de SES fiches).
- Rollback : `supabase/rollbacks/20261205030000_courier_access.rollback.sql`.
- Tests SQL (BEGIN … ROLLBACK) : `supabase/tests/20261205030000_courier_access.test.sql`.
