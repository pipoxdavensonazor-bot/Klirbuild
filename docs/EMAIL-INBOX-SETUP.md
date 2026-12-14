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

Ne pas modifier les MX / SPF / DMARC de `klirline.ca` ni ajouter de catch-all sur `klirline.ca`.
