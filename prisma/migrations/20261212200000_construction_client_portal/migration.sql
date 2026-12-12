-- Client portal links, shared photos, and e-signature audit (additive).
-- Safe for `prisma migrate deploy`: tables, indexes, and foreign keys
-- are created only when they are not already present.

CREATE TABLE IF NOT EXISTS "ConstructionClientPortalLink" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL DEFAULT '',
    "label" TEXT NOT NULL DEFAULT '',
    "clientEmail" TEXT,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "showPhotos" BOOLEAN NOT NULL DEFAULT true,
    "showInvoices" BOOLEAN NOT NULL DEFAULT true,
    "allowSigning" BOOLEAN NOT NULL DEFAULT true,
    "lastViewedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConstructionClientPortalLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ConstructionClientPortalPhoto" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "portalLinkId" TEXT NOT NULL,
    "photoId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConstructionClientPortalPhoto_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ConstructionClientSignature" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "portalLinkId" TEXT NOT NULL,
    "documentType" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "signerName" TEXT NOT NULL,
    "signerEmail" TEXT NOT NULL,
    "signatureText" TEXT NOT NULL,
    "signatureData" TEXT,
    "documentSnapshotHash" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL DEFAULT '',
    "userAgent" TEXT NOT NULL DEFAULT '',
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConstructionClientSignature_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ConstructionClientPortalLink_tokenHash_key" ON "ConstructionClientPortalLink"("tokenHash");
CREATE INDEX IF NOT EXISTS "ConstructionClientPortalLink_companyId_jobId_idx" ON "ConstructionClientPortalLink"("companyId", "jobId");
CREATE INDEX IF NOT EXISTS "ConstructionClientPortalLink_companyId_revokedAt_idx" ON "ConstructionClientPortalLink"("companyId", "revokedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "ConstructionClientPortalPhoto_portalLinkId_photoId_key" ON "ConstructionClientPortalPhoto"("portalLinkId", "photoId");
CREATE INDEX IF NOT EXISTS "ConstructionClientPortalPhoto_companyId_photoId_idx" ON "ConstructionClientPortalPhoto"("companyId", "photoId");
-- Name kept under Postgres' 63-byte identifier limit (the default Prisma name is longer).
CREATE UNIQUE INDEX IF NOT EXISTS "ConstructionClientSignature_document_key" ON "ConstructionClientSignature"("companyId", "documentType", "documentId");
CREATE INDEX IF NOT EXISTS "ConstructionClientSignature_companyId_jobId_idx" ON "ConstructionClientSignature"("companyId", "jobId");
CREATE INDEX IF NOT EXISTS "ConstructionClientSignature_portalLinkId_idx" ON "ConstructionClientSignature"("portalLinkId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientPortalLink_companyId_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientPortalLink"
      ADD CONSTRAINT "ConstructionClientPortalLink_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientPortalLink_jobId_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientPortalLink"
      ADD CONSTRAINT "ConstructionClientPortalLink_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientPortalLink_createdById_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientPortalLink"
      ADD CONSTRAINT "ConstructionClientPortalLink_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientPortalPhoto_companyId_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientPortalPhoto"
      ADD CONSTRAINT "ConstructionClientPortalPhoto_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientPortalPhoto_portalLinkId_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientPortalPhoto"
      ADD CONSTRAINT "ConstructionClientPortalPhoto_portalLinkId_fkey"
      FOREIGN KEY ("portalLinkId") REFERENCES "ConstructionClientPortalLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientPortalPhoto_photoId_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientPortalPhoto"
      ADD CONSTRAINT "ConstructionClientPortalPhoto_photoId_fkey"
      FOREIGN KEY ("photoId") REFERENCES "ConstructionDailyLogPhoto"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientSignature_companyId_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientSignature"
      ADD CONSTRAINT "ConstructionClientSignature_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientSignature_jobId_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientSignature"
      ADD CONSTRAINT "ConstructionClientSignature_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "ConstructionJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ConstructionClientSignature_portalLinkId_fkey'
  ) THEN
    ALTER TABLE "ConstructionClientSignature"
      ADD CONSTRAINT "ConstructionClientSignature_portalLinkId_fkey"
      FOREIGN KEY ("portalLinkId") REFERENCES "ConstructionClientPortalLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
