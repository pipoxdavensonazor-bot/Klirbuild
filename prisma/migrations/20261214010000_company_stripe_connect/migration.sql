-- Stripe Connect (comptes Express) : statut du compte connecté par entreprise.
-- Additive et idempotente : nouvelles colonnes avec valeurs par défaut + index unique.

ALTER TABLE "CompanyPaymentSettings" ADD COLUMN IF NOT EXISTS "stripeConnectChargesEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CompanyPaymentSettings" ADD COLUMN IF NOT EXISTS "stripeConnectPayoutsEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CompanyPaymentSettings" ADD COLUMN IF NOT EXISTS "stripeConnectDetailsSubmitted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CompanyPaymentSettings" ADD COLUMN IF NOT EXISTS "stripeConnectStatusUpdatedAt" TIMESTAMP(3);

-- Un compte connecté ne peut appartenir qu'à une seule entreprise (NULL autorisé plusieurs fois).
CREATE UNIQUE INDEX IF NOT EXISTS "CompanyPaymentSettings_stripeConnectAccountId_key" ON "CompanyPaymentSettings"("stripeConnectAccountId");
