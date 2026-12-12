import { Prisma } from "@prisma/client/wasm";
import { hasDatabase } from "@/lib/auth/auth-service";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { prisma } from "@/lib/db";
import {
  buildJobCostingReport,
  cleanText,
  costLaborEntries,
  hoursForEntry,
  isCompanyId,
  isEntityId,
  isJobExpenseCategory,
  isPurchaseOrderStatus,
  isVendorStatus,
  receiptHrefFromKey,
  receiptKeyForCompany,
  RECEIPT_CONTENT_TYPES,
  RECEIPT_MAX_BYTES,
  roundMoney,
  sanitizeReceiptName,
  validateExpense,
  validatePurchaseOrder,
  validateVendor,
  type ExpenseInput,
  type ExpenseRecord,
  type JobCostingSnapshot,
  type LaborEmployee,
  type LaborEntry,
  type LaborPayslip,
  type PurchaseOrderInput,
  type PurchaseOrderLine,
  type PurchaseOrderRecord,
  type UnlinkedTimeEntry,
  type VendorInput,
  type VendorRecord,
} from "@/lib/construction/job-costing";

type Fail = { error: string };

function fail(error: string): Fail {
  return { error };
}

async function gate(companyId: string): Promise<Fail | null> {
  if (!isCompanyId(companyId)) return fail("Entreprise requise.");
  if (!hasDatabase()) return fail(DATABASE_REQUIRED_MESSAGE);
  return null;
}

