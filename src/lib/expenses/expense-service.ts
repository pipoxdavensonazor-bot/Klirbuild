import { hasDatabase } from "@/lib/auth/auth-service";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { prisma } from "@/lib/db";
import {
  receiptHrefFromKey,
  receiptKeyForCompany,
  sanitizeReceiptName,
} from "@/lib/construction/job-costing";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_KINDS,
  EXPENSE_LEDGER_ACCOUNTS,
  EXPENSE_STATUSES,
  PAYMENT_METHODS,
  SCAN_SOURCES,
  balanceDelta,
  buildExpenseJournalLines,
  expenseJournalReference,
  isEntityId,
  summarizeExpenses,
  validateExpenseInput,
  type ExpenseCategory,
  type ExpenseFilters,
  type ExpenseInput,
  type ExpenseKind,
  type ExpenseRecord,
  type ExpenseStatus,
  type ExpenseSummary,
  type PaymentMethod,
  type ScanSource,
} from "@/lib/expenses/expense-core";

type Fail = { error: string };
type Dec = { toNumber(): number } | number;
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const COMPANY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function dec(v: Dec | null | undefined): number {
  if (v === null || v === undefined) return 0;
  return typeof v === "number" ? v : v.toNumber();
}
function decOrNull(v: Dec | null | undefined): number | null {
  return v === null || v === undefined ? null : dec(v);
}
function pickOr<T extends string>(list: readonly T[], v: string, fallback: T): T {
  return (list as readonly string[]).includes(v) ? (v as T) : fallback;
}

function gate(companyId: string): Fail | null {
  if (!COMPANY_ID_RE.test(companyId)) return { error: "Entreprise requise." };
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  return null;
}

type Row = {
  id: string;
  kind: string;
  status: string;
  vendorName: string;
  invoiceNumber: string | null;
  expenseDate: string;
  description: string | null;
  notes: string | null;
  category: string;
  subtotalAmount: Dec;
  taxAmount: Dec;
  gstAmount: Dec | null;
  qstAmount: Dec | null;
  totalAmount: Dec;
  currency: string;
  paymentMethod: string;
  projectId: string | null;
  project?: { number: string; name: string } | null;
  receiptFileName: string | null;
  receiptMimeType: string | null;
  receiptSizeBytes: number | null;
  receiptStorageKey: string | null;
  debitAccountCode: string;
  creditAccountCode: string;
  journalEntryId: string | null;
  taxJournalEntryId: string | null;
  postedAt: Date | null;
  scanSource: string;
  scanConfidence: number | null;
  createdAt: Date;
};

export function toExpenseRecord(row: Row, companyId: string): ExpenseRecord {
  const href = row.receiptStorageKey ? receiptHrefFromKey(row.receiptStorageKey, companyId) : null;
  return {
    id: row.id,
    kind: pickOr<ExpenseKind>(EXPENSE_KINDS, row.kind, "expense"),
    status: pickOr<ExpenseStatus>(EXPENSE_STATUSES, row.status, "recorded"),
    vendorName: row.vendorName,
    invoiceNumber: row.invoiceNumber,
    expenseDate: row.expenseDate,
    description: row.description,
    notes: row.notes,
    category: pickOr<ExpenseCategory>(EXPENSE_CATEGORIES, row.category, "other"),
    subtotalAmount: dec(row.subtotalAmount),
    taxAmount: dec(row.taxAmount),
    gstAmount: decOrNull(row.gstAmount),
    qstAmount: decOrNull(row.qstAmount),
    totalAmount: dec(row.totalAmount),
    currency: row.currency,
    paymentMethod: pickOr<PaymentMethod>(PAYMENT_METHODS, row.paymentMethod, "card"),
    projectId: row.projectId,
    projectLabel: row.project ? row.project.number + " — " + row.project.name : null,
    receipt: row.receiptStorageKey
      ? {
          name: row.receiptFileName || "facture",
          mimeType: row.receiptMimeType || "application/octet-stream",
          sizeBytes: row.receiptSizeBytes ?? 0,
          href,
        }
      : null,
    debitAccountCode: row.debitAccountCode,
    creditAccountCode: row.creditAccountCode,
    journalEntryId: row.journalEntryId ?? row.taxJournalEntryId,
    posted: Boolean(row.journalEntryId || row.taxJournalEntryId),
    postedAt: row.postedAt ? row.postedAt.toISOString() : null,
    scanSource: pickOr<ScanSource>(SCAN_SOURCES, row.scanSource, "manual"),
    scanConfidence: row.scanConfidence,
    createdAt: row.createdAt.toISOString(),
  };
}

