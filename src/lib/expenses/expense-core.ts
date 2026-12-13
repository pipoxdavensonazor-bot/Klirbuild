/**
 * Dépenses & Achats — pure helpers shared by the API and the UI:
 * catégories, validation, plan comptable par défaut et mapping débit / crédit.
 */

export const EXPENSE_KINDS = ["expense", "purchase"] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];
export const EXPENSE_KIND_LABELS: Record<ExpenseKind, string> = {
  expense: "Dépense",
  purchase: "Achat",
};

export const EXPENSE_CATEGORIES = [
  "materials",
  "subcontractor",
  "fuel",
  "equipment",
  "office",
  "software",
  "travel",
  "utilities",
  "maintenance",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  materials: "Matériaux",
  subcontractor: "Sous-traitance",
  fuel: "Carburant & véhicules",
  equipment: "Équipement & outillage",
  office: "Fournitures de bureau",
  software: "Logiciels & abonnements",
  travel: "Déplacements & repas",
  utilities: "Services publics & télécom",
  maintenance: "Entretien & réparations",
  other: "Autre",
};

export const PAYMENT_METHODS = ["card", "bank", "cash", "payable"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  card: "Carte de crédit",
  bank: "Banque / virement",
  cash: "Comptant",
  payable: "À payer (fournisseur)",
};

export const EXPENSE_STATUSES = ["draft", "recorded", "paid"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  draft: "Brouillon",
  recorded: "Enregistrée",
  paid: "Payée",
};

export const SCAN_SOURCES = ["manual", "ai_vision", "text_parser", "ocr"] as const;
export type ScanSource = (typeof SCAN_SOURCES)[number];
export const SCAN_SOURCE_LABELS: Record<ScanSource, string> = {
  manual: "Saisie manuelle",
  ai_vision: "Lecture IA",
  text_parser: "Lecture du texte",
  ocr: "OCR",
};

export const EXPENSE_CURRENCIES = ["CAD", "USD", "EUR"] as const;
export type ExpenseCurrency = (typeof EXPENSE_CURRENCIES)[number];

export type LedgerAccountDef = {
  code: string;
  name: string;
  type: "asset" | "liability" | "expense";
};

/** Comptes créés au besoin (createMany skipDuplicates) lors de la première comptabilisation. */
export const EXPENSE_LEDGER_ACCOUNTS: readonly LedgerAccountDef[] = [
  { code: "1000", name: "Encaisse / Banque", type: "asset" },
  { code: "1010", name: "Petite caisse", type: "asset" },
  { code: "1300", name: "TPS/TVQ à recouvrer (CTI/RTI)", type: "asset" },
  { code: "1500", name: "Équipement et outillage", type: "asset" },
  { code: "2000", name: "Comptes fournisseurs", type: "liability" },
  { code: "2050", name: "Cartes de crédit à payer", type: "liability" },
  { code: "5100", name: "Achats — matériaux", type: "expense" },
  { code: "5110", name: "Achats — marchandises et fournitures", type: "expense" },
  { code: "5200", name: "Sous-traitance", type: "expense" },
  { code: "6100", name: "Carburant et véhicules", type: "expense" },
  { code: "6150", name: "Location et entretien d'équipement", type: "expense" },
  { code: "6200", name: "Fournitures de bureau", type: "expense" },
  { code: "6210", name: "Logiciels et abonnements", type: "expense" },
  { code: "6300", name: "Déplacements et repas", type: "expense" },
  { code: "6400", name: "Services publics et télécommunications", type: "expense" },
  { code: "6500", name: "Entretien et réparations", type: "expense" },
  { code: "6900", name: "Autres dépenses", type: "expense" },
];

export const RECOVERABLE_TAX_ACCOUNT = "1300";

const EXPENSE_DEBIT: Record<ExpenseCategory, string> = {
  materials: "5100",
  subcontractor: "5200",
  fuel: "6100",
  equipment: "6150",
  office: "6200",
  software: "6210",
  travel: "6300",
  utilities: "6400",
  maintenance: "6500",
  other: "6900",
};

const PAYMENT_CREDIT: Record<PaymentMethod, string> = {
  bank: "1000",
  cash: "1010",
  card: "2050",
  payable: "2000",
};

