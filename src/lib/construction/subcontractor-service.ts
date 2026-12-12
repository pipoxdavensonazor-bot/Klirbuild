import { Prisma } from "@prisma/client/wasm";
import { prisma } from "@/lib/db";
import {
  assessCompliance,
  summarizeCompliance,
  toIsoDate,
  type ComplianceAssessment,
  type ComplianceSummary,
  type SubcontractorOperationalStatus,
} from "@/lib/construction/subcontractor-compliance";
import {
  computeHoldback,
  planHoldbackRelease,
  type BillPaymentStatus,
  type HoldbackBreakdown,
} from "@/lib/construction/subcontractor-holdback";
import {
  RECORD_ID,
  type SubcontractorBillInput,
  type SubcontractorInput,
} from "@/lib/construction/subcontractor-input";
import type {
  ConstructionJobOption,
  HoldbackTotals,
  SubcontractorBillRecord,
  SubcontractorRecord,
} from "@/lib/construction/subcontractor-types";

export type ServiceError = {
  error: string;
  code: "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "COMPLIANCE_ACK_REQUIRED";
  compliance?: ComplianceAssessment;
};

export type {
  ConstructionJobOption,
  HoldbackTotals,
  SubcontractorBillRecord,
  SubcontractorRecord,
};

type SubRow = {
  id: string;
  companyName: string;
  trade: string;
  contactName: string;
  email: string;
  phone: string;
  rbqLicenseNumber: string;
  rbqExpiryDate: Date | null;
  insurancePolicyNumber: string;
  insuranceExpiryDate: Date | null;
  cnesstCertNumber: string;
  cnesstExpiryDate: Date | null;
  revenuQuebecExpiryDate: Date | null;
  holdbackRate: Prisma.Decimal | number | string;
  status: string;
  notes: string;
};

type BillRow = {
  id: string;
  subcontractorId: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  number: string;
  description: string;
  grossAmount: Prisma.Decimal | number | string;
  holdbackRate: Prisma.Decimal | number | string;
  holdbackAmount: Prisma.Decimal | number | string;
  netPayable: Prisma.Decimal | number | string;
  status: string;
  holdbackReleasedAt: Date | null;
};

const MISSING_SUBCONTRACTOR: ComplianceAssessment = {
  overall: "missing",
  blocksPayment: true,
  documents: {
    rbq: "missing",
    insurance: "missing",
    cnesst: "missing",
    revenuQuebec: "missing",
  },
  blockingReasons: ["Sous-traitant introuvable."],
  cautionReasons: [],
};

function decimal(value: number) {
  return new Prisma.Decimal(value.toFixed(2));
}

function toNumber(value: Prisma.Decimal | number | string) {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  return value.toNumber();
}

function notFound(message: string): ServiceError {
  return { error: message, code: "NOT_FOUND" };
}

function conflict(message: string): ServiceError {
  return { error: message, code: "CONFLICT" };
}

function complianceBlock(compliance: ComplianceAssessment): ServiceError {
  return {
    error:
      "Documents de conformité expirés, manquants ou sous-traitant inactif. Confirmez explicitement pour continuer.",
    code: "COMPLIANCE_ACK_REQUIRED",
    compliance,
  };
}

function isOperationalStatus(value: string): value is SubcontractorOperationalStatus {
  return value === "active" || value === "suspended" || value === "inactive";
}

function isBillStatus(value: string): value is BillPaymentStatus {
  return value === "pending" || value === "approved" || value === "paid";
}

function subcontractorFromRow(row: SubRow, today: Date): SubcontractorRecord {
  const status: SubcontractorOperationalStatus = isOperationalStatus(row.status)
    ? row.status
    : "inactive";
  return {
    id: row.id,
    companyName: row.companyName,
    trade: row.trade,
    contactName: row.contactName,
    email: row.email,
    phone: row.phone,
    rbqLicenseNumber: row.rbqLicenseNumber,
    rbqExpiryDate: toIsoDate(row.rbqExpiryDate),
    insurancePolicyNumber: row.insurancePolicyNumber,
    insuranceExpiryDate: toIsoDate(row.insuranceExpiryDate),
    cnesstCertNumber: row.cnesstCertNumber,
    cnesstExpiryDate: toIsoDate(row.cnesstExpiryDate),
    revenuQuebecExpiryDate: toIsoDate(row.revenuQuebecExpiryDate),
    holdbackRate: toNumber(row.holdbackRate),
    status,
    notes: row.notes,
    compliance: assessCompliance(
      {
        rbqExpiryDate: row.rbqExpiryDate,
        insuranceExpiryDate: row.insuranceExpiryDate,
        cnesstExpiryDate: row.cnesstExpiryDate,
        revenuQuebecExpiryDate: row.revenuQuebecExpiryDate,
        status,
      },
      today
    ),
  };
}

