import {
  normalizeUploadContentType,
  sniffContentType,
} from "@/lib/security/upload-security";

export const JOB_EXPENSE_CATEGORIES = [
  "materials",
  "equipment",
  "subcontractor",
  "permits",
  "other",
] as const;

export type JobExpenseCategory = (typeof JOB_EXPENSE_CATEGORIES)[number];

export const JOB_EXPENSE_CATEGORY_LABELS: Record<JobExpenseCategory, string> = {
  materials: "Matériaux",
  equipment: "Équipement",
  subcontractor: "Sous-traitance",
  permits: "Permis",
  other: "Autre",
};

export const PO_STATUSES = ["draft", "sent", "received", "billed", "canceled"] as const;
export type PurchaseOrderStatus = (typeof PO_STATUSES)[number];

export const PO_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  draft: "Brouillon",
  sent: "Envoyé",
  received: "Reçu",
  billed: "Facturé",
  canceled: "Annulé",
};

/** Sent, received, or billed POs are commitments. Draft and canceled are not. */
export const COMMITTED_PO_STATUSES = new Set<PurchaseOrderStatus>([
  "sent",
  "received",
  "billed",
]);

export const VENDOR_STATUSES = ["active", "inactive"] as const;
export type VendorStatus = (typeof VENDOR_STATUSES)[number];

export const VENDOR_STATUS_LABELS: Record<VendorStatus, string> = {
  active: "Actif",
  inactive: "Inactif",
};

export const BUDGET_ALERTS = ["ok", "warning", "exceeded"] as const;
export type BudgetAlert = (typeof BUDGET_ALERTS)[number];

export const BUDGET_ALERT_LABELS: Record<BudgetAlert, string> = {
  ok: "Dans le budget",
  warning: "Approche du budget",
  exceeded: "Budget dépassé",
};

/** Share of budget at which a job is flagged before it is over. */
export const BUDGET_WARNING_RATIO = 0.85;

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;

export const RECEIPT_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const ACCEPTED_ESTIMATE = "accepted";
const APPROVED_CHANGE_ORDERS = new Set(["approved", "invoiced"]);
const USABLE_PAYSLIP = new Set(["approved", "paid"]);
const MAX_ENTRY_HOURS = 24;
const REGULAR_HOURS_PER_DAY = 8;
const MAX_MONEY = 999_999_999.99;
const ENTITY_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const COMPANY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PHONE_RE = /^[+0-9().\-\s]{0,40}$/;
const TAX_RE = /^[A-Za-z0-9 .\-]{0,40}$/;
const PO_NUMBER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RECEIPT_HREF_RE =
  /^\/api\/uploads\/job-costing\/([A-Za-z0-9._-]{1,64})\/([A-Za-z0-9._-]{1,80})$/;

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export type VendorInput = {
  name: string;
  contactName: string;
  email: string;
  phone: string;
  taxNumber: string;
  notes: string;
  status: VendorStatus;
};

export type PurchaseOrderLineInput = {
  description: string;
  quantity: number;
  unitCost: number;
};

export type PurchaseOrderLine = PurchaseOrderLineInput & { amount: number };

export type PurchaseOrderInput = {
  number: string;
  jobId: string;
  vendorId: string;
  status: PurchaseOrderStatus;
  expectedDelivery: string | null;
  notes: string;
  taxAmount: number;
  lines: PurchaseOrderLine[];
  subtotal: number;
  total: number;
};

export type ExpenseInput = {
  jobId: string;
  vendorId: string | null;
  purchaseOrderId: string | null;
  category: JobExpenseCategory;
  amount: number;
  expenseDate: string;
  description: string;
};

export type JobCostJob = {
  id: string;
  number: string;
  name: string;
  clientName: string;
  contractValue: number;
  budgetCost: number;
};

export type JobCostEstimate = {
  jobId: string | null;
  status: string;
  total: number;
};

export type JobCostChangeOrder = {
  jobId: string;
  status: string;
  amount: number;
};

