# Courriels d'entreprise : From `prefixe@klirline.ca`, réponses sur `prefixe@inbox.klirline.ca`

Chaque entreprise a une adresse générée `prefixe@inbox.klirline.ca` (Paramètres → Profil entreprise).

## Envoi

- **From** : `"Nom expéditeur" <prefixe@klirline.ca>` — `klirline.ca` est déjà vérifié dans Resend.
- **Reply-To** : `prefixe@inbox.klirline.ca` — la réponse du client arrive dans la boîte KlirBuild.
- Domaine du From : `COMPANY_FROM_DOMAIN` (défaut `klirline.ca`). `COMPANY_FROM_DOMAIN=off` rétablit l'expéditeur plateforme (`EMAIL_FROM`).
- Repli sur `EMAIL_FROM` si l'entreprise n'a pas d'adresse générée (ex. Gmail) ou si le préfixe est invalide ou réservé.
- Préfixes réservés (refusés à l'enregistrement du profil et jamais utilisés dans le From) :
  contact, support, ceo, info, promotion, philippedavensonazor, billing, noreply, no-reply, admin,
  administrator, postmaster, abuse, hostmaster, mailer-daemon, webmaster, security, privacy, legal,
  sales, hello, team, mail, root, dmarc, send, bounce, bounces, klirline, klirbuild.

## Réception

Chaîne : `*@inbox.klirline.ca` → Cloudflare Email Routing → `klirbuild@estabronae.resend.app`
→ webhook Resend `https://klirline.app/api/resend/webhook` (événement `email.received`).

1. Le webhook doit être **activé** dans Resend ; son *Signing secret* (`whsec_…`) doit être dans
   `RESEND_WEBHOOK_SECRET` du Worker (`npx wrangler secret put RESEND_WEBHOOK_SECRET`).
   Plusieurs secrets peuvent être séparés par une virgule (rotation).
2. Le webhook associe le destinataire à l'entreprise (`Company.inboxEmail`), enregistre l'adresse
   générée d'origine comme destinataire (et non le relais Resend), relie la réponse au courriel
   d'origine (client, soumission, facture) et crée une notification « Nouveau courriel reçu ».
3. En cas de refus, les journaux Worker affichent `[resend-webhook] signature refusée <raison>`.

## Adresse du From (`prefixe@klirline.ca`)

Le catch-all Cloudflare de la zone `klirline.ca` transfère aussi `prefixe@klirline.ca` vers Resend.
Le webhook associe `prefixe@klirline.ca` à l'entreprise dont la boîte est `prefixe@inbox.klirline.ca`
(préfixes réservés exclus) et enregistre l'adresse d'origine comme destinataire.

## Rejouer un courriel entrant rejeté

```bash
# Simulation (aucune écriture)
RESEND_ADMIN_API_KEY=… DATABASE_URL=… npx tsx scripts/replay-inbound-email.ts <email_id>
# Enregistrement réel (idempotent : ignoré si déjà enregistré)
RESEND_ADMIN_API_KEY=… DATABASE_URL=… npx tsx scripts/replay-inbound-email.ts --apply <email_id>
```

Le script lit le courriel via l'API Resend « received emails » et le passe dans
`handleResendInboundEvent`, le même chemin que le webhook. Il n'envoie aucun courriel.

Ne pas modifier les MX / SPF / DMARC de `klirline.ca` ni ajouter de catch-all sur `klirline.ca`.

## Répondre à un message reçu (/inbox)

Bouton **Répondre** sur chaque message reçu (`src/components/inbox/inbox-page-client.tsx`) :
- À = Reply-To de l'expéditeur s'il existe, sinon son adresse From (jamais une adresse de l'entreprise ni système) ; non modifiable.
- Objet = `Re: …` sans doubler « Re: » ; corps = citation de l'original (« > »), modifiable.
- Envoi par le chemin entreprise (From `"Nom" <prefixe@klirline.ca>`, Reply-To `prefixe@inbox.klirline.ca`) avec `In-Reply-To` / `References`.
  Le Message-ID de l'original est lu chez Resend (API « received emails », par `providerId`) au moment de répondre ; il n'est pas stocké en base (aucune migration).
- La réponse est enregistrée en sortant (`EmailMessage`) avec le même client / soumission / facture ; la conversation (même correspondant + même objet) s'affiche dans le détail.
- API : `GET|POST /api/inbox/[id]/reply` — `crm:read` pour préparer, `crm:write` pour envoyer ; `companyId` toujours pris de la session.
- Limites : pas de pièces jointes dans les réponses, pas de Cc/Cci, un seul destinataire.