function billFromRow(
  row: BillRow,
  subcontractorName: string,
  compliance: ComplianceAssessment
): SubcontractorBillRecord {
  const status: BillPaymentStatus = isBillStatus(row.status) ? row.status : "pending";
  return {
    id: row.id,
    subcontractorId: row.subcontractorId,
    subcontractorName,
    jobId: row.jobId,
    jobNumber: row.jobNumber,
    jobName: row.jobName,
    number: row.number,
    description: row.description,
    grossAmount: toNumber(row.grossAmount),
    holdbackRate: toNumber(row.holdbackRate),
    holdbackAmount: toNumber(row.holdbackAmount),
    netPayable: toNumber(row.netPayable),
    status,
    holdbackReleasedAt: row.holdbackReleasedAt ? row.holdbackReleasedAt.toISOString() : null,
    compliance,
  };
}

function subcontractorData(companyId: string, input: SubcontractorInput) {
  return {
    companyId,
    companyName: input.companyName,
    trade: input.trade,
    contactName: input.contactName,
    email: input.email,
    phone: input.phone,
    rbqLicenseNumber: input.rbqLicenseNumber,
    rbqExpiryDate: input.rbqExpiryDate,
    insurancePolicyNumber: input.insurancePolicyNumber,
    insuranceExpiryDate: input.insuranceExpiryDate,
    cnesstCertNumber: input.cnesstCertNumber,
    cnesstExpiryDate: input.cnesstExpiryDate,
    revenuQuebecExpiryDate: input.revenuQuebecExpiryDate,
    holdbackRate: decimal(input.holdbackRate),
    status: input.status,
    notes: input.notes,
  };
}

function validId(id: string) {
  return RECORD_ID.test(id);
}

export async function listSubcontractors(
  companyId: string,
  today = new Date()
): Promise<{ subcontractors: SubcontractorRecord[]; summary: ComplianceSummary }> {
  const rows = await prisma.constructionSubcontractor.findMany({
    where: { companyId },
    orderBy: { companyName: "asc" },
  });
  const subcontractors = rows.map((row) => subcontractorFromRow(row, today));
  const summary = summarizeCompliance(
    rows.map((row) => ({
      id: row.id,
      companyName: row.companyName,
      trade: row.trade,
      rbqExpiryDate: row.rbqExpiryDate,
      insuranceExpiryDate: row.insuranceExpiryDate,
      cnesstExpiryDate: row.cnesstExpiryDate,
      revenuQuebecExpiryDate: row.revenuQuebecExpiryDate,
      status: isOperationalStatus(row.status) ? row.status : "inactive",
    })),
    today
  );
  return { subcontractors, summary };
}

export async function createSubcontractor(
  companyId: string,
  input: SubcontractorInput,
  today = new Date()
) {
  const row = await prisma.constructionSubcontractor.create({
    data: subcontractorData(companyId, input),
  });
  return { subcontractor: subcontractorFromRow(row, today) };
}

export async function updateSubcontractor(
  companyId: string,
  id: string,
  input: SubcontractorInput,
  today = new Date()
): Promise<{ subcontractor: SubcontractorRecord } | ServiceError> {
  if (!validId(id)) return notFound("Sous-traitant introuvable.");
  const updated = await prisma.constructionSubcontractor.updateMany({
    where: { id, companyId },
    data: subcontractorData(companyId, input),
  });
  if (updated.count === 0) return notFound("Sous-traitant introuvable.");
  const row = await prisma.constructionSubcontractor.findFirst({
    where: { id, companyId },
  });
  if (!row) return notFound("Sous-traitant introuvable.");
  return { subcontractor: subcontractorFromRow(row, today) };
}

export async function deleteSubcontractor(
  companyId: string,
  id: string
): Promise<{ ok: true } | ServiceError> {
  if (!validId(id)) return notFound("Sous-traitant introuvable.");
  const bills = await prisma.constructionSubcontractorBill.count({
    where: { companyId, subcontractorId: id },
  });
  if (bills > 0) {
    return conflict(
      "Impossible de supprimer : des factures sont liées à ce sous-traitant."
    );
  }
  const deleted = await prisma.constructionSubcontractor.deleteMany({
    where: { id, companyId },
  });
  if (deleted.count === 0) return notFound("Sous-traitant introuvable.");
  return { ok: true };
}

