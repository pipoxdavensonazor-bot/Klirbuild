# Paiements par entreprise — coordonnées de paiement et garde Stripe

> Objectif : chaque entreprise cliente de KlirBuild encaisse **ses propres** paiements.
> Le seul compte Stripe configuré est celui de la plateforme (Philippe) : il ne doit
> pas servir à encaisser les factures de toutes les entreprises.

## 1. Coordonnées de paiement (Paramètres → Entreprise)

Sous le profil de l'entreprise, le bloc **« Comment vos clients vous paient »** permet de renseigner :

| Mode | Champs | Validation |
| --- | --- | --- |
| Virement Interac | courriel, « dépôt automatique activé », question + réponse (optionnelles) | courriel valide (254 max) ; question 40 car. max, réponse 25 max ; question et réponse vont ensemble ; le dépôt automatique efface la Q/R |
| Virement bancaire | bénéficiaire, institution, n° d'institution, n° de transit, n° de compte | institution **3 chiffres**, transit **5 chiffres**, compte **7 à 12 chiffres** (espaces et tirets acceptés puis retirés) ; les trois numéros sont requis ensemble |
| Autres instructions | texte libre (ex. « chèque à l'ordre de… ») | 500 caractères max |

Règles :

- Tous les champs sont facultatifs ; **seuls les modes renseignés** sont affichés aux clients.
- Les données sont rattachées à l'entreprise de la **session** (`companyId` jamais lu dans l'URL ou le corps).
- Modification : permission `company:manage` (administrateur de l'entreprise, comme le profil). Lecture : `company:manage`, `billing:manage` ou `invoices:read` (pour afficher « Comment payer » dans Factures).
- Les numéros bancaires sont renvoyés **en clair** à leur propre entreprise ; ils ne sont jamais exposés avec le profil d'entreprise (`GET /api/company`).
- Aucune expression régulière sur du texte libre (pas de risque ReDoS / CodeQL).

API : `GET` / `PUT /api/company/payment-settings` (GET renvoie aussi `canEdit` et `stripeInvoiceCheckout`).

## 2. Où le bloc « Comment payer » s'affiche

- **Courriel d'envoi de facture** (HTML et texte) : méthodes renseignées + phrase « Indiquez le numéro de facture *FAC-…* comme référence de votre paiement ».
- **Page Factures** : bouton **« Comment payer »** par facture (panneau avec le numéro de facture en référence).
- **Portail client public** (lien partagé, section « Factures de progression ») : affiché seulement si les factures sont visibles sur le lien.
- Il n'existe **pas encore** de PDF de facture ni de page publique de facture standard : le bloc pourra y être ajouté avec les mêmes fonctions (`buildHowToPay`, `howToPayHtml`, `howToPayText` dans `src/lib/payments/payment-details.ts`).

## 3. Enregistrer un paiement manuel

Page **Paiements** : modes **Interac, Virement bancaire, Chèque, Comptant, Autre** (défaut : virement). Le serveur refuse tout autre mode. Les anciens paiements (`carte`, `stripe`, `manual`) gardent un libellé lisible dans l'historique.

## 4. Garde du compte Stripe de la plateforme

- Variable **`PLATFORM_STRIPE_INVOICE_COMPANY_IDS`** : identifiants d'entreprises (séparés par virgule, point-virgule, espace ou retour à la ligne) autorisées à encaisser leurs **factures** via le Stripe de la plateforme.
- **Vide par défaut = personne** : le bouton « Payer en ligne » est masqué partout et le lien Stripe n'est plus ajouté aux courriels de facture.
- Serveur : l'action `stripe_checkout` de `POST /api/invoices/:id` répond **403** avec un message clair pour toute entreprise non listée (aucun appel Stripe, aucune lecture de facture).
- **Ne change rien** pour les abonnements KlirBuild (facturation, portail) : ils restent sur le compte Stripe de Philippe.
- Sur Cloudflare, la variable se définit comme `COMPANY_FROM_DOMAIN` (secret Worker) — voir `scripts/cloudflare-secrets.mjs` :

```bash
printf '%s' "id_entreprise_1,id_entreprise_2" | npx wrangler secret put PLATFORM_STRIPE_INVOICE_COMPANY_IDS
```

Un secret évite que `wrangler deploy` écrase la valeur (contrairement à une variable du tableau de bord absente de `wrangler.jsonc`). Changer la valeur prend effet au prochain démarrage du Worker (redéployer ou republier le secret).

### Préparation Stripe Connect (non implémentée)

- `CompanyPaymentSettings.stripeConnectAccountId` est **réservé** (nullable, jamais lu ni écrit pour l'instant).
- Le point de remplacement est `resolveInvoiceStripeRoute` (`src/lib/payments/stripe-invoice-access.ts`) : il retourne aujourd'hui `{ mode: "platform" }` ou `null` ; il pourra retourner `{ mode: "connect", accountId }`, et `createInvoiceStripeCheckout` créera alors la session sur le compte connecté.

## 5. Base de données

Migration additive et idempotente `20261213220000_company_payment_settings` : crée la table `CompanyPaymentSettings` (1 ligne par entreprise, unique sur `companyId`, suppression en cascade). Aucune colonne existante n'est modifiée. Appliquée par `prisma migrate deploy` lors du déploiement Cloudflare. Tant qu'elle n'est pas appliquée, la lecture échoue silencieusement (aucun bloc « Comment payer ») ; l'enregistrement renvoie une erreur.

## 6. Tests

`payment-details.test.ts` (validation, bloc, échappement HTML, modes), `stripe-invoice-access.test.ts` (liste blanche, refus du checkout), `api/invoices/[id]/route.test.ts` (403), `api/company/payment-settings/route.test.ts` (permissions, isolation entre entreprises), `invoice-payment-info.test.ts` (courriel + garde Stripe), `client-payment-service.test.ts` (modes manuels).
