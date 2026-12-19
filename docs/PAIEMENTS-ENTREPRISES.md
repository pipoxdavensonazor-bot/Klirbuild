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
- **Vide par défaut = personne** sur le compte plateforme (les entreprises avec un compte Connect actif passent par Connect, voir 4 bis) : sinon le bouton « Payer en ligne » est masqué et le lien Stripe n'est plus ajouté aux courriels de facture.
- Serveur : l'action `stripe_checkout` de `POST /api/invoices/:id` répond **403** avec un message clair pour toute entreprise non listée (aucun appel Stripe, aucune lecture de facture).
- **Ne change rien** pour les abonnements KlirBuild (facturation, portail) : ils restent sur le compte Stripe de Philippe.
- Sur Cloudflare, la variable se définit comme `COMPANY_FROM_DOMAIN` (secret Worker) — voir `scripts/cloudflare-secrets.mjs` :

```bash
printf '%s' "id_entreprise_1,id_entreprise_2" | npx wrangler secret put PLATFORM_STRIPE_INVOICE_COMPANY_IDS
```

Un secret évite que `wrangler deploy` écrase la valeur (contrairement à une variable du tableau de bord absente de `wrangler.jsonc`). Changer la valeur prend effet au prochain démarrage du Worker (redéployer ou republier le secret).

## 4 bis. Stripe Connect — chaque entreprise encaisse sur son propre compte

### Fonctionnement