function totalsFromBills(bills: SubcontractorBillRecord[]): HoldbackTotals {
  let unreleasedAmount = 0;
  let unreleasedCount = 0;
  let releasedAmount = 0;
  for (const bill of bills) {
    if (bill.status !== "approved" && bill.status !== "paid") continue;
    if (bill.holdbackReleasedAt) {
      releasedAmount += bill.holdbackAmount;
    } else {
      unreleasedAmount += bill.holdbackAmount;
      unreleasedCount += 1;
    }
  }
  return {
    unreleasedAmount: Math.round(unreleasedAmount * 100) / 100,
    unreleasedCount,
    releasedAmount: Math.round(releasedAmount * 100) / 100,
  };
}

export async function listSubcontractorBills(companyId: string, today = new Date()) {
  const [bills, subs, jobs] = await Promise.all([
    prisma.constructionSubcontractorBill.findMany({
      where: { companyId },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.constructionSubcontractor.findMany({ where: { companyId } }),
    prisma.constructionJob.findMany({
      where: { companyId },
      select: { id: true, number: true, name: true },
      orderBy: { number: "asc" },
    }),
  ]);
  const byId = new Map(subs.map((row) => [row.id, row]));
  const records = bills.map((bill) => {
    const sub = byId.get(bill.subcontractorId);
    return billFromRow(
      bill,
      sub?.companyName ?? "Sous-traitant retiré",
      sub ? subcontractorFromRow(sub, today).compliance : MISSING_SUBCONTRACTOR
    );
  });
  const jobOptions: ConstructionJobOption[] = jobs.map((job) => ({
    id: job.id,
    number: job.number,
    name: job.name,
  }));
  return { bills: records, jobs: jobOptions, holdbacks: totalsFromBills(records) };
}

async function loadOwnedSubcontractor(companyId: string, id: string) {
  if (!validId(id)) return null;
  return prisma.constructionSubcontractor.findFirst({ where: { id, companyId } });
}

async function loadOwnedJob(companyId: string, id: string) {
  if (!validId(id)) return null;
  return prisma.constructionJob.findFirst({
    where: { id, companyId },
    select: { id: true, number: true, name: true },
  });
}

function snapshotLabel(value: string) {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 300);
}

function makeBillNumber(now: Date) {
  const day = now.toISOString().slice(0, 10).replaceAll("-", "");
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase();
  return `ST-${day}-${suffix}`;
}

async function allocateBillNumber(
  companyId: string,
  requested: string | null,
  ignoreId: string | null,
  now: Date
): Promise<string | ServiceError> {
  if (requested) {
    const existing = await prisma.constructionSubcontractorBill.findFirst({
      where: {
        companyId,
        number: requested,
        ...(ignoreId ? { NOT: { id: ignoreId } } : {}),
      },
      select: { id: true },
    });
    if (existing) return conflict("Ce numéro de facture existe déjà.");
    return requested;
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = makeBillNumber(now);
    const existing = await prisma.constructionSubcontractorBill.findFirst({
      where: { companyId, number: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  return conflict("Impossible de générer un numéro de facture.");
}

function paymentGate(
  compliance: ComplianceAssessment,
  nextStatus: BillPaymentStatus,
  previousStatus: BillPaymentStatus | null,
  acknowledgeRisk: boolean
): ServiceError | null {
  const entersPayable =
    (nextStatus === "approved" || nextStatus === "paid") &&
    previousStatus !== "paid" &&
    previousStatus !== nextStatus;
  if (!entersPayable) return null;
  if (compliance.blocksPayment && !acknowledgeRisk) return complianceBlock(compliance);
  return null;
}

async function amountsFor(
  companyId: string,
  input: SubcontractorBillInput,
  subHoldbackRate: number
): Promise<{ amounts: HoldbackBreakdown; sub: SubRow; job: { id: string; number: string; name: string } } | ServiceError> {
  const sub = await loadOwnedSubcontractor(companyId, input.subcontractorId);
  if (!sub) return notFound("Sous-traitant introuvable.");
  const job = await loadOwnedJob(companyId, input.jobId);
  if (!job) return notFound("Chantier introuvable.");
  const rate = input.holdbackRate ?? subHoldbackRate;
  const amounts = computeHoldback(input.grossAmount, rate);
  if (!amounts) return { error: "Montant ou retenue invalide.", code: "VALIDATION" };
  return { amounts, sub, job };
}

export async function createSubcontractorBill(
  companyId: string,
  input: SubcontractorBillInput,
  today = new Date()
): Promise<{ bill: SubcontractorBillRecord } | ServiceError> {
  const loaded = await loadOwnedSubcontractor(companyId, input.subcontractorId);
  if (!loaded) return notFound("Sous-traitant introuvable.");
  const subRecord = subcontractorFromRow(loaded, today);
  const gate = paymentGate(subRecord.compliance, input.status, null, input.acknowledgeRisk);
  if (gate) return gate;

  const priced = await amountsFor(companyId, input, subRecord.holdbackRate);
  if ("error" in priced) return priced;
  const number = await allocateBillNumber(companyId, input.number, null, today);
  if (typeof number !== "string") return number;

  const row = await prisma.constructionSubcontractorBill.create({
    data: {
      companyId,
      subcontractorId: priced.sub.id,
      jobId: priced.job.id,
      jobNumber: snapshotLabel(priced.job.number) || "—",
      jobName: snapshotLabel(priced.job.name) || "Chantier",
      number,
      description: input.description,
      grossAmount: decimal(priced.amounts.grossAmount),
      holdbackRate: decimal(priced.amounts.holdbackRate),
      holdbackAmount: decimal(priced.amounts.holdbackAmount),
      netPayable: decimal(priced.amounts.netPayable),
      status: input.status,
    },
  });
  return { bill: billFromRow(row, subRecord.companyName, subRecord.compliance) };
}

async function loadOwnedBill(companyId: string, id: string) {
  if (!validId(id)) return null;
  return prisma.constructionSubcontractorBill.findFirst({ where: { id, companyId } });
}

export async function updateSubcontractorBill(
  companyId: string,
  id: string,
  input: SubcontractorBillInput,
  today = new Date()
): Promise<{ bill: SubcontractorBillRecord } | ServiceError> {
  const existing = await loadOwnedBill(companyId, id);
  if (!existing || !isBillStatus(existing.status)) return notFound("Facture introuvable.");
  if (existing.status !== "pending") {
    return conflict("Cette facture n'est plus modifiable.");
  }
  const loaded = await loadOwnedSubcontractor(companyId, input.subcontractorId);
  if (!loaded) return notFound("Sous-traitant introuvable.");
  const subRecord = subcontractorFromRow(loaded, today);
  const gate = paymentGate(subRecord.compliance, input.status, existing.status, input.acknowledgeRisk);
  if (gate) return gate;
  if (input.status !== "pending") {
    return conflict("Utilisez Approuver ou Payer pour changer le statut.");
  }
  const priced = await amountsFor(companyId, input, subRecord.holdbackRate);
  if ("error" in priced) return priced;
  const number = await allocateBillNumber(companyId, input.number ?? existing.number, id, today);
  if (typeof number !== "string") return number;

  const updated = await prisma.constructionSubcontractorBill.updateMany({
    where: { id, companyId, status: "pending" },
    data: {
      subcontractorId: priced.sub.id,
      jobId: priced.job.id,
      jobNumber: snapshotLabel(priced.job.number) || "—",
      jobName: snapshotLabel(priced.job.name) || "Chantier",
      number,
      description: input.description,
      grossAmount: decimal(priced.amounts.grossAmount),
      holdbackRate: decimal(priced.amounts.holdbackRate),
      holdbackAmount: decimal(priced.amounts.holdbackAmount),
      netPayable: decimal(priced.amounts.netPayable),
    },
  });
  if (updated.count === 0) return notFound("Facture introuvable.");
  const row = await loadOwnedBill(companyId, id);
  if (!row) return notFound("Facture introuvable.");
  return { bill: billFromRow(row, subRecord.companyName, subRecord.compliance) };
}

async function transitionBill(
  companyId: string,
  id: string,
  nextStatus: "approved" | "paid",
  acknowledgeRisk: boolean,
  today: Date
): Promise<{ bill: SubcontractorBillRecord } | ServiceError> {
  const existing = await loadOwnedBill(companyId, id);
  if (!existing || !isBillStatus(existing.status)) return notFound("Facture introuvable.");
  if (existing.status === "paid" || existing.status === nextStatus) {
    const sub = await loadOwnedSubcontractor(companyId, existing.subcontractorId);
    const compliance = sub
      ? subcontractorFromRow(sub, today).compliance
      : MISSING_SUBCONTRACTOR;
    return {
      bill: billFromRow(existing, sub?.companyName ?? "Sous-traitant retiré", compliance),
    };
  }
  if (nextStatus === "approved" && existing.status !== "pending") {
    return conflict("Cette facture ne peut pas être approuvée.");
  }
  const sub = await loadOwnedSubcontractor(companyId, existing.subcontractorId);
  if (!sub) return notFound("Sous-traitant introuvable.");
  const subRecord = subcontractorFromRow(sub, today);
  const gate = paymentGate(subRecord.compliance, nextStatus, existing.status, acknowledgeRisk);
  if (gate) return gate;

  const updated = await prisma.constructionSubcontractorBill.updateMany({
    where: {
      id,
      companyId,
      status: existing.status,
      subcontractorId: existing.subcontractorId,
    },
    data: { status: nextStatus },
  });
  if (updated.count === 0) {
    return conflict("La facture a changé. Rechargez la page avant d'approuver ou de payer.");
  }
  const row = await loadOwnedBill(companyId, id);
  if (!row || row.subcontractorId !== existing.subcontractorId) {
    return conflict("La facture a changé. Rechargez la page avant d'approuver ou de payer.");
  }
  return { bill: billFromRow(row, subRecord.companyName, subRecord.compliance) };
}

export function approveSubcontractorBill(
  companyId: string,
  id: string,
  acknowledgeRisk: boolean,
  today = new Date()
) {
  return transitionBill(companyId, id, "approved", acknowledgeRisk, today);
}

export function paySubcontractorBill(
  companyId: string,
  id: string,
  acknowledgeRisk: boolean,
  today = new Date()
) {
  return transitionBill(companyId, id, "paid", acknowledgeRisk, today);
}

export async function releaseSubcontractorHoldback(
  companyId: string,
  id: string,
  acknowledgeRisk: boolean,
  today = new Date()
): Promise<{ bill: SubcontractorBillRecord; alreadyReleased: boolean } | ServiceError> {
  if (!validId(id)) return notFound("Facture introuvable.");
  const existing = await prisma.constructionSubcontractorBill.findFirst({
    where: { id, companyId },
  });
  if (!existing || !isBillStatus(existing.status)) return notFound("Facture introuvable.");

  const plan = planHoldbackRelease(existing);
  if (plan.action === "reject") return conflict(plan.error);
  if (plan.action === "already_released") {
    const sub = await loadOwnedSubcontractor(companyId, existing.subcontractorId);
    const compliance = sub
      ? subcontractorFromRow(sub, today).compliance
      : MISSING_SUBCONTRACTOR;
    return {
      bill: billFromRow(existing, sub?.companyName ?? "Sous-traitant retiré", compliance),
      alreadyReleased: true,
    };
  }

  const sub = await loadOwnedSubcontractor(companyId, existing.subcontractorId);
  if (!sub) return notFound("Sous-traitant introuvable.");
  const subRecord = subcontractorFromRow(sub, today);
  if (subRecord.compliance.blocksPayment && !acknowledgeRisk) {
    return complianceBlock(subRecord.compliance);
  }

  const updated = await prisma.constructionSubcontractorBill.updateMany({
    where: {
      id,
      companyId,
      holdbackReleasedAt: null,
      subcontractorId: existing.subcontractorId,
    },
    data: { holdbackReleasedAt: today },
  });
  const row = await prisma.constructionSubcontractorBill.findFirst({
    where: { id, companyId },
  });
  if (!row) return notFound("Facture introuvable.");
  if (updated.count === 0) {
    if (row.holdbackReleasedAt && row.subcontractorId === existing.subcontractorId) {
      return {
        bill: billFromRow(row, subRecord.companyName, subRecord.compliance),
        alreadyReleased: true,
      };
    }
    return conflict("La facture a changé. Rechargez la page avant de libérer la retenue.");
  }
  if (row.subcontractorId !== existing.subcontractorId) {
    return conflict("La facture a changé. Rechargez la page avant de libérer la retenue.");
  }
  return {
    bill: billFromRow(row, subRecord.companyName, subRecord.compliance),
    alreadyReleased: false,
  };
}
