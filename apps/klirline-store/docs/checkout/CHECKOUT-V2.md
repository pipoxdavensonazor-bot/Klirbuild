# Checkout v2 — HPay, Stripe, Cash · retrait ou livraison

Demande de Philippe (29 nov. 2026). Projet KlirlineCore `whybbqeeqpkbkatnkjjc`.

## Moyens de paiement proposés

Ordre d'affichage : **HPay** (défaut), **Carte · Stripe**, **Cash · espèces**.

- Stripe : Stripe Checkout sans `payment_method_types` (méthodes dynamiques du tableau de bord Stripe). Logos affichés : Visa, Mastercard, American Express, Discover, Apple Pay, Google Pay, Link. Les wallets n'apparaissent chez Stripe que s'ils sont activés dans le compte Stripe et compatibles avec l'appareil.
- Logos : `public/payment-icons/`, SVG de [activemerchant/payment_icons](https://github.com/activemerchant/payment_icons) (Shopify, MIT, voir `MIT-LICENSE`). `link.svg` est un badge typographique maison (vert Link), pas un fichier officiel Stripe.
- MonCash / NatCash : **plus proposés dans l'interface**. Fonctions, colonnes, retours de paiement et `checkout-create` les acceptent toujours (commandes existantes, frontend production actuel).

## Mode de livraison (`orders.delivery_method`)

| Valeur | Frais | Champs obligatoires |
| --- | --- | --- |
| `shipping` (défaut, `NULL` = historique) | barème par département (`_shared/checkout-delivery.ts`) | nom, téléphone, rue, ville, département |
| `pickup` | 0 | nom, téléphone |

`checkout-create` recalcule toujours les frais et le total ; un `shipping_fee` envoyé par le client qui ne correspond pas est refusé.
En retrait, la modale affiche la boutique (nom, adresse, ville, département) via la RPC `get_pickup_shops` (vendeurs approuvés, produits publiés). Sans adresse connue, elle indique que le vendeur contactera l'acheteur.

Retrait en boutique et Cash : **un seul vendeur par commande** (une boutique, une personne qui encaisse).

## Flux Cash retenu

1. L'acheteur choisit Cash → `checkout-create` crée la commande `payment_method = 'cash'`, `status = 'pending'`. Aucun appel à un prestataire de paiement.
2. `create_cash_order_fulfillments` crée la fiche vendeur en `awaiting_cash` (« En attente des espèces »), avec `commission_amount` = 8 % et **`net_amount = 0`**, `payout_provider = 'cash'`.
3. Le vendeur remet la commande (retrait ou livraison) et encaisse le total en gourdes.
4. Le vendeur (bouton « J'ai reçu les espèces » dans la fiche livraison) ou un admin appelle `confirm_cash_payment(order_id)` : commande `completed`, `cash_received_at` / `cash_received_by` renseignés, fiche vendeur `delivered`.

Séquestre : pour Cash, Klirline ne détient pas les fonds. Le vendeur garde les espèces ; la commission 8 % reste due par le vendeur (enregistrée dans `commission_amount`). Un trigger (`order_fulfillments_cash_guard`) force `net_amount = 0` sur toute fiche d'une commande cash : `seller-payout` refuse un net ≤ 0, donc aucun versement MonCash ne peut partir pour une commande cash.

À faire plus tard : recouvrement de la commission cash, annulation d'une commande cash non retirée (aujourd'hui : admin en base), bouton admin de confirmation.

## Migration

`supabase/migrations/20261129060000_checkout_cash_pickup.sql` (additive, idempotente).

## Mise en ligne (29 nov. 2026)

- **Adresse de retrait** : table `seller_pickup_points` (migration `20261129070000`), éditée dans
  l'espace vendeur (onglet Livraisons → « Adresse de retrait ») via la RPC `seller_set_pickup_point`
  (vendeurs approuvés seulement). `get_pickup_shops` n'expose plus `business_address` (KYC) :
  adresse de retrait si renseignée, sinon ville/département + « le vendeur vous contactera ».
- **HPay « Bientôt »** : `GET /hpay-payment/rate` renvoie `available` / `mode`. Si `HPAY_MODE != live`
  et que l'origine est klirline.com, www.klirline.com ou store.klirline.com, `available=false` :
  le bouton HPay est désactivé (« Bientôt ») et Stripe est le défaut. La preview garde HPay.
  Passer `HPAY_MODE=live` suffit à réactiver HPay en production, sans rebuild.
- **Refus serveur** : `checkout-create` et `hpay-payment/create` refusent HPay depuis une origine de
  production tant que `HPAY_MODE != live`.