function num(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (
    value &&
    typeof value === "object" &&
    "toNumber" in value &&
    typeof (value as { toNumber?: unknown }).toNumber === "function"
  ) {
    const parsed = (value as { toNumber: () => number }).toNumber();
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function dec(value: number): Prisma.Decimal {
  return new Prisma.Decimal(roundMoney(value).toFixed(2));
}

function logWriteFailure(error: unknown) {
  const code =
    error instanceof Prisma.PrismaClientKnownRequestError && /^P\d{4}$/.test(error.code)
      ? error.code
      : "unknown";
  console.error(`job-costing write failed (${code})`);
}

function writeError(error: unknown, duplicate: string): Fail {
  logWriteFailure(error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return fail(duplicate);
    if (error.code === "P2003") return fail("Référence invalide.");
  }
  return fail("Enregistrement impossible.");
}

function emptyToNull(value: string): string | null {
  return value ? value : null;
}

function parseLines(value: unknown): PurchaseOrderLine[] {
  if (!Array.isArray(value)) return [];
  const lines: PurchaseOrderLine[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const description = cleanText(record.description, 300);
    if (!description) continue;
    const quantity = num(record.quantity);
    const unitCost = num(record.unitCost);
    const amount = num(record.amount);
    lines.push({
      description,
      quantity,
      unitCost,
      amount: amount > 0 ? roundMoney(amount) : roundMoney(quantity * unitCost),
    });
  }
  return lines;
}

function vendorFromRow(row: {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  taxNumber: string | null;
  notes: string | null;
  status: string;
}): VendorRecord {
  return {
    id: row.id,
    name: row.name,
    contactName: row.contactName ?? "",
    email: row.email ?? "",
    phone: row.phone ?? "",
    taxNumber: row.taxNumber ?? "",
    notes: row.notes ?? "",
    status: isVendorStatus(row.status) ? row.status : "inactive",
  };
}

function purchaseOrderFromRow(row: {
  id: string;
  number: string;
  jobId: string;
  vendorId: string;
  status: string;
  expectedDelivery: string | null;
  notes: string | null;
  subtotal: unknown;
  taxAmount: unknown;
  total: unknown;
  linesJson: unknown;
  job?: { number: string; name: string; companyId: string } | null;
  vendor?: { name: string; companyId: string } | null;
}, companyId: string): PurchaseOrderRecord | null {
  if (row.job && row.job.companyId !== companyId) return null;
  if (row.vendor && row.vendor.companyId !== companyId) return null;
  return {
    id: row.id,
    number: row.number,
    jobId: row.jobId,
    jobNumber: row.job?.number ?? "",
    jobName: row.job?.name ?? "",
    vendorId: row.vendorId,
    vendorName: row.vendor?.name ?? "",
    status: isPurchaseOrderStatus(row.status) ? row.status : "draft",
    expectedDelivery: row.expectedDelivery,
    notes: row.notes ?? "",
    subtotal: num(row.subtotal),
    taxAmount: num(row.taxAmount),
    total: num(row.total),
    lines: parseLines(row.linesJson),
  };
}

function expenseFromRow(row: {
  id: string;
  jobId: string;
  vendorId: string | null;
  purchaseOrderId: string | null;
  category: string;
  amount: unknown;
  expenseDate: string;
  description: string;
  receiptName: string | null;
  receiptMimeType: string | null;
  receiptSizeBytes: number | null;
  receiptStorageKey: string | null;
  job?: { number: string; name: string; companyId: string } | null;
  vendor?: { name: string; companyId: string } | null;
  purchaseOrder?: { number: string; companyId: string } | null;
}, companyId: string): ExpenseRecord | null {
  if (row.job && row.job.companyId !== companyId) return null;
  if (row.vendor && row.vendor.companyId !== companyId) return null;
  if (row.purchaseOrder && row.purchaseOrder.companyId !== companyId) return null;
  const category = isJobExpenseCategory(row.category) ? row.category : "other";
  const href = row.receiptStorageKey
    ? receiptHrefFromKey(row.receiptStorageKey, companyId)
    : null;
  return {
    id: row.id,
    jobId: row.jobId,
    jobNumber: row.job?.number ?? "",
    jobName: row.job?.name ?? "",
    vendorId: row.vendorId,
    vendorName: row.vendor?.name ?? null,
    purchaseOrderId: row.purchaseOrderId,
    purchaseOrderNumber: row.purchaseOrder?.number ?? null,
    category,
    amount: num(row.amount),
    expenseDate: row.expenseDate,
    description: row.description,
    receipt: row.receiptStorageKey
      ? {
          name: row.receiptName || "reçu",
          mimeType: row.receiptMimeType || "application/octet-stream",
          sizeBytes: row.receiptSizeBytes ?? 0,
          href,
        }
      : null,
  };
}

const poInclude = {
  job: { select: { number: true, name: true, companyId: true } },
  vendor: { select: { name: true, companyId: true } },
} as const;

const expenseInclude = {
  job: { select: { number: true, name: true, companyId: true } },
  vendor: { select: { name: true, companyId: true } },
  purchaseOrder: { select: { number: true, companyId: true } },
} as const;

async function reloadVendor(companyId: string, id: string) {
  const row = await prisma.constructionVendor.findFirst({ where: { id, companyId } });
  if (!row) return fail("Fournisseur introuvable.");
  return { vendor: vendorFromRow(row) };
}

async function reloadPurchaseOrder(companyId: string, id: string) {
  const row = await prisma.constructionPurchaseOrder.findFirst({
    where: { id, companyId },
    include: poInclude,
  });
  if (!row) return fail("Bon de commande introuvable.");
  const purchaseOrder = purchaseOrderFromRow(row, companyId);
  if (!purchaseOrder) return fail("Bon de commande introuvable.");
  return { purchaseOrder };
}

async function reloadExpense(companyId: string, id: string) {
  const row = await prisma.constructionJobExpense.findFirst({
    where: { id, companyId },
    include: expenseInclude,
  });
  if (!row) return fail("Dépense introuvable.");
  const expense = expenseFromRow(row, companyId);
  if (!expense) return fail("Dépense introuvable.");
  return { expense };
}

async function assertJob(companyId: string, jobId: string) {
  const job = await prisma.constructionJob.findFirst({
    where: { id: jobId, companyId },
    select: { id: true },
  });
  if (!job) return fail("Chantier introuvable.");
  return null;
}

async function assertVendor(companyId: string, vendorId: string) {
  const vendor = await prisma.constructionVendor.findFirst({
    where: { id: vendorId, companyId },
    select: { id: true },
  });
  if (!vendor) return fail("Fournisseur introuvable.");
  return null;
}

export async function listVendors(companyId: string) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  const rows = await prisma.constructionVendor.findMany({
    where: { companyId },
    orderBy: { name: "asc" },
  });
  return { vendors: rows.map(vendorFromRow) };
}

export async function createVendor(companyId: string, input: Parameters<typeof validateVendor>[0]) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  const parsed = validateVendor(input);
  if (!parsed.ok) return fail(parsed.error);
  try {
    const created = await prisma.constructionVendor.create({
      data: vendorData(companyId, parsed.value),
    });
    return reloadVendor(companyId, created.id);
  } catch (error) {
    return writeError(error, "Ce fournisseur existe déjà.");
  }
}