export type JobCostExpense = {
  jobId: string;
  purchaseOrderId: string | null;
  category: string;
  amount: number;
};

export type JobCostPurchaseOrder = {
  id: string;
  jobId: string;
  status: string;
  total: number;
};

export type LaborEntry = {
  timeEntryId: string;
  jobId: string;
  employeeId: string;
  clockInAt: string;
  clockOutAt: string | null;
  hoursWorked: number | null;
  breakMinutes: number;
  totalPauseMs: number;
};

export type LaborEmployee = {
  id: string;
  hourlyRate: number;
  overtimeRate: number;
};

export type LaborPayslip = {
  employeeId: string;
  periodStart: string;
  periodEnd: string;
  regularHours: number;
  overtimeHours: number;
  grossPay: number;
  status: string;
};

export type LaborCostLine = {
  timeEntryId: string;
  jobId: string;
  employeeId: string;
  employeeName: string;
  date: string;
  hours: number;
  cost: number;
  source: "payslip" | "hourly" | "unrated";
};

export type JobCostingSummary = {
  jobId: string;
  number: string;
  name: string;
  clientName: string;
  contractValue: number;
  acceptedEstimates: number;
  approvedChangeOrders: number;
  revenue: number;
  revenueSource: "estimates" | "contract";
  budgetCost: number;
  laborCost: number;
  expenseCost: number;
  committedPurchaseOrders: number;
  actualCost: number;
  margin: number;
  marginPct: number | null;
  alert: BudgetAlert;
  expenseByCategory: Record<JobExpenseCategory, number>;
  laborLines: LaborCostLine[];
};

export type VendorRecord = {
  id: string;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  taxNumber: string;
  notes: string;
  status: VendorStatus;
};

export type PurchaseOrderRecord = {
  id: string;
  number: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  vendorId: string;
  vendorName: string;
  status: PurchaseOrderStatus;
  expectedDelivery: string | null;
  notes: string;
  subtotal: number;
  taxAmount: number;
  total: number;
  lines: PurchaseOrderLine[];
};

export type ExpenseReceipt = {
  name: string;
  mimeType: string;
  sizeBytes: number;
  href: string | null;
};

export type ExpenseRecord = {
  id: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  vendorId: string | null;
  vendorName: string | null;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  category: JobExpenseCategory;
  amount: number;
  expenseDate: string;
  description: string;
  receipt: ExpenseReceipt | null;
};

export type UnlinkedTimeEntry = {
  id: string;
  employeeName: string;
  clockInAt: string;
  hours: number;
};

export type JobCostingSnapshot = {
  summaries: JobCostingSummary[];
  vendors: VendorRecord[];
  purchaseOrders: PurchaseOrderRecord[];
  expenses: ExpenseRecord[];
  unlinkedTimeEntries: UnlinkedTimeEntry[];
};

export function toCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

export function roundMoney(value: number): number {
  return fromCents(toCents(value));
}

export function isEntityId(id: string): boolean {
  return ENTITY_ID_RE.test(id);
}

export function isCompanyId(id: string): boolean {
  return COMPANY_ID_RE.test(id);
}

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\u0000/g, "").trim().slice(0, max);
}

export function isIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function moneyField(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  const rounded = roundMoney(n);
  if (rounded < 0 || rounded > MAX_MONEY) return null;
  return rounded;
}

export function isJobExpenseCategory(value: string): value is JobExpenseCategory {
  return (JOB_EXPENSE_CATEGORIES as readonly string[]).includes(value);
}

export function isPurchaseOrderStatus(value: string): value is PurchaseOrderStatus {
  return (PO_STATUSES as readonly string[]).includes(value);
}

export function isVendorStatus(value: string): value is VendorStatus {
  return (VENDOR_STATUSES as readonly string[]).includes(value);
}