export function debitAccountFor(kind: ExpenseKind, category: ExpenseCategory): string {
  if (kind === "purchase") {
    if (category === "materials") return "5100";
    if (category === "subcontractor") return "5200";
    if (category === "equipment") return "1500";
    return "5110";
  }
  return EXPENSE_DEBIT[category];
}

export function creditAccountFor(method: PaymentMethod): string {
  return PAYMENT_CREDIT[method];
}

export function ledgerAccountDef(code: string): LedgerAccountDef | undefined {
  return EXPENSE_LEDGER_ACCOUNTS.find((a) => a.code === code);
}

export function accountLabel(code: string): string {
  const def = ledgerAccountDef(code);
  return def ? code + " — " + def.name : code;
}

/** Signed balance change for one side of an entry, by account type. */
export function balanceDelta(type: string, side: "debit" | "credit", amount: number): number {
  const debitNormal = type === "asset" || type === "expense";
  const sign = (side === "debit") === debitNormal ? 1 : -1;
  return roundMoney(sign * amount);
}

export const MAX_MONEY = 999_999_999.99;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ENTITY_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ACCOUNT_CODE_RE = /^\d{3,6}$/;

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function cleanMultiline(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, max);
}

export function isIsoDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isEntityId(value: string): boolean {
  return ENTITY_ID_RE.test(value);
}

export function isAccountCode(value: string): boolean {
  return ACCOUNT_CODE_RE.test(value);
}

function pick<T extends string>(list: readonly T[], value: unknown): T | null {
  return typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : null;
}

export function isExpenseKind(v: unknown): v is ExpenseKind {
  return pick(EXPENSE_KINDS, v) !== null;
}
export function isExpenseCategory(v: unknown): v is ExpenseCategory {
  return pick(EXPENSE_CATEGORIES, v) !== null;
}

/** Accepts numbers and "1 234,56" / "1,234.56" strings. Returns null when not a finite amount. */
export function parseAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? roundMoney(value) : null;
  if (typeof value !== "string") return null;
  const raw = value.replace(/[\s\u00A0$]/g, "").replace(/CAD|USD|EUR/gi, "").slice(0, 32);
  if (!raw) return null;
  if (!/^-?[0-9.,]+$/.test(raw)) return null;
  const lastSep = Math.max(raw.lastIndexOf("."), raw.lastIndexOf(","));
  let normalized = raw;
  if (lastSep >= 0) {
    const decimals = raw.length - lastSep - 1;
    if (decimals > 0 && decimals <= 2) {
      normalized = raw.slice(0, lastSep).replace(/[.,]/g, "") + "." + raw.slice(lastSep + 1);
    } else {
      normalized = raw.replace(/[.,]/g, "");
    }
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? roundMoney(n) : null;
}

export type ExpenseInput = {
  kind: ExpenseKind;
  status: ExpenseStatus;
  vendorName: string;
  invoiceNumber: string | null;
  expenseDate: string;
  description: string | null;
  notes: string | null;
  category: ExpenseCategory;
  subtotalAmount: number;
  taxAmount: number;
  gstAmount: number | null;
  qstAmount: number | null;
  totalAmount: number;
  currency: ExpenseCurrency;
  paymentMethod: PaymentMethod;
  projectId: string | null;
  receiptStorageKey: string | null;
  receiptFileName: string | null;
  debitAccountCode: string;
  creditAccountCode: string;
  scanSource: ScanSource;
  scanConfidence: number | null;
};

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function optionalAmount(value: unknown, label: string): Result<number | null> {
  if (value === undefined || value === null || value === "") return { ok: true, value: null };
  const n = parseAmount(value);
  if (n === null || n < 0 || n > MAX_MONEY) return { ok: false, error: label + " invalide." };
  return { ok: true, value: n };
}

