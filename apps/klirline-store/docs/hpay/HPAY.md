# HPay — KlirMarket

Référence officielle (lue le 2026-11-28) : https://developers.hpay.cash/passerelle.php?lang=fr  
Référence API : https://developers.hpay.cash/reference.php?lang=fr

État au 2026-11-29 : migrations appliquées, secrets test posés, `hpay-payment` et `checkout-create` déployés sur KlirlineCore, `HPAY_CURRENCY=CAD`. Production frontend non déployée (PR #84 non fusionnée).

## Encaissement

`POST https://api.hpay.cash/checkout/` depuis le serveur uniquement.

- `action: "create"` : session valable 30 minutes, montant en chaîne à 2 décimales, `transaction_id` = UUID de commande, `marchant_id` (orthographe officielle).
- Réponse typique : `session_id` (`cs_test_…` en mode test), `url` (`https://pay.hpay.cash/?s=…`), `amount`, `currency` (devise du compte ; doit être égale à `HPAY_CURRENCY`, CAD en test au 2026-11-29), `embed_allowed_origins`.
- `action: "retrieve"` : état de la session. Payé seulement si `status` est `paid` et que `transaction_id`, `amount` et `currency` correspondent aux valeurs HPay enregistrées sur la commande (`hpay_amount` / `hpay_currency`), pas au total HTG.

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
| `HPAY_CURRENCY` | non (mais serveur) | Devise d'encaissement attendue : `USD` (défaut) ou `CAD` |
| `HPAY_FX_MIN_HTG_PER_USD` / `HPAY_FX_MAX_HTG_PER_USD` | non | Bornes plausibles HTG/USD (défauts 80 / 200), pas un taux |
| `HPAY_FX_MIN_HTG_PER_CAD` / `HPAY_FX_MAX_HTG_PER_CAD` | non | Bornes plausibles HTG/CAD (défauts 60 / 150), pas un taux |

Seules les bornes de la devise `HPAY_CURRENCY` sont lues (`HPAY_FX_MIN_HTG_PER_<DEVISE>`).

Jamais dans `VITE_*`, le frontend, Git ou les logs.

Mode test : demander une carte de test au support HPay. L'argent ne bouge pas, les opérations sont enregistrées. Passer en live seulement quand la vérification de signature fonctionne.


## Devise et taux HTG par unité

Le catalogue et le total de commande restent en HTG (`payment_currency` = HTG). La devise d'encaissement HPay vient de `HPAY_CURRENCY` : `USD` (défaut) ou `CAD`. Le compte HPay test encaisse aujourd'hui en CAD, donc la production est en `HPAY_CURRENCY=CAD` en attendant le passage du compte en USD. Pour revenir à USD, changer seulement ce secret (aucun code à modifier).

À la création de session, `hpay-payment` convertit le total HTG : `montant = ceil((HTG / taux) * 100) / 100`, chaîne à 2 décimales, où `taux` = HTG pour 1 unité de `HPAY_CURRENCY`. Aucun montant venu du navigateur n'est utilisé.

Sources du taux (gratuites, sans clé), dans l'ordre :

1. Taux de référence officiel BRH (HTG/USD) : https://www.brh.ht/politique-monetaire/taux-de-change/ (HTML, pas d'API JSON officielle).
   - USD : taux BRH direct (`brh-reference`).
   - CAD : taux croisé `brh-cross-open-er-api` = HTG/USD BRH ÷ CAD par USD (`rates.CAD` de https://open.er-api.com/v6/latest/USD). Sa date de publication est la plus ancienne des deux sources.
2. Repli : `https://open.er-api.com/v6/latest/<DEVISE>`, champ `rates.HTG` (`open-er-api`).

Frankfurter a été retiré : il ne publie pas HTG (vérifié le 2026-11-29, `/currencies` sans HTG, `/latest?from=CAD&to=HTG` → 404).

Valeurs observées le 2026-11-29 (open.er-api) : 131,07 HTG/USD et 92,28 HTG/CAD. La BRH n'était pas joignable depuis la box ce jour-là.

Le taux est mis en cache environ 1 h, par devise (mémoire + table `hpay_fx_quotes`, colonne `currency`). Un taux d'une devise n'est jamais réutilisé pour une autre. Si le rafraîchissement échoue, un cache de moins de 48 h et dans la plage de la devise peut encore servir. Sinon le paiement HPay est refusé. Aucun taux n'est inventé.

Colonnes de commande : `hpay_amount`, `hpay_currency`, `fx_rate_htg_per_unit` (HTG pour 1 unité de `fx_currency`), `fx_currency`, `fx_source`, `fx_fetched_at`. `fx_rate_htg_per_usd` est conservée et n'est remplie que pour un encaissement USD (migration `20261129050000_hpay_fx_currency.sql`).

Si HPay renvoie une autre devise que `HPAY_CURRENCY`, la session n'est pas proposée et le règlement est refusé. Le journal écrit seulement `hpay_currency_mismatch`, sans trace ni secret.

`GET /functions/v1/hpay-payment/rate` renvoie `{ rate, currency, source, fetchedAt }`. Le front affiche « ≈ X <currency> » avec la devise renvoyée, jamais codée en dur. Cet aperçu n'est pas une preuve de paiement.

## Déploiement parent, après accord

1. SQL `supabase/migrations/20261129020000_hpay_checkout.sql`, `20261129030000_hpay_fx.sql`, `20261129040000_hpay_orders_prereqs.sql` puis `20261129050000_hpay_fx_currency.sql` sur `whybbqeeqpkbkatnkjjc`
2. Poser les secrets **test**
3. Déclarer les trois origines chez HPay
4. Déployer `checkout-create` et `hpay-payment --no-verify-jwt`
5. Déployer le frontend
6. Tester avec une carte de test, sans paiement réel tant que `HPAY_MODE=test`

Les versements vendeurs (`seller-payout`) restent sur l'API Digicel et ne sont pas modifiés ici.

## Référence par tentative

`transaction_id = <orderId>-<n>` (colonne `orders.hpay_attempt`, 1 ≤ n ≤ 999). HPay refuse un
`transaction_id` déjà utilisé : chaque nouvelle session reçoit une référence neuve (incrément
atomique avant l'appel HPay). Une session encore ouverte est réutilisée. Le règlement (`/verify`,
callback) retrouve la commande depuis la référence (`<orderId>` historique accepté) et exige la
référence de la tentative en cours (`orders.hpay_transaction_id`).


## Statut de versement vendeur (2026-12-04)

Un fulfillment ne passe à `paid_out` que si `payout_provider` (hors `cash`), `payout_reference` et
`payout_attempted_at` sont renseignés (trigger `order_fulfillments_paid_out_guard`). Le bouton vendeur
(`seller_claim_payout`) ne fait que **demander** le versement (`payout_ready`). Le marquage manuel admin
exige une note et s'écrit `payout_provider=manual_admin`, `payout_reference=manual:<uuid admin>:<epoch>`.
Les ventes HPay/Stripe/Cash n'écrivent jamais `paid_out`. Migration `20261204220000_payout_honest_status.sql`.
