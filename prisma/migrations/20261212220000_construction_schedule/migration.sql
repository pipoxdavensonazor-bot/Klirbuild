-- Planning des équipes, sous-traitants et chantiers (additive).
-- Safe for `prisma migrate deploy`: the table, indexes, and foreign keys
-- are created only when they are not already present.

CREATE TABLE IF NOT EXISTS "ConstructionScheduleAssignment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "employeeId" TEXT,
    "subcontractorId" TEXT,
    "title" TEXT NOT NULL,
    "roleOrTrade" TEXT,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "allDay" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConstructionScheduleAssignment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CSA_company_dates_idx" ON "ConstructionScheduleAssignment"("companyId", "startDate", "endDate");
CREATE INDEX IF NOT EXISTS "CSA_company_job_idx" ON "ConstructionScheduleAssignment"("companyId", "jobId");
CREATE INDEX IF NOT EXISTS "CSA_company_employee_status_idx" ON "ConstructionScheduleAssignment"("companyId", "employeeId", "status");
CREATE INDEX IF NOT EXISTS "CSA_company_sub_status_idx" ON "ConstructionScheduleAssignment"("companyId", "subcontractorId", "status");
CREATE INDEX IF NOT EXISTS "CSA_company_status_idx" ON "ConstructionScheduleAssignment"("companyId", "status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionScheduleAssignment_companyId_fkey'
  ) THEN
    ALTER TABLE "ConstructionScheduleAssignment"
      ADD CONSTRAINT "ConstructionScheduleAssignment_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionScheduleAssignment_jobId_fkey'
  ) THEN
    ALTER TABLE "ConstructionScheduleAssignment"
      ADD CONSTRAINT "ConstructionScheduleAssignment_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionScheduleAssignment_employeeId_fkey'
  ) THEN
    ALTER TABLE "ConstructionScheduleAssignment"
      ADD CONSTRAINT "ConstructionScheduleAssignment_employeeId_fkey"
      FOREIGN KEY ("employeeId") REFERENCES "EmployeeProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionScheduleAssignment_subcontractorId_fkey'
  ) THEN
    ALTER TABLE "ConstructionScheduleAssignment"
      ADD CONSTRAINT "ConstructionScheduleAssignment_subcontractorId_fkey"
      FOREIGN KEY ("subcontractorId") REFERENCES "ConstructionSubcontractor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionScheduleAssignment_createdById_fkey'
  ) THEN
    ALTER TABLE "ConstructionScheduleAssignment"
      ADD CONSTRAINT "ConstructionScheduleAssignment_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