- Comptes **Express** (pays **CA**, devise **CAD**), onboarding **hébergé par Stripe** (Account Links).
- **Paramètres → Entreprise → « Comment vos clients vous paient » → Paiement par carte — Stripe** :
  - **Connecter mon compte Stripe** : crée le compte Express au besoin (métadonnée `companyId`) et redirige vers l'onboarding ;
  - retour : `/settings?stripe_connect=return` (le statut est relu chez Stripe) ; lien expiré : `/api/stripe/connect/refresh` régénère un lien ;
  - statut : **Non connecté**, **Inscription incomplète**, **Actif** (`charges_enabled` ; `payouts_enabled` affiché) ;
  - **Tableau de bord Stripe** (login link Express, quand l'inscription est soumise) et **Déconnecter** (le compte Stripe n'est pas supprimé : l'entreprise garde ses fonds et son historique).
- Permission `company:manage` pour connecter / déconnecter / ouvrir le tableau de bord ; companyId toujours issu de la session ; un compte `acct_…` est **unique** en base (index unique) ; l'identifiant n'est jamais renvoyé en entier au navigateur (`acct_…1234`).

### Choix de la route au paiement d'une facture (`resolveInvoiceStripeRoute`)

1. Entreprise dans `PLATFORM_STRIPE_INVOICE_COMPANY_IDS` → **compte de la plateforme** (Adm Klirbuild, inchangé).
2. Sinon, compte Connect avec `charges_enabled` → **charge de destination** : la session Checkout est créée sur la plateforme avec `payment_intent_data.on_behalf_of` + `transfer_data.destination` = compte de l'entreprise. L'entreprise est le marchand affiché ; l'argent lui est transféré. Commission optionnelle `application_fee_amount` = `STRIPE_CONNECT_APPLICATION_FEE_BPS` (points de base, 100 = 1 %, **0 par défaut**, plafonnée à 2000 = 20 %).
3. Sinon → **403** et bouton « Payer en ligne » masqué.

Pourquoi la charge de destination plutôt que la charge directe : la session et le paiement vivent sur la plateforme, donc **le webhook existant** reçoit `checkout.session.completed` et la page de retour `/api/stripe/checkout-session` fonctionne sans changement ; c'est le modèle recommandé par Stripe pour les comptes Express. Les frais Stripe sont débités de la plateforme (puis la commission éventuelle est retenue) — à prendre en compte dans le choix de la commission.

Débit préautorisé (ACSS) : **non inclus** (paiement asynchrone, mandat, événements `checkout.session.async_payment_*`) — à ajouter plus tard.

### Webhooks

- **Endpoint plateforme** (existant) : `https://klirline.app/api/stripe/webhook`, secret `STRIPE_WEBHOOK_SECRET`. Ajouter l'événement `account.updated` est facultatif ; `checkout.session.completed` couvre déjà les paiements Connect (charges de destination) → facture marquée payée et Payment créé (`method = stripe_connect`), de façon idempotente (recherche par PaymentIntent / session avant création).
- **Endpoint Connect** (nouveau, **obligatoire** pour le statut) : dans Stripe, un endpoint « Événements sur les comptes connectés » a **son propre secret de signature** → `STRIPE_CONNECT_WEBHOOK_SECRET`. Même URL `https://klirline.app/api/stripe/webhook` : la route vérifie la signature avec l'un ou l'autre secret. Événements : `account.updated`, `account.application.deauthorized`.
- Par sécurité, un `checkout.session.completed` émis **sur** un compte connecté (champ `account`) est ignoré : seuls les paiements créés par la plateforme marquent une facture payée.

### Étapes dans le tableau de bord Stripe (compte Klirline Inc., mode live)

1. **Activer Connect** : Dashboard → *Connect* → *Commencer* ; choisir la plateforme « marketplace / plateforme SaaS », comptes **Express**, pays **Canada**.
2. **Profil de la plateforme** : compléter le questionnaire Connect (activité, description de KlirBuild, URL https://klirline.app), accepter les conditions ; vérifier que les **charges de destination / `on_behalf_of`** sont autorisées pour le Canada.
3. **Image de marque** (Connect → Paramètres → Image de marque) : nom « KlirBuild », logo, couleur — affichés pendant l'onboarding Express.
4. **Webhook Connect** : Développeurs → Webhooks → *Ajouter un endpoint* → « Écouter les événements sur les **comptes connectés** » → URL `https://klirline.app/api/stripe/webhook` → événements `account.updated`, `account.application.deauthorized` → copier le secret `whsec_…` dans le secret Worker `STRIPE_CONNECT_WEBHOOK_SECRET`.
5. (Facultatif) Ajouter `account.updated` à l'endpoint plateforme existant.
6. Tester d'abord en **mode test** (clé `sk_test_`) avec un compte Express de test avant d'ouvrir aux clients.

### Variables (secrets Worker)

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Secret de l'endpoint webhook Connect | vide (statut mis à jour seulement au retour d'onboarding) |
| `STRIPE_CONNECT_APPLICATION_FEE_BPS` | Commission plateforme en points de base | `0` |
| `PLATFORM_STRIPE_INVOICE_COMPANY_IDS` | Entreprises encaissant sur le compte plateforme | Adm Klirbuild en prod |

## 5. Base de données

Migration Connect `20261214010000_company_stripe_connect` (additive, idempotente) : colonnes `stripeConnectChargesEnabled`, `stripeConnectPayoutsEnabled`, `stripeConnectDetailsSubmitted` (booléens, défaut false), `stripeConnectStatusUpdatedAt`, et index unique sur `stripeConnectAccountId`.


Migration additive et idempotente `20261213220000_company_payment_settings` : crée la table `CompanyPaymentSettings` (1 ligne par entreprise, unique sur `companyId`, suppression en cascade). Aucune colonne existante n'est modifiée. Appliquée par `prisma migrate deploy` lors du déploiement Cloudflare. Tant qu'elle n'est pas appliquée, la lecture échoue silencieusement (aucun bloc « Comment payer ») ; l'enregistrement renvoie une erreur.

## 6. Tests

`payment-details.test.ts` (validation, bloc, échappement HTML, modes), `stripe-invoice-access.test.ts` (liste blanche, refus du checkout), `api/invoices/[id]/route.test.ts` (403), `api/company/payment-settings/route.test.ts` (permissions, isolation entre entreprises), `invoice-payment-info.test.ts` (courriel + garde Stripe), `client-payment-service.test.ts` (modes manuels).