/** Strict server-side validation. Unknown keys are ignored. */
export function validateExpenseInput(raw: Record<string, unknown>, today = new Date()): Result<ExpenseInput> {
  const kind = pick(EXPENSE_KINDS, raw.kind) ?? "expense";
  const category = pick(EXPENSE_CATEGORIES, raw.category) ?? "other";
  const paymentMethod = pick(PAYMENT_METHODS, raw.paymentMethod) ?? "card";
  const status = pick(EXPENSE_STATUSES, raw.status) ?? (paymentMethod === "payable" ? "recorded" : "paid");
  const currency = pick(EXPENSE_CURRENCIES, typeof raw.currency === "string" ? raw.currency.toUpperCase() : raw.currency) ?? "CAD";
  const scanSource = pick(SCAN_SOURCES, raw.scanSource) ?? "manual";

  const vendorName = cleanText(raw.vendorName, 160);
  if (!vendorName) return { ok: false, error: "Fournisseur requis." };

  const invoiceNumber = cleanText(raw.invoiceNumber, 60) || null;
  const description = cleanText(raw.description, 500) || null;
  const notes = cleanMultiline(raw.notes, 2000) || null;

  const expenseDate = typeof raw.expenseDate === "string" && raw.expenseDate.trim()
    ? raw.expenseDate.trim()
    : today.toISOString().slice(0, 10);
  if (!isIsoDate(expenseDate)) return { ok: false, error: "Date de facture invalide (AAAA-MM-JJ)." };

  const total = parseAmount(raw.totalAmount);
  if (total === null || total <= 0 || total > MAX_MONEY) {
    return { ok: false, error: "Montant total invalide." };
  }
  const gst = optionalAmount(raw.gstAmount, "TPS");
  if (!gst.ok) return gst;
  const qst = optionalAmount(raw.qstAmount, "TVQ");
  if (!qst.ok) return qst;
  const taxRaw = optionalAmount(raw.taxAmount, "Taxes");
  if (!taxRaw.ok) return taxRaw;
  const tax = taxRaw.value ?? roundMoney((gst.value ?? 0) + (qst.value ?? 0));
  if (tax > total) return { ok: false, error: "Les taxes dépassent le total." };
  const subRaw = optionalAmount(raw.subtotalAmount, "Sous-total");
  if (!subRaw.ok) return subRaw;
  const subtotal = subRaw.value ?? roundMoney(total - tax);
  if (Math.abs(roundMoney(subtotal + tax) - total) > 0.05) {
    return { ok: false, error: "Sous-total + taxes doit égaler le total." };
  }

  let projectId: string | null = null;
  if (typeof raw.projectId === "string" && raw.projectId.trim()) {
    if (!isEntityId(raw.projectId.trim())) return { ok: false, error: "Chantier invalide." };
    projectId = raw.projectId.trim();
  }

  let receiptStorageKey: string | null = null;
  if (typeof raw.receiptStorageKey === "string" && raw.receiptStorageKey.trim()) {
    receiptStorageKey = raw.receiptStorageKey.trim().slice(0, 200);
  }
  const receiptFileName = cleanText(raw.receiptFileName, 120) || null;

  const debitDefault = debitAccountFor(kind, category);
  const creditDefault = creditAccountFor(paymentMethod);
  const debitAccountCode = typeof raw.debitAccountCode === "string" && raw.debitAccountCode.trim()
    ? raw.debitAccountCode.trim()
    : debitDefault;
  const creditAccountCode = typeof raw.creditAccountCode === "string" && raw.creditAccountCode.trim()
    ? raw.creditAccountCode.trim()
    : creditDefault;
  if (!isAccountCode(debitAccountCode) || !isAccountCode(creditAccountCode)) {
    return { ok: false, error: "Code de compte invalide." };
  }
  if (debitAccountCode === creditAccountCode) {
    return { ok: false, error: "Les comptes débit et crédit doivent être différents." };
  }

  let scanConfidence: number | null = null;
  if (typeof raw.scanConfidence === "number" && Number.isFinite(raw.scanConfidence)) {
    scanConfidence = Math.min(1, Math.max(0, Math.round(raw.scanConfidence * 100) / 100));
  }

  return {
    ok: true,
    value: {
      kind,
      status,
      vendorName,
      invoiceNumber,
      expenseDate,
      description,
      notes,
      category,
      subtotalAmount: subtotal,
      taxAmount: tax,
      gstAmount: gst.value,
      qstAmount: qst.value,
      totalAmount: total,
      currency,
      paymentMethod,
      projectId,
      receiptStorageKey,
      receiptFileName,
      debitAccountCode,
      creditAccountCode,
      scanSource,
      scanConfidence,
    },
  };
}

export type ExpenseFilters = {
  kind: ExpenseKind | null;
  category: ExpenseCategory | null;
  search: string | null;
  from: string | null;
  to: string | null;
  projectId: string | null;
  postedOnly: boolean | null;
};

