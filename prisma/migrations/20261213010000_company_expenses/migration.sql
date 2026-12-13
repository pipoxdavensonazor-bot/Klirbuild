-- Dépenses & Achats du compte (scan de factures + écriture comptable automatique).
-- Additive and idempotent so `prisma migrate deploy` stays safe on replay.

CREATE TABLE IF NOT EXISTS "CompanyExpense" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "createdById" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'expense',
    "status" TEXT NOT NULL DEFAULT 'recorded',
    "vendorName" TEXT NOT NULL,
    "invoiceNumber" TEXT,
    "expenseDate" TEXT NOT NULL,
    "description" TEXT,
    "notes" TEXT,
    "category" TEXT NOT NULL DEFAULT 'other',
    "subtotalAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "gstAmount" DECIMAL(14,2),
    "qstAmount" DECIMAL(14,2),
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'CAD',
    "paymentMethod" TEXT NOT NULL DEFAULT 'card',
    "projectId" TEXT,
    "receiptFileName" TEXT,
    "receiptMimeType" TEXT,
    "receiptSizeBytes" INTEGER,
    "receiptStorageKey" TEXT,
    "receiptUrl" TEXT,
    "debitAccountCode" TEXT NOT NULL,
    "creditAccountCode" TEXT NOT NULL,
    "journalEntryId" TEXT,
    "taxJournalEntryId" TEXT,
    "postedAt" TIMESTAMP(3),
    "scanSource" TEXT NOT NULL DEFAULT 'manual',
    "scanConfidence" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CompanyExpense_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CompanyExpense_journalEntryId_key" ON "CompanyExpense"("journalEntryId");
CREATE UNIQUE INDEX IF NOT EXISTS "CompanyExpense_taxJournalEntryId_key" ON "CompanyExpense"("taxJournalEntryId");
CREATE INDEX IF NOT EXISTS "CompanyExpense_companyId_expenseDate_idx" ON "CompanyExpense"("companyId", "expenseDate");
CREATE INDEX IF NOT EXISTS "CompanyExpense_companyId_kind_idx" ON "CompanyExpense"("companyId", "kind");
CREATE INDEX IF NOT EXISTS "CompanyExpense_companyId_category_idx" ON "CompanyExpense"("companyId", "category");
CREATE INDEX IF NOT EXISTS "CompanyExpense_companyId_projectId_idx" ON "CompanyExpense"("companyId", "projectId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CompanyExpense_companyId_fkey') THEN
    ALTER TABLE "CompanyExpense"
      ADD CONSTRAINT "CompanyExpense_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CompanyExpense_projectId_fkey') THEN
    ALTER TABLE "CompanyExpense"
      ADD CONSTRAINT "CompanyExpense_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "ConstructionJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