export function validateVendor(input: {
  name?: unknown;
  contactName?: unknown;
  email?: unknown;
  phone?: unknown;
  taxNumber?: unknown;
  notes?: unknown;
  status?: unknown;
}): Result<VendorInput> {
  const name = cleanText(input.name, 200);
  if (!name) return { ok: false, error: "Le nom du fournisseur est requis." };
  const email = cleanText(input.email, 200);
  if (email && !EMAIL_RE.test(email)) {
    return { ok: false, error: "Courriel du fournisseur invalide." };
  }
  const phone = cleanText(input.phone, 40);
  if (phone && !PHONE_RE.test(phone)) {
    return { ok: false, error: "Téléphone du fournisseur invalide." };
  }
  const taxNumber = cleanText(input.taxNumber, 40);
  if (taxNumber && !TAX_RE.test(taxNumber)) {
    return { ok: false, error: "Numéro de taxe invalide." };
  }
  const statusRaw = cleanText(input.status, 20) || "active";
  if (!isVendorStatus(statusRaw)) {
    return { ok: false, error: "Statut de fournisseur invalide." };
  }
  return {
    ok: true,
    value: {
      name,
      contactName: cleanText(input.contactName, 200),
      email,
      phone,
      taxNumber,
      notes: cleanText(input.notes, 4000),
      status: statusRaw,
    },
  };
}

export function pricePurchaseOrder(
  lines: PurchaseOrderLineInput[],
  taxAmount: number
): Pick<PurchaseOrderInput, "lines" | "subtotal" | "taxAmount" | "total"> {
  const priced = lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unitCost: line.unitCost,
    amount: roundMoney(line.quantity * line.unitCost),
  }));
  const subtotal = fromCents(priced.reduce((sum, line) => sum + toCents(line.amount), 0));
  const tax = roundMoney(Math.max(0, taxAmount));
  return {
    lines: priced,
    subtotal,
    taxAmount: tax,
    total: fromCents(toCents(subtotal) + toCents(tax)),
  };
}

export function validatePurchaseOrder(input: {
  number?: unknown;
  jobId?: unknown;
  vendorId?: unknown;
  status?: unknown;
  expectedDelivery?: unknown;
  notes?: unknown;
  taxAmount?: unknown;
  lines?: unknown;
}): Result<PurchaseOrderInput> {
  const number = cleanText(input.number, 40);
  if (!PO_NUMBER_RE.test(number)) {
    return { ok: false, error: "Numéro de bon de commande invalide." };
  }
  const jobId = cleanText(input.jobId, 64);
  const vendorId = cleanText(input.vendorId, 64);
  if (!isEntityId(jobId)) return { ok: false, error: "Chantier requis." };
  if (!isEntityId(vendorId)) return { ok: false, error: "Fournisseur requis." };
  const statusRaw = cleanText(input.status, 20) || "draft";
  if (!isPurchaseOrderStatus(statusRaw)) {
    return { ok: false, error: "Statut de bon de commande invalide." };
  }
  let expectedDelivery: string | null = null;
  if (input.expectedDelivery != null && cleanText(input.expectedDelivery, 20)) {
    expectedDelivery = cleanText(input.expectedDelivery, 20);
    if (!isIsoDate(expectedDelivery)) {
      return { ok: false, error: "Date de livraison invalide." };
    }
  }
  const tax = moneyField(input.taxAmount ?? 0);
  if (tax == null) return { ok: false, error: "Montant de taxes invalide." };
  if (!Array.isArray(input.lines) || input.lines.length === 0 || input.lines.length > 40) {
    return { ok: false, error: "Ajoutez entre 1 et 40 lignes." };
  }
  const lines: PurchaseOrderLineInput[] = [];
  for (const row of input.lines) {
    if (!row || typeof row !== "object") {
      return { ok: false, error: "Ligne de bon de commande invalide." };
    }
    const record = row as Record<string, unknown>;
    const description = cleanText(record.description, 300);
    if (!description) return { ok: false, error: "Chaque ligne doit avoir une description." };
    const quantity = typeof record.quantity === "number" ? record.quantity : Number(record.quantity);
    const unitCost = typeof record.unitCost === "number" ? record.unitCost : Number(record.unitCost);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) {
      return { ok: false, error: "Quantité de ligne invalide." };
    }
    const unit = moneyField(unitCost);
    if (unit == null) return { ok: false, error: "Prix unitaire invalide." };
    lines.push({
      description,
      quantity: Math.round(quantity * 1000) / 1000,
      unitCost: unit,
    });
  }
  const priced = pricePurchaseOrder(lines, tax);
  if (priced.total > MAX_MONEY) {
    return { ok: false, error: "Total du bon de commande trop élevé." };
  }
  return {
    ok: true,
    value: {
      number,
      jobId,
      vendorId,
      status: statusRaw,
      expectedDelivery,
      notes: cleanText(input.notes, 4000),
      ...priced,
    },
  };
}

