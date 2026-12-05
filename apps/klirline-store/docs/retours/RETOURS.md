# Retours et remboursements — KlirMarket (KLI-11)

État au 2026-12-05 : migration appliquée en production sur accord de Philippe ; fonctions `return-refund` / `return-notify` **non déployées**, aucun secret posé.

Choix de Philippe : délai 7 jours ; frais de taxi / livreur du retour toujours à la charge du client, jamais remboursés (dit sur le formulaire, le ticket et l'e-mail) ; adresse par défaut = point de retrait du vendeur, sans repli : un vendeur sans point de retrait ne peut pas approuver ; adresse du bureau Klirline vide pour l'instant ; le vendeur ou l'admin approuve, le vendeur propose, seul l'admin rembourse ; retour possible avant livraison sur commande payée.

## Parcours

1. **Acheteur** (Mes commandes, commande payée) : « Demander un retour / remboursement ». Articles + quantités, motif
   (défectueux / non conforme / pas à la hauteur / autre), description (≥ 10 car.), 1 à 5 photos (bucket privé
   `return-photos`), mode : dépôt au bureau, taxi, ou livreur. Délai : 7 jours après la livraison (`return_settings.window_days`).
   Une demande par vendeur. Numéro unique `RET-XXXXXX` (sans 0/O/1/I).
2. **Vendeur ou admin** : approuve (adresse de retour figée : point de retrait du vendeur, sinon bureau Klirline ;
   l'admin peut forcer) ou refuse (motif obligatoire).
3. **Ticket** : page imprimable / PDF avec code-barres Code 128 du RMA, commande, articles, adresse, instructions.
   Régénérable à volonté (compteur dans le journal).
4. **Envoi** : taxi / dépôt → l'acheteur indique l'envoi (chauffeur, téléphone, plaque). Livreur → le vendeur assigne
   un livreur actif (KLI-9), qui le voit sur `/livreur` et fait signer le client à la collecte.
5. **Réception** : le vendeur ou l'admin scanne / saisit le RMA, note l'état (note obligatoire si abîmé, incomplet,
   mauvais article).
6. **Remboursement** — seulement au statut `received` :
   - le vendeur **propose** un montant ;
   - l'**admin** enregistre : manuel (espèces, virement, portefeuille ; note obligatoire), ou Stripe / HPay automatique.
   - Montant ≤ articles retournés (livraison non remboursée par défaut), cumul ≤ total de la commande.
   - Fiche vendeur : `net_amount` et `commission_amount` réduits (commission au taux de la fiche, 8 %).
     Statut de la fiche jamais modifié ; garde-fou `paid_out` intact.
   - Vendeur déjà versé (`paid_out`) : rien n'est retiré, `payout_clawback_amount` augmente et le journal signale
     `seller_already_paid`. Commission Cash déjà réglée : `commission_already_settled`.

Statuts : `requested → approved | rejected → in_transit → received → refunded | refund_partial` (+ `cancelled`).
Chaque étape est dans `return_events`.

## Remboursements par moyen de paiement

| Paiement | Automatique | Condition | Sinon |
| --- | --- | --- | --- |
| Stripe | `POST /v1/refunds` (payment_intent, part proportionnelle en cents, Idempotency-Key) | — | manuel |
| HPay | `POST /paymentRefund/` (jeton action `refund`) | **total de la commande seulement, 72 h max après paiement**, solde terminal suffisant | manuel (virement / HPay) |
| Cash | — | — | manuel, note obligatoire |
| MonCash / NatCash | — | — | manuel |

Automatique = Edge Function `return-refund`, **désactivée** tant que le secret serveur
`RETURNS_PROVIDER_REFUNDS_ENABLED` n'est pas exactement `true` (jamais en `VITE_*`). La base refuse qu'un JWT
(même admin) enregistre un remboursement Stripe/HPay : seul le rôle service le fait après succès du prestataire.
HPay : la commande n'a pas d'heure de paiement ; la fonction compte les 72 h depuis `orders.created_at` (plus strict).

## E-mails

`return-notify` (Resend, domaine klirline.ca) : demande reçue, approuvée, refusée, colis reçu, remboursé.
N'envoie rien tant que `RETURNS_EMAILS_ENABLED` ≠ `true` (journal `email_skipped`). Gabarits : `_shared/return-email.ts`.

## Déploiement (après accord de Philippe)

1. SQL `supabase/migrations/20261205060000_store_returns.sql` (rollback : `supabase/rollbacks/…rollback.sql`).
2. `admin_set_return_settings` : adresse du bureau Klirline (onglet Admin › Retours › Réglages).
3. Déployer `return-notify` puis `return-refund` (JWT vérifié, comportement par défaut).
4. Frontend.
5. Plus tard seulement : `RETURNS_EMAILS_ENABLED=true`, puis `RETURNS_PROVIDER_REFUNDS_ENABLED=true`.

Tests SQL : `supabase/tests/20261205060000_store_returns.test.sql` dans `BEGIN … ROLLBACK`.

## Limites connues

- Le versement vendeur (`seller-payout`, MonCash) ne bloque pas encore pendant un retour ouvert : à ajouter dans la
  fonction (pas par trigger, qui ferait perdre la trace d'un versement déjà parti).
