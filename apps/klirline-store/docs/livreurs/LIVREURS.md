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

## Invitation par lien + tableau de bord (KLI-12, migration `20261205070000_courier_invitations.sql`)

**Parcours**
1. Le vendeur (onglet Livraisons → « Mes livreurs ») crée un lien : nom, téléphone/WhatsApp, e-mail **facultatif**.
   Le lien `https://klirline.com/livreur/invitation/<jeton>` s'affiche **une seule fois** avec les boutons Copier et WhatsApp.
   Valable 7 jours, usage unique, régénérable (l'ancien lien meurt) et révocable (« Annuler »).
2. Le livreur ouvre le lien : page publique avec le nom de la boutique, puis « Créer mon compte » (nom, téléphone facultatif,
   e-mail, mot de passe — Supabase Auth) ou « J'ai déjà un compte » (connexion). La connexion par SMS n'est pas activée sur
   le projet Supabase (`external_phone_enabled=false`).
3. Après connexion, `accept_courier_invitation(jeton)` valide le jeton côté serveur et lie le compte au vendeur (plus de
   contrainte « même e-mail »). Un livreur peut accepter plusieurs vendeurs.
4. `/livreur` : compteurs (à récupérer, en cours, livrés aujourd'hui, Cash à encaisser), onglets À livrer / Retours à
   collecter / Historique, colis groupés par vendeur (boutique, point de retrait + Itinéraire, appel, horaires), filtre vendeur,
   recherche (n°, client, produit, code-barres).
5. Par colis : étape **« J'ai récupéré le colis chez le vendeur »** (heure enregistrée ; un colis payé passe à `shipped`),
   puis remise avec signature + photo (+ Cash) comme avant.

**Sécurité** : seul le hachage SHA-256 du jeton est stocké (colonne illisible par les rôles API) ; 20 jetons inconnus / 10 min /
appelant puis blocage temporaire ; `get_courier_invitation` est la seule fonction ouverte à `anon` et ne renvoie que le nom de
boutique + l'état ; RLS stricte inchangée ; garde-fou `paid_out` non touché.

**Rollback** : `supabase/rollbacks/20261205070000_courier_invitations.rollback.sql`.
