-- Payslip payment date, email delivery, and the journal link used to keep
-- "mark as paid" idempotent. Additive only so `prisma migrate deploy` can
-- apply this on databases that already have Payslip rows.

ALTER TABLE "Payslip" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'CAD';
ALTER TABLE "Payslip" ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP(3);
ALTER TABLE "Payslip" ADD COLUMN IF NOT EXISTS "emailSentAt" TIMESTAMP(3);
ALTER TABLE "Payslip" ADD COLUMN IF NOT EXISTS "emailError" TEXT;
ALTER TABLE "Payslip" ADD COLUMN IF NOT EXISTS "paymentJournalId" TEXT;

CREATE INDEX IF NOT EXISTS "Payslip_companyId_status_idx" ON "Payslip"("companyId", "status");
