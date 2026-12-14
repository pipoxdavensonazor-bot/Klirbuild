-- Coordonnées de paiement par entreprise (Interac, virement bancaire, instructions).
-- Additive et idempotente : une nouvelle table, aucune colonne existante modifiée.

CREATE TABLE IF NOT EXISTS "CompanyPaymentSettings" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "interacEmail" TEXT,
    "interacAutodeposit" BOOLEAN NOT NULL DEFAULT false,
    "interacQuestion" TEXT,
    "interacAnswer" TEXT,
    "bankBeneficiary" TEXT,
    "bankInstitutionName" TEXT,
    "bankInstitutionNumber" TEXT,
    "bankTransitNumber" TEXT,
    "bankAccountNumber" TEXT,
    "paymentInstructions" TEXT,
    "stripeConnectAccountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CompanyPaymentSettings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CompanyPaymentSettings_companyId_key" ON "CompanyPaymentSettings"("companyId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CompanyPaymentSettings_companyId_fkey') THEN
    ALTER TABLE "CompanyPaymentSettings"
      ADD CONSTRAINT "CompanyPaymentSettings_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