const PROJECT_SELECT = { select: { number: true, name: true } } as const;

function whereFor(companyId: string, f: ExpenseFilters) {
  const where: Record<string, unknown> = { companyId };
  if (f.kind) where.kind = f.kind;
  if (f.category) where.category = f.category;
  if (f.projectId) where.projectId = f.projectId;
  if (f.from || f.to) {
    where.expenseDate = { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) };
  }
  if (f.postedOnly === true) where.OR = [{ journalEntryId: { not: null } }, { taxJournalEntryId: { not: null } }];
  if (f.postedOnly === false) where.AND = [{ journalEntryId: null }, { taxJournalEntryId: null }];
  if (f.search) {
    const contains = { contains: f.search, mode: "insensitive" as const };
    const search = [{ vendorName: contains }, { invoiceNumber: contains }, { description: contains }];
    where.AND = [...((where.AND as unknown[]) ?? []), { OR: search }];
  }
  return where;
}

export async function listExpenses(
  companyId: string,
  filters: ExpenseFilters
): Promise<Fail | { expenses: ExpenseRecord[]; summary: ExpenseSummary; projects: { id: string; label: string }[] }> {
  const denied = gate(companyId);
  if (denied) return denied;
  const where = whereFor(companyId, filters);
  const [rows, totals, projects] = await Promise.all([
    prisma.companyExpense.findMany({
      where,
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: 300,
      include: { project: PROJECT_SELECT },
    }),
    prisma.companyExpense.findMany({
      where,
      select: { kind: true, totalAmount: true, taxAmount: true, journalEntryId: true, taxJournalEntryId: true },
      take: 10_000,
    }),
    prisma.constructionJob.findMany({
      where: { companyId },
      select: { id: true, number: true, name: true },
      orderBy: { number: "asc" },
      take: 300,
    }),
  ]);
  return {
    expenses: rows.map((r) => toExpenseRecord(r, companyId)),
    summary: summarizeExpenses(
      totals.map((t) => ({
        kind: t.kind,
        totalAmount: dec(t.totalAmount),
        taxAmount: dec(t.taxAmount),
        posted: Boolean(t.journalEntryId || t.taxJournalEntryId),
      }))
    ),
    projects: projects.map((p) => ({ id: p.id, label: p.number + " — " + p.name })),
  };
}

async function findRow(companyId: string, id: string) {
  if (!isEntityId(id)) return null;
  return prisma.companyExpense.findFirst({ where: { id, companyId }, include: { project: PROJECT_SELECT } });
}

async function checkRefs(companyId: string, value: ExpenseInput): Promise<Fail | null> {
  if (value.projectId) {
    const job = await prisma.constructionJob.findFirst({
      where: { id: value.projectId, companyId },
      select: { id: true },
    });
    if (!job) return { error: "Chantier introuvable." };
  }
  if (value.receiptStorageKey && !receiptKeyForCompany(companyId, value.receiptStorageKey)) {
    return { error: "Reçu invalide." };
  }
  return null;
}

function receiptFields(companyId: string, value: ExpenseInput, meta: { mimeType?: string | null; sizeBytes?: number | null }) {
  if (!value.receiptStorageKey) {
    return { receiptFileName: null, receiptMimeType: null, receiptSizeBytes: null, receiptStorageKey: null, receiptUrl: null };
  }
  const ext = value.receiptStorageKey.split(".").pop() ?? "";
  const mimeByExt: Record<string, string> = {
    jpg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    pdf: "application/pdf",
  };
  return {
    receiptFileName: sanitizeReceiptName(value.receiptFileName || "facture." + ext),
    receiptMimeType: mimeByExt[ext] ?? meta.mimeType ?? "application/octet-stream",
    receiptSizeBytes: typeof meta.sizeBytes === "number" && meta.sizeBytes > 0 ? Math.round(meta.sizeBytes) : null,
    receiptStorageKey: value.receiptStorageKey,
    receiptUrl: receiptHrefFromKey(value.receiptStorageKey, companyId),
  };
}