export function validateExpense(input: {
  jobId?: unknown;
  vendorId?: unknown;
  purchaseOrderId?: unknown;
  category?: unknown;
  amount?: unknown;
  expenseDate?: unknown;
  description?: unknown;
}): Result<ExpenseInput> {
  const jobId = cleanText(input.jobId, 64);
  if (!isEntityId(jobId)) return { ok: false, error: "Chantier requis." };
  const vendorRaw = cleanText(input.vendorId, 64);
  const poRaw = cleanText(input.purchaseOrderId, 64);
  if (vendorRaw && !isEntityId(vendorRaw)) {
    return { ok: false, error: "Fournisseur invalide." };
  }
  if (poRaw && !isEntityId(poRaw)) {
    return { ok: false, error: "Bon de commande invalide." };
  }
  const category = cleanText(input.category, 40);
  if (!isJobExpenseCategory(category)) {
    return { ok: false, error: "Catégorie de dépense invalide." };
  }
  const amount = moneyField(input.amount);
  if (amount == null || amount <= 0) {
    return { ok: false, error: "Montant de dépense invalide." };
  }
  const expenseDate = cleanText(input.expenseDate, 20);
  if (!isIsoDate(expenseDate)) return { ok: false, error: "Date de dépense invalide." };
  const description = cleanText(input.description, 2000);
  if (!description) return { ok: false, error: "Description requise." };
  return {
    ok: true,
    value: {
      jobId,
      vendorId: vendorRaw || null,
      purchaseOrderId: poRaw || null,
      category,
      amount,
      expenseDate,
      description,
    },
  };
}

export function emptyCategoryTotals(): Record<JobExpenseCategory, number> {
  return {
    materials: 0,
    equipment: 0,
    subcontractor: 0,
    permits: 0,
    other: 0,
  };
}

/**
 * Budget alert compares actual cost to the job cost budget.
 * A zero budget with any spend is already over. Exactly 85% warns.
 * 100% and above is a dépassement.
 */
export function budgetAlert(budgetCost: number, actualCost: number): BudgetAlert {
  const budget = toCents(Math.max(0, budgetCost));
  const actual = toCents(Math.max(0, actualCost));
  if (budget <= 0) return actual > 0 ? "exceeded" : "ok";
  if (actual >= budget) return "exceeded";
  if (actual * 100 >= budget * 85) return "warning";
  return "ok";
}

