# HPay — KlirMarket

Référence officielle (lue le 2026-11-28) : https://developers.hpay.cash/passerelle.php?lang=fr  
Référence API : https://developers.hpay.cash/reference.php?lang=fr

Cette branche prépare l'encaissement HPay. Elle n'applique pas la migration, ne déploie pas les fonctions et n'appelle pas l'API tant que les secrets ne sont pas posés.

## Encaissement

`POST https://api.hpay.cash/checkout/` depuis le serveur uniquement.

- `action: "create"` : session valable 30 minutes, montant en chaîne à 2 décimales, `transaction_id` = UUID de commande, `marchant_id` (orthographe officielle).
- Réponse typique : `session_id` (`cs_test_…` en mode test), `url` (`https://pay.hpay.cash/?s=…`), `amount`, `currency` (exemple officiel : HTG), `embed_allowed_origins`.
- `action: "retrieve"` : état de la session. Payé seulement si `status` est `paid` et que `transaction_id`, `amount` et `currency` correspondent à la commande.

Le formulaire est servi par HPay. Le front redirige vers `url` par défaut. L'embed SDK (`https://pay.hpay.cash/sdk/hpay.js`) reste derrière `PAYMENTS.hpayEmbed` (faux par défaut). Origines à déclarer chez HPay : `https://klirline.com`, `https://www.klirline.com`, `https://store.klirline.com`.

`return_url` et `onSucces` ne marquent pas la commande payée.

## Webhook

`POST https://whybbqeeqpkbkatnkjjc.supabase.co/functions/v1/hpay-payment/webhook`

- `X-HPay-Timestamp` : secondes Unix, écart max 5 minutes
- `X-HPay-Signature` : HMAC-SHA256 hexadécimal de `` `${timestamp}.${corps brut}` `` avec `HPAY_SECRET_KEY`
- Événement attendu : `payment.succeeded` avec `status: "paid"`

`hpay-payment` se déploie avec `--no-verify-jwt`. Cette préparation ne déploie pas.

## Secrets (noms seulement)

| Nom | Secret | Rôle |
| --- | --- | --- |
| `HPAY_API_KEY` | oui | Identifie le compte |
| `HPAY_PUBLIC_KEY` | oui | Envoyée avec chaque appel serveur |
| `HPAY_SECRET_KEY` | oui | Appels serveur + signature du callback |
| `HPAY_MERCHANT_ID` | oui | Point de vente, champ API `marchant_id` |
| `HPAY_MODE` | non (mais serveur) | `test` par défaut, `live` seulement après accord |

Jamais dans `VITE_*`, le frontend, Git ou les logs.

Mode test : demander une carte de test au support HPay. L'argent ne bouge pas, les opérations sont enregistrées. Passer en live seulement quand la vérification de signature fonctionne.

## Déploiement parent, après accord

1. SQL `supabase/migrations/20261129020000_hpay_checkout.sql` sur `whybbqeeqpkbkatnkjjc`
2. Poser les secrets **test**
3. Déclarer les trois origines chez HPay
4. Déployer `checkout-create` et `hpay-payment --no-verify-jwt`
5. Déployer le frontend
6. Tester avec une carte de test, sans paiement réel tant que `HPAY_MODE=test`

Les versements vendeurs (`seller-payout`) restent sur l'API Digicel et ne sont pas modifiés ici.
