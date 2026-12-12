-- Sous-traitants, conformité (RBQ / CNESST / assurances / Revenu Québec)
-- et retenues contractuelles. Additive: prisma migrate deploy stays safe
-- if a table or index was already created.

CREATE TABLE IF NOT EXISTS "ConstructionSubcontractor" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "trade" TEXT NOT NULL,
    "contactName" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "rbqLicenseNumber" TEXT NOT NULL DEFAULT '',
    "rbqExpiryDate" DATE,
    "insurancePolicyNumber" TEXT NOT NULL DEFAULT '',
    "insuranceExpiryDate" DATE,
    "cnesstCertNumber" TEXT NOT NULL DEFAULT '',
    "cnesstExpiryDate" DATE,
    "revenuQuebecExpiryDate" DATE,
    "holdbackRate" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "status" TEXT NOT NULL DEFAULT 'active',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConstructionSubcontractor_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ConstructionSubcontractorBill" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "subcontractorId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "jobNumber" TEXT NOT NULL,
    "jobName" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "grossAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "holdbackRate" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "holdbackAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "netPayable" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "holdbackReleasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConstructionSubcontractorBill_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ConstructionSubcontractor_companyId_status_idx"
    ON "ConstructionSubcontractor"("companyId", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "ConstructionSubcontractorBill_companyId_number_key"
    ON "ConstructionSubcontractorBill"("companyId", "number");
CREATE INDEX IF NOT EXISTS "ConstructionSubcontractorBill_companyId_subcontractorId_idx"
    ON "ConstructionSubcontractorBill"("companyId", "subcontractorId");
CREATE INDEX IF NOT EXISTS "ConstructionSubcontractorBill_companyId_jobId_idx"
    ON "ConstructionSubcontractorBill"("companyId", "jobId");
CREATE INDEX IF NOT EXISTS "ConstructionSubcontractorBill_companyId_status_idx"
    ON "ConstructionSubcontractorBill"("companyId", "status");
CREATE INDEX IF NOT EXISTS "ConstructionSubcontractorBill_companyId_holdbackReleasedAt_idx"
    ON "ConstructionSubcontractorBill"("companyId", "holdbackReleasedAt");

DO $$
BEGIN
    ALTER TABLE "ConstructionSubcontractor"
        ADD CONSTRAINT "ConstructionSubcontractor_companyId_fkey"
        FOREIGN KEY ("companyId") REFERENCES "Company"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER TABLE "ConstructionSubcontractorBill"
        ADD CONSTRAINT "ConstructionSubcontractorBill_companyId_fkey"
        FOREIGN KEY ("companyId") REFERENCES "Company"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER TABLE "ConstructionSubcontractorBill"
        ADD CONSTRAINT "ConstructionSubcontractorBill_subcontractorId_fkey"
        FOREIGN KEY ("subcontractorId") REFERENCES "ConstructionSubcontractor"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