export function hoursForEntry(entry: {
  hoursWorked: number | null;
  clockInAt: string;
  clockOutAt: string | null;
  breakMinutes: number;
  totalPauseMs: number;
}): number {
  if (entry.hoursWorked != null && Number.isFinite(entry.hoursWorked) && entry.hoursWorked > 0) {
    return Math.min(MAX_ENTRY_HOURS, Math.round(entry.hoursWorked * 100) / 100);
  }
  if (!entry.clockOutAt) return 0;
  const start = new Date(entry.clockInAt).getTime();
  const end = new Date(entry.clockOutAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  const pauseMs =
    Math.max(0, entry.totalPauseMs || 0) + Math.max(0, entry.breakMinutes || 0) * 60_000;
  const hours = (end - start - pauseMs) / 3_600_000;
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  // A missing clock-out that spans more than a day is not a reliable cost.
  if (hours > MAX_ENTRY_HOURS) return 0;
  return Math.round(hours * 100) / 100;
}

function isoDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function payslipHourly(slip: LaborPayslip): number | null {
  if (!USABLE_PAYSLIP.has(slip.status)) return null;
  const hours = slip.regularHours + slip.overtimeHours;
  if (!(hours > 0) || !(slip.grossPay > 0)) return null;
  return slip.grossPay / hours;
}

function payslipRateForDay(
  employeeId: string,
  day: string,
  payslips: LaborPayslip[]
): number | null {
  const matches = payslips.filter((slip) => {
    if (slip.employeeId !== employeeId) return false;
    if (payslipHourly(slip) == null) return false;
    const start = isoDay(slip.periodStart);
    const end = isoDay(slip.periodEnd);
    return Boolean(start && end && start <= day && day <= end);
  });
  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const rank = (status: string) => (status === "paid" ? 0 : 1);
    const byStatus = rank(a.status) - rank(b.status);
    if (byStatus !== 0) return byStatus;
    return isoDay(b.periodEnd).localeCompare(isoDay(a.periodEnd));
  });
  return payslipHourly(matches[0]!);
}

function mulMoney(hours: number, rate: number): number {
  return fromCents(Math.round(hours * rate * 100));
}

/**
 * Labor cost uses a covering approved/paid payslip blended rate when the
 * punch falls in that period. Otherwise it uses the employee hourly rate,
 * with overtime after 8 hours in the same UTC day across every job.
 */
export function costLaborEntries(input: {
  entries: LaborEntry[];
  employees: LaborEmployee[];
  payslips: LaborPayslip[];
  employeeNames?: Record<string, string>;
}): LaborCostLine[] {
  const employees = new Map(input.employees.map((employee) => [employee.id, employee]));
  const groups = new Map<string, LaborEntry[]>();
  for (const entry of input.entries) {
    const day = isoDay(entry.clockInAt);
    if (!entry.jobId || !entry.employeeId || !day) continue;
    const key = `${entry.employeeId}|${day}`;
    const list = groups.get(key) ?? [];
    list.push(entry);
    groups.set(key, list);
  }

  const lines: LaborCostLine[] = [];
  for (const [key, entries] of groups) {
    const [employeeId, day] = key.split("|");
    if (!employeeId || !day) continue;
    const ordered = [...entries].sort((a, b) => a.clockInAt.localeCompare(b.clockInAt));
    const payslipRate = payslipRateForDay(employeeId, day, input.payslips);
    const employee = employees.get(employeeId);
    let regularLeft = REGULAR_HOURS_PER_DAY;
    for (const entry of ordered) {
      const hours = hoursForEntry(entry);
      if (hours <= 0) continue;
      const employeeName = input.employeeNames?.[employeeId] ?? "";
      if (payslipRate != null) {
        lines.push({
          timeEntryId: entry.timeEntryId,
          jobId: entry.jobId,
          employeeId,
          employeeName,
          date: day,
          hours,
          cost: mulMoney(hours, payslipRate),
          source: "payslip",
        });
        continue;
      }
      if (!employee || !(employee.hourlyRate > 0)) {
        lines.push({
          timeEntryId: entry.timeEntryId,
          jobId: entry.jobId,
          employeeId,
          employeeName,
          date: day,
          hours,
          cost: 0,
          source: "unrated",
        });
        continue;
      }
      const regular = Math.min(hours, regularLeft);
      regularLeft = Math.max(0, regularLeft - regular);
      const overtime = Math.max(0, hours - regular);
      const overtimeRate =
        employee.overtimeRate > 0 ? employee.overtimeRate : employee.hourlyRate;
      lines.push({
        timeEntryId: entry.timeEntryId,
        jobId: entry.jobId,
        employeeId,
        employeeName,
        date: day,
        hours,
        cost: fromCents(toCents(mulMoney(regular, employee.hourlyRate)) + toCents(mulMoney(overtime, overtimeRate))),
        source: "hourly",
      });
    }
  }
  return lines;
}