function dataFor(value: ExpenseInput) {
  return {
    kind: value.kind,
    status: value.status,
    vendorName: value.vendorName,
    invoiceNumber: value.invoiceNumber,
    expenseDate: value.expenseDate,
    description: value.description,
    notes: value.notes,
    category: value.category,
    subtotalAmount: value.subtotalAmount,
    taxAmount: value.taxAmount,
    gstAmount: value.gstAmount,
    qstAmount: value.qstAmount,
    totalAmount: value.totalAmount,
    currency: value.currency,
    paymentMethod: value.paymentMethod,
    projectId: value.projectId,
    debitAccountCode: value.debitAccountCode,
    creditAccountCode: value.creditAccountCode,
    scanSource: value.scanSource,
    scanConfidence: value.scanConfidence,
  };
}

export async function createExpense(
  companyId: string,
  body: Record<string, unknown>,
  actor: { email?: string | null } = {}
): Promise<Fail | { expense: ExpenseRecord; journalEntryId: string | null; postingError?: string }> {
  const denied = gate(companyId);
  if (denied) return denied;
  const parsed = validateExpenseInput(body);
  if (!parsed.ok) return { error: parsed.error };
  const refs = await checkRefs(companyId, parsed.value);
  if (refs) return refs;

  let createdById: string | null = null;
  if (actor.email) {
    const user = await prisma.user
      .findFirst({ where: { email: actor.email, companyId }, select: { id: true } })
      .catch(() => null);
    createdById = user?.id ?? null;
  }
  const sizeBytes = typeof body.receiptSizeBytes === "number" ? body.receiptSizeBytes : null;
  const row = await prisma.companyExpense.create({
    data: {
      companyId,
      createdById,
      ...dataFor(parsed.value),
      ...receiptFields(companyId, parsed.value, { sizeBytes }),
    },
    select: { id: true },
  });

  const postToAccounting = body.postToAccounting !== false;
  let journalEntryId: string | null = null;
  let postingError: string | undefined;
  if (postToAccounting) {
    const posted = await postExpenseToAccounting(companyId, row.id);
    if ("error" in posted) postingError = posted.error;
    else journalEntryId = posted.journalEntryId;
  }
  const fresh = await findRow(companyId, row.id);
  if (!fresh) return { error: "Dépense introuvable." };
  return { expense: toExpenseRecord(fresh, companyId), journalEntryId, ...(postingError ? { postingError } : {}) };
}

const FINANCIAL_KEYS = [
  "kind",
  "category",
  "subtotalAmount",
  "taxAmount",
  "gstAmount",
  "qstAmount",
  "totalAmount",
  "paymentMethod",
  "debitAccountCode",
  "creditAccountCode",
  "expenseDate",
  "currency",
] as const;

export async function updateExpense(
  companyId: string,
  id: string,
  body: Record<string, unknown>
): Promise<Fail | { expense: ExpenseRecord }> {
  const denied = gate(companyId);
  if (denied) return denied;
  const existing = await findRow(companyId, id);
  if (!existing) return { error: "Dépense introuvable." };
  const current = toExpenseRecord(existing, companyId);
  const merged: Record<string, unknown> = {
    kind: current.kind,
    status: current.status,
    vendorName: current.vendorName,
    invoiceNumber: current.invoiceNumber,
    expenseDate: current.expenseDate,
    description: current.description,
    notes: current.notes,
    category: current.category,
    subtotalAmount: current.subtotalAmount,
    taxAmount: current.taxAmount,
    gstAmount: current.gstAmount,
    qstAmount: current.qstAmount,
    totalAmount: current.totalAmount,
    currency: current.currency,
    paymentMethod: current.paymentMethod,
    projectId: current.projectId,
    receiptStorageKey: existing.receiptStorageKey,
    receiptFileName: existing.receiptFileName,
    debitAccountCode: current.debitAccountCode,
    creditAccountCode: current.creditAccountCode,
    scanSource: current.scanSource,
    scanConfidence: current.scanConfidence,
  };
  for (const [key, value] of Object.entries(body)) {
    if (key in merged) merged[key] = value;
  }
  // Re-derive accounts when the type / category / payment changed and no explicit override was sent.
  if (("kind" in body || "category" in body) && !("debitAccountCode" in body)) delete merged.debitAccountCode;
  if ("paymentMethod" in body && !("creditAccountCode" in body)) delete merged.creditAccountCode;

  const parsed = validateExpenseInput(merged);
  if (!parsed.ok) return { error: parsed.error };
  if (current.posted) {
    const before = validateExpenseInput({ ...merged, ...Object.fromEntries(FINANCIAL_KEYS.map((k) => [k, (current as Record<string, unknown>)[k]])) });
    const changed = FINANCIAL_KEYS.some((k) => {
      const a = (parsed.value as Record<string, unknown>)[k];
      const b = before.ok ? (before.value as Record<string, unknown>)[k] : undefined;
      return a !== b;
    });
    if (changed) {
      return { error: "Dépense déjà comptabilisée : annulez la comptabilisation avant de modifier les montants, comptes ou dates." };
    }
  }
  const refs = await checkRefs(companyId, parsed.value);
  if (refs) return refs;
  const receipt = receiptFields(companyId, parsed.value, {
    mimeType: existing.receiptMimeType,
    sizeBytes: existing.receiptSizeBytes,
  });
  await prisma.companyExpense.updateMany({
    where: { id: existing.id, companyId },
    data: { ...dataFor(parsed.value), ...receipt },
  });
  const fresh = await findRow(companyId, existing.id);
  if (!fresh) return { error: "Dépense introuvable." };
  return { expense: toExpenseRecord(fresh, companyId) };
}

