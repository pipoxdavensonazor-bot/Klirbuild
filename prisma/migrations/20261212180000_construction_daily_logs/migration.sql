-- Daily logs and jobsite photos (additive).
-- Safe for `prisma migrate deploy`: tables, indexes, and foreign keys
-- are created only when they are not already present.

CREATE TABLE IF NOT EXISTS "ConstructionDailyLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "logDate" TEXT NOT NULL,
    "authorUserId" TEXT,
    "authorName" TEXT NOT NULL,
    "authorEmail" TEXT NOT NULL,
    "weather" TEXT NOT NULL,
    "temperatureC" DOUBLE PRECISION,
    "crewCount" INTEGER NOT NULL DEFAULT 0,
    "workersPresent" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "workCompleted" TEXT NOT NULL DEFAULT '',
    "deliveries" TEXT NOT NULL DEFAULT '',
    "delays" TEXT NOT NULL DEFAULT '',
    "safetyNotes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConstructionDailyLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ConstructionDailyLogPhoto" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "dailyLogId" TEXT,
    "storageKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "tag" TEXT NOT NULL,
    "caption" TEXT NOT NULL DEFAULT '',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "capturedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConstructionDailyLogPhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ConstructionDailyLog_companyId_jobId_logDate_idx" ON "ConstructionDailyLog"("companyId", "jobId", "logDate");
CREATE INDEX IF NOT EXISTS "ConstructionDailyLog_companyId_status_idx" ON "ConstructionDailyLog"("companyId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "ConstructionDailyLogPhoto_storageKey_key" ON "ConstructionDailyLogPhoto"("storageKey");
CREATE INDEX IF NOT EXISTS "ConstructionDailyLogPhoto_companyId_jobId_tag_idx" ON "ConstructionDailyLogPhoto"("companyId", "jobId", "tag");
CREATE INDEX IF NOT EXISTS "ConstructionDailyLogPhoto_companyId_dailyLogId_idx" ON "ConstructionDailyLogPhoto"("companyId", "dailyLogId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionDailyLog_companyId_fkey'
  ) THEN
    ALTER TABLE "ConstructionDailyLog"
      ADD CONSTRAINT "ConstructionDailyLog_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionDailyLog_jobId_fkey'
  ) THEN
    ALTER TABLE "ConstructionDailyLog"
      ADD CONSTRAINT "ConstructionDailyLog_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionDailyLog_authorUserId_fkey'
  ) THEN
    ALTER TABLE "ConstructionDailyLog"
      ADD CONSTRAINT "ConstructionDailyLog_authorUserId_fkey"
      FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionDailyLogPhoto_companyId_fkey'
  ) THEN
    ALTER TABLE "ConstructionDailyLogPhoto"
      ADD CONSTRAINT "ConstructionDailyLogPhoto_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionDailyLogPhoto_jobId_fkey'
  ) THEN
    ALTER TABLE "ConstructionDailyLogPhoto"
      ADD CONSTRAINT "ConstructionDailyLogPhoto_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionDailyLogPhoto_dailyLogId_fkey'
  ) THEN
    ALTER TABLE "ConstructionDailyLogPhoto"
      ADD CONSTRAINT "ConstructionDailyLogPhoto_dailyLogId_fkey"
      FOREIGN KEY ("dailyLogId") REFERENCES "ConstructionDailyLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