function nonNegativeMoney(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return roundMoney(value);
}

export function buildJobCostingReport(input: {
  jobs: JobCostJob[];
  estimates: JobCostEstimate[];
  changeOrders: JobCostChangeOrder[];
  expenses: JobCostExpense[];
  purchaseOrders: JobCostPurchaseOrder[];
  laborLines: LaborCostLine[];
}): JobCostingSummary[] {
  return input.jobs.map((job) => {
    const accepted = input.estimates.filter(
      (estimate) =>
        estimate.jobId === job.id &&
        estimate.status === ACCEPTED_ESTIMATE &&
        estimate.total > 0
    );
    const acceptedEstimates = fromCents(
      accepted.reduce((sum, estimate) => sum + toCents(estimate.total), 0)
    );
    const approvedChangeOrders = fromCents(
      input.changeOrders
        .filter((order) => order.jobId === job.id && APPROVED_CHANGE_ORDERS.has(order.status))
        .reduce((sum, order) => sum + toCents(order.amount), 0)
    );
    const contractValue = nonNegativeMoney(job.contractValue);
    const revenueSource = acceptedEstimates > 0 ? "estimates" : "contract";
    const base = revenueSource === "estimates" ? acceptedEstimates : contractValue;
    const revenue = fromCents(toCents(base) + toCents(approvedChangeOrders));

    const jobExpenses = input.expenses.filter((expense) => expense.jobId === job.id);
    const expenseByCategory = emptyCategoryTotals();
    let expenseCostCents = 0;
    const linkedToPo = new Map<string, number>();
    for (const expense of jobExpenses) {
      const amount = nonNegativeMoney(expense.amount);
      expenseCostCents += toCents(amount);
      if (isJobExpenseCategory(expense.category)) {
        expenseByCategory[expense.category] = fromCents(
          toCents(expenseByCategory[expense.category]) + toCents(amount)
        );
      }
      if (expense.purchaseOrderId) {
        linkedToPo.set(
          expense.purchaseOrderId,
          (linkedToPo.get(expense.purchaseOrderId) ?? 0) + toCents(amount)
        );
      }
    }

    let committedCents = 0;
    for (const order of input.purchaseOrders) {
      if (order.jobId !== job.id) continue;
      if (!isPurchaseOrderStatus(order.status) || !COMMITTED_PO_STATUSES.has(order.status)) {
        continue;
      }
      const remaining = toCents(nonNegativeMoney(order.total)) - (linkedToPo.get(order.id) ?? 0);
      if (remaining > 0) committedCents += remaining;
    }

    const laborLines = input.laborLines.filter((line) => line.jobId === job.id);
    const laborCost = fromCents(laborLines.reduce((sum, line) => sum + toCents(Math.max(0, line.cost)), 0));
    const expenseCost = fromCents(expenseCostCents);
    const committedPurchaseOrders = fromCents(committedCents);
    const actualCost = fromCents(
      toCents(laborCost) + toCents(expenseCost) + toCents(committedPurchaseOrders)
    );
    const budgetCost = nonNegativeMoney(job.budgetCost);
    const margin = fromCents(toCents(revenue) - toCents(actualCost));
    const marginPct =
      toCents(revenue) > 0
        ? Math.round((toCents(margin) / toCents(revenue)) * 1000) / 10
        : null;

    return {
      jobId: job.id,
      number: job.number,
      name: job.name,
      clientName: job.clientName,
      contractValue,
      acceptedEstimates,
      approvedChangeOrders,
      revenue,
      revenueSource,
      budgetCost,
      laborCost,
      expenseCost,
      committedPurchaseOrders,
      actualCost,
      margin,
      marginPct,
      alert: budgetAlert(budgetCost, actualCost),
      expenseByCategory,
      laborLines,
    };
  });
}

