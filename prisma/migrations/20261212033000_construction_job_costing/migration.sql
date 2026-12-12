-- Job costing: vendors, purchase orders, job expenses, and optional
-- labor attribution on TimeEntry. Additive so `prisma migrate deploy`
-- stays safe if a statement is replayed.

CREATE TABLE IF NOT EXISTS "ConstructionVendor" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "taxNumber" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConstructionVendor_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ConstructionPurchaseOrder" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "expectedDelivery" TEXT,
    "notes" TEXT,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "linesJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConstructionPurchaseOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ConstructionJobExpense" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "vendorId" TEXT,
    "purchaseOrderId" TEXT,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "expenseDate" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "receiptName" TEXT,
    "receiptMimeType" TEXT,
    "receiptSizeBytes" INTEGER,
    "receiptStorageKey" TEXT,
    "receiptUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConstructionJobExpense_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "TimeEntry" ADD COLUMN IF NOT EXISTS "constructionJobId" TEXT;

CREATE INDEX IF NOT EXISTS "ConstructionVendor_companyId_status_idx" ON "ConstructionVendor"("companyId", "status");
CREATE INDEX IF NOT EXISTS "ConstructionVendor_companyId_name_idx" ON "ConstructionVendor"("companyId", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "ConstructionPurchaseOrder_companyId_number_key" ON "ConstructionPurchaseOrder"("companyId", "number");
CREATE INDEX IF NOT EXISTS "ConstructionPurchaseOrder_companyId_jobId_idx" ON "ConstructionPurchaseOrder"("companyId", "jobId");
CREATE INDEX IF NOT EXISTS "ConstructionPurchaseOrder_companyId_status_idx" ON "ConstructionPurchaseOrder"("companyId", "status");
CREATE INDEX IF NOT EXISTS "ConstructionPurchaseOrder_companyId_vendorId_idx" ON "ConstructionPurchaseOrder"("companyId", "vendorId");
CREATE INDEX IF NOT EXISTS "ConstructionJobExpense_companyId_jobId_idx" ON "ConstructionJobExpense"("companyId", "jobId");
CREATE INDEX IF NOT EXISTS "ConstructionJobExpense_companyId_category_idx" ON "ConstructionJobExpense"("companyId", "category");
CREATE INDEX IF NOT EXISTS "ConstructionJobExpense_companyId_expenseDate_idx" ON "ConstructionJobExpense"("companyId", "expenseDate");
CREATE INDEX IF NOT EXISTS "ConstructionJobExpense_companyId_vendorId_idx" ON "ConstructionJobExpense"("companyId", "vendorId");
CREATE INDEX IF NOT EXISTS "ConstructionJobExpense_companyId_purchaseOrderId_idx" ON "ConstructionJobExpense"("companyId", "purchaseOrderId");
CREATE INDEX IF NOT EXISTS "TimeEntry_companyId_constructionJobId_idx" ON "TimeEntry"("companyId", "constructionJobId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionVendor_companyId_fkey') THEN
    ALTER TABLE "ConstructionVendor"
      ADD CONSTRAINT "ConstructionVendor_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPurchaseOrder_companyId_fkey') THEN
    ALTER TABLE "ConstructionPurchaseOrder"
      ADD CONSTRAINT "ConstructionPurchaseOrder_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPurchaseOrder_jobId_fkey') THEN
    ALTER TABLE "ConstructionPurchaseOrder"
      ADD CONSTRAINT "ConstructionPurchaseOrder_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPurchaseOrder_vendorId_fkey') THEN
    ALTER TABLE "ConstructionPurchaseOrder"
      ADD CONSTRAINT "ConstructionPurchaseOrder_vendorId_fkey"
      FOREIGN KEY ("vendorId") REFERENCES "ConstructionVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionJobExpense_companyId_fkey') THEN
    ALTER TABLE "ConstructionJobExpense"
      ADD CONSTRAINT "ConstructionJobExpense_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionJobExpense_jobId_fkey') THEN
    ALTER TABLE "ConstructionJobExpense"
      ADD CONSTRAINT "ConstructionJobExpense_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionJobExpense_vendorId_fkey') THEN
    ALTER TABLE "ConstructionJobExpense"
      ADD CONSTRAINT "ConstructionJobExpense_vendorId_fkey"
      FOREIGN KEY ("vendorId") REFERENCES "ConstructionVendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionJobExpense_purchaseOrderId_fkey') THEN
    ALTER TABLE "ConstructionJobExpense"
      ADD CONSTRAINT "ConstructionJobExpense_purchaseOrderId_fkey"
      FOREIGN KEY ("purchaseOrderId") REFERENCES "ConstructionPurchaseOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimeEntry_constructionJobId_fkey') THEN
    ALTER TABLE "TimeEntry"
      ADD CONSTRAINT "TimeEntry_constructionJobId_fkey"
      FOREIGN KEY ("constructionJobId") REFERENCES "ConstructionJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