export function parseExpenseFilters(params: URLSearchParams): ExpenseFilters {
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const projectId = params.get("projectId") ?? "";
  const posted = params.get("postedOnly");
  return {
    kind: pick(EXPENSE_KINDS, params.get("kind")),
    category: pick(EXPENSE_CATEGORIES, params.get("category")),
    search: cleanText(params.get("search"), 80) || null,
    from: isIsoDate(from) ? from : null,
    to: isIsoDate(to) ? to : null,
    projectId: isEntityId(projectId) ? projectId : null,
    postedOnly: posted === "true" ? true : posted === "false" ? false : null,
  };
}

export type ExpenseReceipt = { name: string; mimeType: string; sizeBytes: number; href: string | null };

export type ExpenseRecord = {
  id: string;
  kind: ExpenseKind;
  status: ExpenseStatus;
  vendorName: string;
  invoiceNumber: string | null;
  expenseDate: string;
  description: string | null;
  notes: string | null;
  category: ExpenseCategory;
  subtotalAmount: number;
  taxAmount: number;
  gstAmount: number | null;
  qstAmount: number | null;
  totalAmount: number;
  currency: string;
  paymentMethod: PaymentMethod;
  projectId: string | null;
  projectLabel: string | null;
  receipt: ExpenseReceipt | null;
  debitAccountCode: string;
  creditAccountCode: string;
  journalEntryId: string | null;
  posted: boolean;
  postedAt: string | null;
  scanSource: ScanSource;
  scanConfidence: number | null;
  createdAt: string;
};

export type ExpenseSummary = {
  count: number;
  totalExpenses: number;
  totalPurchases: number;
  totalTaxes: number;
  postedCount: number;
  unpostedCount: number;
};

export function summarizeExpenses(
  rows: { kind: string; totalAmount: number; taxAmount: number; posted: boolean }[]
): ExpenseSummary {
  let totalExpenses = 0;
  let totalPurchases = 0;
  let totalTaxes = 0;
  let postedCount = 0;
  for (const row of rows) {
    if (row.kind === "purchase") totalPurchases += row.totalAmount;
    else totalExpenses += row.totalAmount;
    totalTaxes += row.taxAmount;
    if (row.posted) postedCount += 1;
  }
  return {
    count: rows.length,
    totalExpenses: roundMoney(totalExpenses),
    totalPurchases: roundMoney(totalPurchases),
    totalTaxes: roundMoney(totalTaxes),
    postedCount,
    unpostedCount: rows.length - postedCount,
  };
}

export function expenseJournalReference(id: string, tax = false): string {
  return "EXPENSE:" + id + (tax ? ":TAX" : "");
}

/** Journal lines for an expense: Dr charge/achat (HT), Dr TPS/TVQ à recouvrer, Cr paiement (TTC). */
export function buildExpenseJournalLines(input: {
  id: string;
  vendorName: string;
  invoiceNumber: string | null;
  kind: ExpenseKind;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
  debitAccountCode: string;
  creditAccountCode: string;
}) {
  const tax = roundMoney(Math.max(0, input.taxAmount));
  const main = roundMoney(input.totalAmount - tax);
  const label = EXPENSE_KIND_LABELS[input.kind];
  const memo = cleanText(
    label + " — " + input.vendorName + (input.invoiceNumber ? " (facture " + input.invoiceNumber + ")" : ""),
    180
  );
  const lines: {
    reference: string;
    memo: string;
    debitAccount: string;
    creditAccount: string;
    amount: number;
    taxCode: string | null;
    taxAmount: number | null;
  }[] = [];
  if (main > 0) {
    lines.push({
      reference: expenseJournalReference(input.id),
      memo,
      debitAccount: input.debitAccountCode,
      creditAccount: input.creditAccountCode,
      amount: main,
      taxCode: null,
      taxAmount: null,
    });
  }
  if (tax > 0) {
    lines.push({
      reference: expenseJournalReference(input.id, true),
      memo: cleanText(memo + " — TPS/TVQ", 180),
      debitAccount: RECOVERABLE_TAX_ACCOUNT,
      creditAccount: input.creditAccountCode,
      amount: tax,
      taxCode: "TPS/TVQ",
      taxAmount: tax,
    });
  }
  return lines;
}