function vendorData(companyId: string, value: VendorInput) {
  return {
    companyId,
    name: value.name,
    contactName: emptyToNull(value.contactName),
    email: emptyToNull(value.email),
    phone: emptyToNull(value.phone),
    taxNumber: emptyToNull(value.taxNumber),
    notes: emptyToNull(value.notes),
    status: value.status,
  };
}

export async function updateVendor(
  companyId: string,
  id: string,
  input: Parameters<typeof validateVendor>[0]
) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Fournisseur introuvable.");
  const existing = await prisma.constructionVendor.findFirst({ where: { id, companyId } });
  if (!existing) return fail("Fournisseur introuvable.");
  const parsed = validateVendor({
    name: input.name ?? existing.name,
    contactName: input.contactName ?? existing.contactName ?? "",
    email: input.email ?? existing.email ?? "",
    phone: input.phone ?? existing.phone ?? "",
    taxNumber: input.taxNumber ?? existing.taxNumber ?? "",
    notes: input.notes ?? existing.notes ?? "",
    status: input.status ?? existing.status,
  });
  if (!parsed.ok) return fail(parsed.error);
  try {
    const updated = await prisma.constructionVendor.updateMany({
      where: { id, companyId },
      data: vendorData(companyId, parsed.value),
    });
    if (updated.count === 0) return fail("Fournisseur introuvable.");
    return reloadVendor(companyId, id);
  } catch (error) {
    return writeError(error, "Ce fournisseur existe déjà.");
  }
}

export async function deleteVendor(companyId: string, id: string) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Fournisseur introuvable.");
  const existing = await prisma.constructionVendor.findFirst({
    where: { id, companyId },
    select: { id: true },
  });
  if (!existing) return fail("Fournisseur introuvable.");
  const orders = await prisma.constructionPurchaseOrder.count({
    where: { companyId, vendorId: id },
  });
  if (orders > 0) {
    return fail("Ce fournisseur a des bons de commande. Réassignez-les avant de supprimer.");
  }
  const deleted = await prisma.constructionVendor.deleteMany({ where: { id, companyId } });
  if (deleted.count === 0) return fail("Fournisseur introuvable.");
  return { ok: true as const };
}

async function assertPurchaseOrderRefs(companyId: string, value: PurchaseOrderInput) {
  const job = await assertJob(companyId, value.jobId);
  if (job) return job;
  return assertVendor(companyId, value.vendorId);
}

function purchaseOrderData(companyId: string, value: PurchaseOrderInput) {
  return {
    companyId,
    number: value.number,
    jobId: value.jobId,
    vendorId: value.vendorId,
    status: value.status,
    expectedDelivery: value.expectedDelivery,
    notes: emptyToNull(value.notes),
    subtotal: dec(value.subtotal),
    taxAmount: dec(value.taxAmount),
    total: dec(value.total),
    linesJson: value.lines as unknown as Prisma.InputJsonValue,
  };
}