class AlreadyPosted extends Error {}

async function ensureAccounts(tx: Tx, companyId: string, codes: string[]) {
  const defs = EXPENSE_LEDGER_ACCOUNTS.filter((a) => codes.includes(a.code));
  if (defs.length) {
    await tx.ledgerAccount.createMany({
      data: defs.map((a) => ({ companyId, code: a.code, name: a.name, type: a.type })),
      skipDuplicates: true,
    });
  }
  const rows = await tx.ledgerAccount.findMany({
    where: { companyId, code: { in: codes } },
    select: { code: true, type: true },
  });
  return new Map(rows.map((r) => [r.code, r.type]));
}

async function applyBalance(tx: Tx, companyId: string, types: Map<string, string>, code: string, side: "debit" | "credit", amount: number) {
  const type = types.get(code);
  if (!type) return;
  const delta = balanceDelta(type, side, amount);
  if (!delta) return;
  await tx.ledgerAccount.updateMany({
    where: { companyId, code },
    data: { balance: { increment: delta } },
  });
}

/** Idempotent: an already-posted expense returns its existing journal entry. */
export async function postExpenseToAccounting(
  companyId: string,
  id: string
): Promise<Fail | { journalEntryId: string; created: boolean }> {
  const denied = gate(companyId);
  if (denied) return denied;
  if (!isEntityId(id)) return { error: "Dépense introuvable." };
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.companyExpense.findFirst({ where: { id, companyId } });
      if (!row) return { error: "Dépense introuvable." };
      const existingId = row.journalEntryId ?? row.taxJournalEntryId;
      if (existingId) return { journalEntryId: existingId, created: false };

      const kind = pickOr<ExpenseKind>(EXPENSE_KINDS, row.kind, "expense");
      const lines = buildExpenseJournalLines({
        id: row.id,
        vendorName: row.vendorName,
        invoiceNumber: row.invoiceNumber,
        kind,
        subtotalAmount: dec(row.subtotalAmount),
        taxAmount: dec(row.taxAmount),
        totalAmount: dec(row.totalAmount),
        debitAccountCode: row.debitAccountCode,
        creditAccountCode: row.creditAccountCode,
      });
      if (!lines.length) return { error: "Montant nul : rien à comptabiliser." };

      const refs = lines.map((l) => l.reference);
      const already = await tx.journalEntry.findMany({
        where: { companyId, reference: { in: refs } },
        select: { id: true, reference: true },
      });
      const codes = Array.from(new Set(lines.flatMap((l) => [l.debitAccount, l.creditAccount])));
      const types = await ensureAccounts(tx, companyId, codes);
      const date = new Date(row.expenseDate + "T12:00:00.000Z");
      const ids: Record<string, string> = {};
      for (const a of already) if (a.reference) ids[a.reference] = a.id;
      for (const line of lines) {
        if (ids[line.reference]) continue;
        const created = await tx.journalEntry.create({
          data: {
            companyId,
            date,
            memo: line.memo,
            reference: line.reference,
            debitAccount: line.debitAccount,
            creditAccount: line.creditAccount,
            amount: line.amount,
            taxCode: line.taxCode,
            taxAmount: line.taxAmount,
          },
          select: { id: true },
        });
        ids[line.reference] = created.id;
        await applyBalance(tx, companyId, types, line.debitAccount, "debit", line.amount);
        await applyBalance(tx, companyId, types, line.creditAccount, "credit", line.amount);
      }
      const mainId = ids[expenseJournalReference(row.id)] ?? null;
      const taxId = ids[expenseJournalReference(row.id, true)] ?? null;
      const linked = await tx.companyExpense.updateMany({
        where: { id: row.id, companyId, journalEntryId: null, taxJournalEntryId: null },
        data: {
          journalEntryId: mainId,
          taxJournalEntryId: taxId,
          postedAt: new Date(),
          ...(row.status === "draft" ? { status: "recorded" } : {}),
        },
      });
      if (linked.count === 0) throw new AlreadyPosted();
      return { journalEntryId: (mainId ?? taxId)!, created: true };
    });
  } catch (err) {
    if (!(err instanceof AlreadyPosted)) throw err;
    const winner = await prisma.companyExpense.findFirst({
      where: { id, companyId },
      select: { journalEntryId: true, taxJournalEntryId: true },
    });
    const existingId = winner?.journalEntryId ?? winner?.taxJournalEntryId;
    if (!existingId) return { error: "Comptabilisation impossible, réessayez." };
    return { journalEntryId: existingId, created: false };
  }
}