function csvCell(value: string | number | null): string {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function jobCostingToCsv(rows: JobCostingSummary[]): string {
  const header = [
    "Chantier",
    "Numéro",
    "Client",
    "Revenu contractuel",
    "Budget",
    "Main-d'œuvre",
    "Dépenses",
    "Engagements PO",
    "Coût réel",
    "Marge ($)",
    "Marge (%)",
    "Alerte",
  ];
  const body = rows.map((row) => [
    row.name,
    row.number,
    row.clientName,
    row.revenue.toFixed(2),
    row.budgetCost.toFixed(2),
    row.laborCost.toFixed(2),
    row.expenseCost.toFixed(2),
    row.committedPurchaseOrders.toFixed(2),
    row.actualCost.toFixed(2),
    row.margin.toFixed(2),
    row.marginPct == null ? "" : row.marginPct.toFixed(1),
    BUDGET_ALERT_LABELS[row.alert],
  ]);
  const lines = [header, ...body].map((line) => line.map(csvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function sanitizeReceiptName(name: string): string {
  const cleaned = name.replace(/[^\w.\-() ]+/g, "_").replace(/^\.+/, "").slice(0, 120);
  return cleaned || "recu";
}

export function receiptKeyForCompany(companyId: string, key: string): boolean {
  if (!isCompanyId(companyId)) return false;
  const prefix = `job-costing/${companyId}/`;
  if (!key.startsWith(prefix)) return false;
  const rest = key.slice(prefix.length);
  if (!rest || rest.includes("..") || rest.includes("/") || rest.includes("\\")) return false;
  return /^[A-Za-z0-9._-]{1,80}$/.test(rest);
}

export function receiptHrefFromKey(key: string, companyId: string): string | null {
  if (!receiptKeyForCompany(companyId, key)) return null;
  const href = `/api/uploads/${key.split("/").map((part) => encodeURIComponent(part)).join("/")}`;
  return sanitizeReceiptHref(href);
}

/** Rebuilds a same-origin receipt path. Never returns the raw input. */
export function sanitizeReceiptHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = RECEIPT_HREF_RE.exec(raw.trim());
  if (!match) return null;
  return `/api/uploads/job-costing/${match[1]}/${match[2]}`;
}

const RECEIPT_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

export function prepareReceiptUpload(input: {
  companyId: string;
  filename: string;
  byteLength: number;
  bytes: Uint8Array;
}): Result<{ key: string; contentType: string; name: string; sizeBytes: number }> {
  if (!isCompanyId(input.companyId)) {
    return { ok: false, error: "Entreprise requise." };
  }
  if (!input.byteLength || input.byteLength < 12) {
    return { ok: false, error: "Fichier vide ou trop petit." };
  }
  if (input.byteLength > RECEIPT_MAX_BYTES || input.bytes.byteLength > RECEIPT_MAX_BYTES) {
    return { ok: false, error: "Taille max 10 Mo." };
  }
  const sniffed = sniffContentType(input.bytes);
  if (!sniffed || !RECEIPT_CONTENT_TYPES.has(sniffed)) {
    return { ok: false, error: "Format accepté : JPEG, PNG, WebP, GIF ou PDF." };
  }
  const ext = RECEIPT_EXT[sniffed];
  if (!ext) return { ok: false, error: "Format accepté : JPEG, PNG, WebP, GIF ou PDF." };
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const key = `job-costing/${input.companyId}/${suffix}.${ext}`;
  if (!receiptKeyForCompany(input.companyId, key)) {
    return { ok: false, error: "Clé de reçu invalide." };
  }
  const normalized = normalizeUploadContentType({
    declaredType: sniffed,
    key,
    bytes: input.bytes,
    allowed: RECEIPT_CONTENT_TYPES,
  });
  if (!normalized.ok) return { ok: false, error: normalized.error };
  return {
    ok: true,
    value: {
      key,
      contentType: sniffed,
      name: sanitizeReceiptName(input.filename),
      sizeBytes: input.byteLength,
    },
  };
}