export async function createPurchaseOrder(
  companyId: string,
  input: Parameters<typeof validatePurchaseOrder>[0]
) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  const parsed = validatePurchaseOrder(input);
  if (!parsed.ok) return fail(parsed.error);
  const refs = await assertPurchaseOrderRefs(companyId, parsed.value);
  if (refs) return refs;
  try {
    const created = await prisma.constructionPurchaseOrder.create({
      data: purchaseOrderData(companyId, parsed.value),
    });
    return reloadPurchaseOrder(companyId, created.id);
  } catch (error) {
    return writeError(error, "Ce numéro de bon de commande existe déjà.");
  }
}

export async function updatePurchaseOrder(
  companyId: string,
  id: string,
  input: Parameters<typeof validatePurchaseOrder>[0]
) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Bon de commande introuvable.");
  const existing = await prisma.constructionPurchaseOrder.findFirst({
    where: { id, companyId },
  });
  if (!existing) return fail("Bon de commande introuvable.");
  const parsed = validatePurchaseOrder({
    number: input.number ?? existing.number,
    jobId: input.jobId ?? existing.jobId,
    vendorId: input.vendorId ?? existing.vendorId,
    status: input.status ?? existing.status,
    expectedDelivery:
      input.expectedDelivery !== undefined ? input.expectedDelivery : existing.expectedDelivery,
    notes: input.notes ?? existing.notes ?? "",
    taxAmount: input.taxAmount ?? num(existing.taxAmount),
    lines: input.lines ?? parseLines(existing.linesJson),
  });
  if (!parsed.ok) return fail(parsed.error);
  if (parsed.value.jobId !== existing.jobId) {
    const linkedElsewhere = await prisma.constructionJobExpense.count({
      where: { companyId, purchaseOrderId: id, NOT: { jobId: parsed.value.jobId } },
    });
    if (linkedElsewhere > 0) {
      return fail("Ce bon de commande a des dépenses. Retirez-les avant de changer de chantier.");
    }
  }
  const refs = await assertPurchaseOrderRefs(companyId, parsed.value);
  if (refs) return refs;
  try {
    const updated = await prisma.constructionPurchaseOrder.updateMany({
      where: { id, companyId },
      data: purchaseOrderData(companyId, parsed.value),
    });
    if (updated.count === 0) return fail("Bon de commande introuvable.");
    return reloadPurchaseOrder(companyId, id);
  } catch (error) {
    return writeError(error, "Ce numéro de bon de commande existe déjà.");
  }
}

export async function deletePurchaseOrder(companyId: string, id: string) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Bon de commande introuvable.");
  const deleted = await prisma.constructionPurchaseOrder.deleteMany({
    where: { id, companyId },
  });
  if (deleted.count === 0) return fail("Bon de commande introuvable.");
  return { ok: true as const };
}

async function assertExpenseRefs(companyId: string, value: ExpenseInput) {
  const job = await assertJob(companyId, value.jobId);
  if (job) return job;
  if (value.vendorId) {
    const vendor = await assertVendor(companyId, value.vendorId);
    if (vendor) return vendor;
  }
  if (value.purchaseOrderId) {
    const order = await prisma.constructionPurchaseOrder.findFirst({
      where: { id: value.purchaseOrderId, companyId, jobId: value.jobId },
      select: { id: true },
    });
    if (!order) return fail("Bon de commande introuvable pour ce chantier.");
  }
  return null;
}

function expenseData(companyId: string, value: ExpenseInput) {
  return {
    companyId,
    jobId: value.jobId,
    vendorId: value.vendorId,
    purchaseOrderId: value.purchaseOrderId,
    category: value.category,
    amount: dec(value.amount),
    expenseDate: value.expenseDate,
    description: value.description,
  };
}