async function reverseEntries(tx: Tx, companyId: string, expenseId: string) {
  const refs = [expenseJournalReference(expenseId), expenseJournalReference(expenseId, true)];
  const entries = await tx.journalEntry.findMany({
    where: { companyId, reference: { in: refs } },
    select: { id: true, debitAccount: true, creditAccount: true, amount: true },
  });
  if (!entries.length) return 0;
  const codes = Array.from(new Set(entries.flatMap((e) => [e.debitAccount, e.creditAccount])));
  const rows = await tx.ledgerAccount.findMany({
    where: { companyId, code: { in: codes } },
    select: { code: true, type: true },
  });
  const types = new Map(rows.map((r) => [r.code, r.type]));
  for (const e of entries) {
    const amount = dec(e.amount);
    await applyBalance(tx, companyId, types, e.debitAccount, "credit", amount);
    await applyBalance(tx, companyId, types, e.creditAccount, "debit", amount);
  }
  await tx.journalEntry.deleteMany({ where: { companyId, id: { in: entries.map((e) => e.id) } } });
  return entries.length;
}

/** Removes the journal entries of an expense (and reverses ledger balances). */
export async function unpostExpense(companyId: string, id: string): Promise<Fail | { expense: ExpenseRecord }> {
  const denied = gate(companyId);
  if (denied) return denied;
  if (!isEntityId(id)) return { error: "Dépense introuvable." };
  const ok = await prisma.$transaction(async (tx) => {
    const row = await tx.companyExpense.findFirst({ where: { id, companyId }, select: { id: true } });
    if (!row) return false;
    await reverseEntries(tx, companyId, row.id);
    await tx.companyExpense.updateMany({
      where: { id: row.id, companyId },
      data: { journalEntryId: null, taxJournalEntryId: null, postedAt: null },
    });
    return true;
  });
  if (!ok) return { error: "Dépense introuvable." };
  const fresh = await findRow(companyId, id);
  if (!fresh) return { error: "Dépense introuvable." };
  return { expense: toExpenseRecord(fresh, companyId) };
}

export async function deleteExpense(companyId: string, id: string): Promise<Fail | { ok: true; reversedEntries: number }> {
  const denied = gate(companyId);
  if (denied) return denied;
  if (!isEntityId(id)) return { error: "Dépense introuvable." };
  const result = await prisma.$transaction(async (tx) => {
    const row = await tx.companyExpense.findFirst({ where: { id, companyId }, select: { id: true } });
    if (!row) return null;
    const reversed = await reverseEntries(tx, companyId, row.id);
    await tx.companyExpense.deleteMany({ where: { id: row.id, companyId } });
    return reversed;
  });
  if (result === null) return { error: "Dépense introuvable." };
  return { ok: true, reversedEntries: result };
}
