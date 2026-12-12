-- Punch list and SST / CNESST records (additive).
-- Safe for `prisma migrate deploy`: tables, indexes, and foreign keys
-- are created only when they are not already present.

CREATE TABLE IF NOT EXISTS "ConstructionPunchItem" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "subcontractorId" TEXT,
    "assignedUserId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "status" TEXT NOT NULL DEFAULT 'open',
    "dueDate" DATE,
    "resolvedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "photoKey" TEXT,
    "photoMimeType" TEXT,
    "photoFileName" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConstructionPunchItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ConstructionSafetyRecord" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "recordDate" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "severity" TEXT,
    "participantsCount" INTEGER,
    "checklistJson" TEXT,
    "correctiveActions" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConstructionSafetyRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ConstructionPunchItem_photoKey_key" ON "ConstructionPunchItem"("photoKey");
CREATE INDEX IF NOT EXISTS "ConstructionPunchItem_companyId_jobId_idx" ON "ConstructionPunchItem"("companyId", "jobId");
CREATE INDEX IF NOT EXISTS "ConstructionPunchItem_companyId_status_idx" ON "ConstructionPunchItem"("companyId", "status");
CREATE INDEX IF NOT EXISTS "ConstructionPunchItem_companyId_priority_idx" ON "ConstructionPunchItem"("companyId", "priority");
CREATE INDEX IF NOT EXISTS "ConstructionPunchItem_companyId_subcontractorId_idx" ON "ConstructionPunchItem"("companyId", "subcontractorId");
CREATE INDEX IF NOT EXISTS "ConstructionSafetyRecord_companyId_jobId_idx" ON "ConstructionSafetyRecord"("companyId", "jobId");
CREATE INDEX IF NOT EXISTS "ConstructionSafetyRecord_companyId_type_idx" ON "ConstructionSafetyRecord"("companyId", "type");
CREATE INDEX IF NOT EXISTS "ConstructionSafetyRecord_companyId_status_idx" ON "ConstructionSafetyRecord"("companyId", "status");
CREATE INDEX IF NOT EXISTS "ConstructionSafetyRecord_companyId_recordDate_idx" ON "ConstructionSafetyRecord"("companyId", "recordDate");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPunchItem_companyId_fkey'
  ) THEN
    ALTER TABLE "ConstructionPunchItem"
      ADD CONSTRAINT "ConstructionPunchItem_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPunchItem_jobId_fkey'
  ) THEN
    ALTER TABLE "ConstructionPunchItem"
      ADD CONSTRAINT "ConstructionPunchItem_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPunchItem_subcontractorId_fkey'
  ) THEN
    ALTER TABLE "ConstructionPunchItem"
      ADD CONSTRAINT "ConstructionPunchItem_subcontractorId_fkey"
      FOREIGN KEY ("subcontractorId") REFERENCES "ConstructionSubcontractor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPunchItem_assignedUserId_fkey'
  ) THEN
    ALTER TABLE "ConstructionPunchItem"
      ADD CONSTRAINT "ConstructionPunchItem_assignedUserId_fkey"
      FOREIGN KEY ("assignedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPunchItem_verifiedById_fkey'
  ) THEN
    ALTER TABLE "ConstructionPunchItem"
      ADD CONSTRAINT "ConstructionPunchItem_verifiedById_fkey"
      FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionPunchItem_createdById_fkey'
  ) THEN
    ALTER TABLE "ConstructionPunchItem"
      ADD CONSTRAINT "ConstructionPunchItem_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionSafetyRecord_companyId_fkey'
  ) THEN
    ALTER TABLE "ConstructionSafetyRecord"
      ADD CONSTRAINT "ConstructionSafetyRecord_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionSafetyRecord_jobId_fkey'
  ) THEN
    ALTER TABLE "ConstructionSafetyRecord"
      ADD CONSTRAINT "ConstructionSafetyRecord_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionSafetyRecord_createdById_fkey'
  ) THEN
    ALTER TABLE "ConstructionSafetyRecord"
      ADD CONSTRAINT "ConstructionSafetyRecord_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