export async function createExpense(
  companyId: string,
  input: Parameters<typeof validateExpense>[0]
) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  const parsed = validateExpense(input);
  if (!parsed.ok) return fail(parsed.error);
  const refs = await assertExpenseRefs(companyId, parsed.value);
  if (refs) return refs;
  try {
    const created = await prisma.constructionJobExpense.create({
      data: expenseData(companyId, parsed.value),
    });
    return reloadExpense(companyId, created.id);
  } catch (error) {
    return writeError(error, "Dépense impossible à enregistrer.");
  }
}

export async function updateExpense(
  companyId: string,
  id: string,
  input: Parameters<typeof validateExpense>[0]
) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Dépense introuvable.");
  const existing = await prisma.constructionJobExpense.findFirst({
    where: { id, companyId },
  });
  if (!existing) return fail("Dépense introuvable.");
  const parsed = validateExpense({
    jobId: input.jobId ?? existing.jobId,
    vendorId: input.vendorId !== undefined ? input.vendorId : existing.vendorId,
    purchaseOrderId:
      input.purchaseOrderId !== undefined ? input.purchaseOrderId : existing.purchaseOrderId,
    category: input.category ?? existing.category,
    amount: input.amount ?? num(existing.amount),
    expenseDate: input.expenseDate ?? existing.expenseDate,
    description: input.description ?? existing.description,
  });
  if (!parsed.ok) return fail(parsed.error);
  const refs = await assertExpenseRefs(companyId, parsed.value);
  if (refs) return refs;
  try {
    const updated = await prisma.constructionJobExpense.updateMany({
      where: { id, companyId },
      data: expenseData(companyId, parsed.value),
    });
    if (updated.count === 0) return fail("Dépense introuvable.");
    return reloadExpense(companyId, id);
  } catch (error) {
    return writeError(error, "Dépense impossible à enregistrer.");
  }
}

export async function deleteExpense(companyId: string, id: string) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Dépense introuvable.");
  const deleted = await prisma.constructionJobExpense.deleteMany({
    where: { id, companyId },
  });
  if (deleted.count === 0) return fail("Dépense introuvable.");
  return { ok: true as const };
}

export async function findExpenseForCompany(companyId: string, id: string) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Dépense introuvable.");
  const row = await prisma.constructionJobExpense.findFirst({
    where: { id, companyId },
    select: { id: true },
  });
  if (!row) return fail("Dépense introuvable.");
  return { id: row.id };
}

export async function attachExpenseReceipt(
  companyId: string,
  id: string,
  meta: { name: string; mimeType: string; sizeBytes: number; storageKey: string }
) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Dépense introuvable.");
  if (!RECEIPT_CONTENT_TYPES.has(meta.mimeType)) {
    return fail("Format accepté : JPEG, PNG, WebP, GIF ou PDF.");
  }
  if (!Number.isFinite(meta.sizeBytes) || meta.sizeBytes <= 0 || meta.sizeBytes > RECEIPT_MAX_BYTES) {
    return fail("Taille max 10 Mo.");
  }
  if (!receiptKeyForCompany(companyId, meta.storageKey)) {
    return fail("Clé de reçu invalide.");
  }
  const href = receiptHrefFromKey(meta.storageKey, companyId);
  const updated = await prisma.constructionJobExpense.updateMany({
    where: { id, companyId },
    data: {
      receiptName: sanitizeReceiptName(meta.name),
      receiptMimeType: meta.mimeType,
      receiptSizeBytes: Math.round(meta.sizeBytes),
      receiptStorageKey: meta.storageKey,
      receiptUrl: href,
    },
  });
  if (updated.count === 0) return fail("Dépense introuvable.");
  return reloadExpense(companyId, id);
}

export async function clearExpenseReceipt(companyId: string, id: string) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(id)) return fail("Dépense introuvable.");
  const updated = await prisma.constructionJobExpense.updateMany({
    where: { id, companyId },
    data: {
      receiptName: null,
      receiptMimeType: null,
      receiptSizeBytes: null,
      receiptStorageKey: null,
      receiptUrl: null,
    },
  });
  if (updated.count === 0) return fail("Dépense introuvable.");
  return reloadExpense(companyId, id);
}

