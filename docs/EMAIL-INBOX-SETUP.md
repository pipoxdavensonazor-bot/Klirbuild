# Courriels d'entreprise : envoi et réception sur `@inbox.klirline.ca`

Chaque entreprise a une adresse générée `prefixe@inbox.klirline.ca` (Paramètres → Profil entreprise).

## Envoi (From = adresse générée)

1. Resend → Domains → **Add domain** `inbox.klirline.ca` (région us-east-1), activer **Receiving**.
2. Ajouter dans Cloudflare (zone klirline.ca) les enregistrements affichés par Resend, uniquement sur le sous-domaine :
   - TXT `resend._domainkey.inbox` (DKIM)
   - MX + TXT SPF `send.inbox` (return-path)
   - MX `inbox` → `inbound-smtp.us-east-1.amazonaws.com` (priorité 10) pour la réception
     (remplace les MX Cloudflare Email Routing du sous-domaine ; ne pas toucher aux MX/SPF/DMARC de `klirline.ca`).
3. Quand le domaine est **Verified** : `npx wrangler secret put COMPANY_FROM_DOMAIN` → `inbox.klirline.ca`.
   Sans cette variable, le From reste l'expéditeur plateforme (`EMAIL_FROM`) et seul le Reply-To utilise l'adresse générée.

## Réception

1. Resend → Webhooks → endpoint `https://klirline.app/api/resend/webhook`, événement `email.received`.
2. Copier le *Signing secret* (`whsec_…`) : `npx wrangler secret put RESEND_WEBHOOK_SECRET`.
   Plusieurs secrets peuvent être séparés par une virgule (rotation).
3. Le webhook associe le destinataire à l'entreprise (`Company.inboxEmail`), relie la réponse au
   courriel d'origine (client, soumission, facture) et crée une notification « Nouveau courriel reçu ».
   En cas de refus, les journaux Worker affichent `[resend-webhook] signature refusée <raison>`.