export async function linkTimeEntry(
  companyId: string,
  timeEntryId: string,
  jobId: string | null
) {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (!isEntityId(timeEntryId)) return fail("Entrée de temps introuvable.");
  if (jobId !== null && !isEntityId(jobId)) return fail("Chantier introuvable.");
  const entry = await prisma.timeEntry.findFirst({
    where: { id: timeEntryId, companyId, employee: { companyId } },
    select: { id: true },
  });
  if (!entry) return fail("Entrée de temps introuvable.");
  if (jobId) {
    const job = await assertJob(companyId, jobId);
    if (job) return job;
  }
  const updated = await prisma.timeEntry.updateMany({
    where: { id: timeEntryId, companyId },
    data: { constructionJobId: jobId },
  });
  if (updated.count === 0) return fail("Entrée de temps introuvable.");
  return { ok: true as const };
}

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

export async function getJobCostingSnapshot(
  companyId: string,
  jobId?: string
): Promise<JobCostingSnapshot | Fail> {
  const blocked = await gate(companyId);
  if (blocked) return blocked;
  if (jobId && !isEntityId(jobId)) return fail("Chantier introuvable.");

  const jobWhere = { companyId, ...(jobId ? { id: jobId } : {}) };
  const scopedJob = { companyId, ...(jobId ? { jobId } : {}) };

  const [jobs, estimates, changeOrders, expenses, purchaseOrders, vendors, linkedEntries, unlinked] =
    await Promise.all([
      prisma.constructionJob.findMany({
        where: jobWhere,
        select: {
          id: true,
          number: true,
          name: true,
          clientName: true,
          contractValue: true,
          budgetCost: true,
        },
        orderBy: { number: "asc" },
      }),
      prisma.constructionEstimate.findMany({
        where: scopedJob,
        select: { jobId: true, status: true, total: true },
      }),
      prisma.constructionChangeOrder.findMany({
        where: scopedJob,
        select: { jobId: true, status: true, amount: true },
      }),
      prisma.constructionJobExpense.findMany({
        where: scopedJob,
        include: expenseInclude,
        orderBy: { expenseDate: "desc" },
      }),
      prisma.constructionPurchaseOrder.findMany({
        where: scopedJob,
        include: poInclude,
        orderBy: { createdAt: "desc" },
      }),
      prisma.constructionVendor.findMany({
        where: { companyId },
        orderBy: { name: "asc" },
      }),
      prisma.timeEntry.findMany({
        where: {
          companyId,
          constructionJobId: jobId ? jobId : { not: null },
          employee: { companyId },
        },
        select: {
          id: true,
          constructionJobId: true,
          employeeId: true,
          clockInAt: true,
          clockOutAt: true,
          hoursWorked: true,
          breakMinutes: true,
          totalPauseMs: true,
          employee: {
            select: { id: true, name: true, companyId: true, hourlyRate: true, overtimeRate: true },
          },
        },
      }),
      prisma.timeEntry.findMany({
        where: { companyId, constructionJobId: null, employee: { companyId } },
        select: {
          id: true,
          clockInAt: true,
          clockOutAt: true,
          hoursWorked: true,
          breakMinutes: true,
          totalPauseMs: true,
          employee: { select: { name: true, companyId: true } },
        },
        orderBy: { clockInAt: "desc" },
        take: 40,
      }),
    ]);

  const employeeIds = [
    ...new Set(
      linkedEntries
        .filter((entry) => entry.employee.companyId === companyId && entry.constructionJobId)
        .map((entry) => entry.employeeId)
    ),
  ];
  const payslips = employeeIds.length
    ? await prisma.payslip.findMany({
        where: {
          companyId,
          employeeId: { in: employeeIds },
          status: { in: ["approved", "paid"] },
        },
        select: {
          employeeId: true,
          periodStart: true,
          periodEnd: true,
          regularHours: true,
          overtimeHours: true,
          grossPay: true,
          status: true,
        },
      })
    : [];

  const laborEntries: LaborEntry[] = [];
  const employees: LaborEmployee[] = [];
  const employeeNames: Record<string, string> = {};
  const seenEmployees = new Set<string>();
  for (const entry of linkedEntries) {
    if (entry.employee.companyId !== companyId || !entry.constructionJobId) continue;
    laborEntries.push({
      timeEntryId: entry.id,
      jobId: entry.constructionJobId,
      employeeId: entry.employeeId,
      clockInAt: asIso(entry.clockInAt),
      clockOutAt: entry.clockOutAt ? asIso(entry.clockOutAt) : null,
      hoursWorked: entry.hoursWorked == null ? null : num(entry.hoursWorked),
      breakMinutes: entry.breakMinutes,
      totalPauseMs: entry.totalPauseMs,
    });
    employeeNames[entry.employeeId] = entry.employee.name;
    if (!seenEmployees.has(entry.employeeId)) {
      seenEmployees.add(entry.employeeId);
      employees.push({
        id: entry.employeeId,
        hourlyRate: num(entry.employee.hourlyRate),
        overtimeRate: num(entry.employee.overtimeRate),
      });
    }
  }

  const laborPayslips: LaborPayslip[] = payslips.map((slip) => ({
    employeeId: slip.employeeId,
    periodStart: asIso(slip.periodStart),
    periodEnd: asIso(slip.periodEnd),
    regularHours: num(slip.regularHours),
    overtimeHours: num(slip.overtimeHours),
    grossPay: num(slip.grossPay),
    status: slip.status,
  }));

  const summaries = buildJobCostingReport({
    jobs: jobs.map((job) => ({
      id: job.id,
      number: job.number,
      name: job.name,
      clientName: job.clientName,
      contractValue: num(job.contractValue),
      budgetCost: num(job.budgetCost),
    })),
    estimates: estimates.map((estimate) => ({
      jobId: estimate.jobId,
      status: estimate.status,
      total: num(estimate.total),
    })),
    changeOrders: changeOrders.map((order) => ({
      jobId: order.jobId,
      status: order.status,
      amount: num(order.amount),
    })),
    expenses: expenses.map((expense) => ({
      jobId: expense.jobId,
      purchaseOrderId: expense.purchaseOrderId,
      category: expense.category,
      amount: num(expense.amount),
    })),
    purchaseOrders: purchaseOrders.map((order) => ({
      id: order.id,
      jobId: order.jobId,
      status: order.status,
      total: num(order.total),
    })),
    laborLines: costLaborEntries({
      entries: laborEntries,
      employees,
      payslips: laborPayslips,
      employeeNames,
    }),
  });

  const unlinkedTimeEntries: UnlinkedTimeEntry[] = unlinked
    .filter((entry) => entry.employee.companyId === companyId)
    .map((entry) => ({
      id: entry.id,
      employeeName: entry.employee.name,
      clockInAt: asIso(entry.clockInAt),
      hours: hoursForEntry({
        hoursWorked: entry.hoursWorked == null ? null : num(entry.hoursWorked),
        clockInAt: asIso(entry.clockInAt),
        clockOutAt: entry.clockOutAt ? asIso(entry.clockOutAt) : null,
        breakMinutes: entry.breakMinutes,
        totalPauseMs: entry.totalPauseMs,
      }),
    }));

  return {
    summaries,
    vendors: vendors.map(vendorFromRow),
    purchaseOrders: purchaseOrders
      .map((row) => purchaseOrderFromRow(row, companyId))
      .filter((row): row is PurchaseOrderRecord => row !== null),
    expenses: expenses
      .map((row) => expenseFromRow(row, companyId))
      .filter((row): row is ExpenseRecord => row !== null),
    unlinkedTimeEntries,
  };
}
