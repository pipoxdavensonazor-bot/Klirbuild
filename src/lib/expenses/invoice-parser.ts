/**
 * Lecteur déterministe de factures / reçus (FR/EN, Québec) — gratuit, sans clé IA.
 * Linear scanning only (bounded input, no nested quantifiers) to stay ReDoS-safe.
 */
import {
  roundMoney,
  type ExpenseCategory,
  type ExpenseCurrency,
  type ExpenseKind,
} from "@/lib/expenses/expense-core";

export type InvoiceExtraction = {
  vendorName: string | null;
  invoiceNumber: string | null;
  expenseDate: string | null;
  subtotalAmount: number | null;
  taxAmount: number | null;
  gstAmount: number | null;
  qstAmount: number | null;
  totalAmount: number | null;
  currency: ExpenseCurrency;
  suggestedKind: ExpenseKind;
  suggestedCategory: ExpenseCategory;
  description: string | null;
  confidence: number;
  fieldsFound: string[];
};

export const MAX_PARSE_CHARS = 20_000;
const MAX_LINES = 400;
const MAX_LINE = 300;

type Amount = { value: number; cents: boolean };

function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= "0" && c <= "9";
}

/** Lowercase + strip accents so keyword matching works on "Total à payer" and "TOTAL A PAYER". */
export function foldText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function normalizeToken(token: string): Amount | null {
  if (!token) return null;
  const lastSep = Math.max(token.lastIndexOf("."), token.lastIndexOf(","));
  let normalized = token;
  let cents = false;
  if (lastSep >= 0) {
    const decimals = token.length - lastSep - 1;
    if (decimals === 2 || decimals === 1) {
      normalized = token.slice(0, lastSep).replace(/[.,]/g, "") + "." + token.slice(lastSep + 1);
      cents = true;
    } else {
      normalized = token.replace(/[.,]/g, "");
    }
  }
  if (normalized.length > 13) return null;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return { value: roundMoney(n), cents };
}

/** Amounts on one line, skipping percentages ("9,975 %"). */
export function extractAmounts(line: string): Amount[] {
  const out: Amount[] = [];
  const s = line.slice(0, MAX_LINE);
  let i = 0;
  while (i < s.length) {
    if (!isDigit(s[i])) {
      i += 1;
      continue;
    }
    let j = i;
    let token = "";
    while (j < s.length) {
      const c = s[j];
      if (isDigit(c)) {
        token += c;
        j += 1;
        continue;
      }
      if ((c === "." || c === ",") && isDigit(s[j + 1])) {
        token += c;
        j += 1;
        continue;
      }
      if (
        (c === " " || c === "\u00A0") &&
        isDigit(s[j + 1]) &&
        isDigit(s[j + 2]) &&
        isDigit(s[j + 3]) &&
        !isDigit(s[j + 4]) &&
        token.replace(/[.,]/g, "").length <= 3 &&
        !token.includes(".") &&
        !token.includes(",")
      ) {
        j += 1;
        continue;
      }
      break;
    }
    let k = j;
    while (k < s.length && (s[k] === " " || s[k] === "\u00A0")) k += 1;
    if (s[k] !== "%") {
      const amount = normalizeToken(token);
      if (amount) out.push(amount);
    }
    i = j;
  }
  return out;
}

function bestAmount(line: string): number | null {
  const amounts = extractAmounts(line);
  const withCents = amounts.filter((a) => a.cents);
  const pool = withCents.length ? withCents : [];
  if (!pool.length) return null;
  return pool[pool.length - 1]!.value;
}

const FR_MONTHS: Record<string, number> = {
  janvier: 1, janv: 1, fevrier: 2, fevr: 2, fev: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6,
  juillet: 7, juil: 7, aout: 8, septembre: 9, sept: 9, octobre: 10, oct: 10, novembre: 11, nov: 11,
  decembre: 12, dec: 12,
};
const EN_MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
};

function isoDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return String(y).padStart(4, "0") + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

/** First date on a folded line. preferMonthFirst = English US-style receipts. */
export function findDate(folded: string, preferMonthFirst: boolean): string | null {
  const iso = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(folded);
  if (iso) {
    const v = isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (v) return v;
  }
  const numeric = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(folded);
  if (numeric) {
    const a = Number(numeric[1]);
    const b = Number(numeric[2]);
    const y = Number(numeric[3]);
    let day = a;
    let month = b;
    if (a > 12) {
      day = a;
      month = b;
    } else if (b > 12) {
      day = b;
      month = a;
    } else if (preferMonthFirst) {
      day = b;
      month = a;
    }
    const v = isoDate(y, month, day);
    if (v) return v;
  }
  const fr = /\b(\d{1,2})(?:er)? ([a-z]{3,9})\.? (\d{4})\b/.exec(folded);
  if (fr) {
    const month = FR_MONTHS[fr[2]!] ?? EN_MONTHS[fr[2]!];
    if (month) {
      const v = isoDate(Number(fr[3]), month, Number(fr[1]));
      if (v) return v;
    }
  }
  const en = /\b([a-z]{3,9})\.? (\d{1,2}),? (\d{4})\b/.exec(folded);
  if (en) {
    const month = EN_MONTHS[en[1]!] ?? FR_MONTHS[en[1]!];
    if (month) {
      const v = isoDate(Number(en[3]), month, Number(en[2]));
      if (v) return v;
    }
  }
  return null;
}

type VendorRule = { keys: string[]; name: string; kind: ExpenseKind; category: ExpenseCategory };

const VENDORS: VendorRule[] = [
  { keys: ["home depot"], name: "Home Depot", kind: "purchase", category: "materials" },
  { keys: ["reno-depot", "reno depot"], name: "Réno-Dépôt", kind: "purchase", category: "materials" },
  { keys: ["rona"], name: "RONA", kind: "purchase", category: "materials" },
  { keys: ["bmr"], name: "BMR", kind: "purchase", category: "materials" },
  { keys: ["patrick morin"], name: "Patrick Morin", kind: "purchase", category: "materials" },
  { keys: ["canac"], name: "Canac", kind: "purchase", category: "materials" },
  { keys: ["lowe's", "lowes"], name: "Lowe's", kind: "purchase", category: "materials" },
  { keys: ["kent building", "kent"], name: "Kent", kind: "purchase", category: "materials" },
  { keys: ["castle"], name: "Castle", kind: "purchase", category: "materials" },
  { keys: ["matco"], name: "Matco", kind: "purchase", category: "materials" },
  { keys: ["petro-canada", "petro canada", "petrocanada"], name: "Petro-Canada", kind: "expense", category: "fuel" },
  { keys: ["shell"], name: "Shell", kind: "expense", category: "fuel" },
  { keys: ["esso"], name: "Esso", kind: "expense", category: "fuel" },
  { keys: ["ultramar"], name: "Ultramar", kind: "expense", category: "fuel" },
  { keys: ["couche-tard", "couche tard", "circle k"], name: "Couche-Tard", kind: "expense", category: "fuel" },
  { keys: ["irving"], name: "Irving", kind: "expense", category: "fuel" },
  { keys: ["harnois"], name: "Harnois", kind: "expense", category: "fuel" },
  { keys: ["crevier"], name: "Crevier", kind: "expense", category: "fuel" },
  { keys: ["hydro-quebec", "hydro quebec", "hydro-québec"], name: "Hydro-Québec", kind: "expense", category: "utilities" },
  { keys: ["energir"], name: "Énergir", kind: "expense", category: "utilities" },
  { keys: ["videotron"], name: "Vidéotron", kind: "expense", category: "utilities" },
  { keys: ["bell canada", "bell mobilite", "bell"], name: "Bell", kind: "expense", category: "utilities" },
  { keys: ["rogers"], name: "Rogers", kind: "expense", category: "utilities" },
  { keys: ["telus"], name: "Telus", kind: "expense", category: "utilities" },
  { keys: ["fizz"], name: "Fizz", kind: "expense", category: "utilities" },
  { keys: ["koodo"], name: "Koodo", kind: "expense", category: "utilities" },
  { keys: ["bureau en gros", "staples"], name: "Bureau en Gros", kind: "expense", category: "office" },
  { keys: ["microsoft"], name: "Microsoft", kind: "expense", category: "software" },
  { keys: ["google"], name: "Google", kind: "expense", category: "software" },
  { keys: ["adobe"], name: "Adobe", kind: "expense", category: "software" },
  { keys: ["intuit", "quickbooks"], name: "Intuit QuickBooks", kind: "expense", category: "software" },
  { keys: ["github"], name: "GitHub", kind: "expense", category: "software" },
  { keys: ["air canada"], name: "Air Canada", kind: "expense", category: "travel" },
  { keys: ["via rail"], name: "VIA Rail", kind: "expense", category: "travel" },
  { keys: ["uber"], name: "Uber", kind: "expense", category: "travel" },
  { keys: ["sunbelt"], name: "Sunbelt Rentals", kind: "expense", category: "equipment" },
  { keys: ["hewitt", "toromont"], name: "Location Hewitt / Toromont", kind: "expense", category: "equipment" },
  { keys: ["canadian tire"], name: "Canadian Tire", kind: "purchase", category: "materials" },
];

const CATEGORY_KEYWORDS: { category: ExpenseCategory; kind: ExpenseKind; words: string[] }[] = [
  { category: "materials", kind: "purchase", words: ["quincaillerie", "materiaux", "materiel de construction", "bois", "ciment", "beton", "gypse", "contreplaque", "plywood", "lumber", "hardware", "isolant", "bardeau", "vis ", "clous"] },
  { category: "fuel", kind: "expense", words: ["carburant", "essence", "diesel", "fuel", "gasoline", "litres", "station-service"] },
  { category: "subcontractor", kind: "expense", words: ["sous-traitan", "sous traitan", "subcontract", "main-d'oeuvre", "main d'oeuvre", "labour", "labor"] },
  { category: "software", kind: "expense", words: ["abonnement", "subscription", "logiciel", "software", "saas", "licence", "license"] },
  { category: "office", kind: "expense", words: ["fournitures de bureau", "office supplies", "papier", "encre", "toner", "cartouche"] },
  { category: "travel", kind: "expense", words: ["restaurant", "repas", "hotel", "taxi", "stationnement", "parking", "billet", "flight", "meal"] },
  { category: "utilities", kind: "expense", words: ["electricite", "internet", "telephone", "cellulaire", "mobile", "electricity"] },
  { category: "maintenance", kind: "expense", words: ["reparation", "entretien", "repair", "maintenance", "pieces et main"] },
  { category: "equipment", kind: "expense", words: ["location d'equipement", "location equipement", "rental", "outillage", "nacelle", "excavatrice"] },
];

function hasWord(folded: string, word: string): boolean {
  let from = 0;
  while (from <= folded.length) {
    const idx = folded.indexOf(word, from);
    if (idx < 0) return false;
    const before = idx === 0 ? " " : folded[idx - 1]!;
    const after = folded[idx + word.length] ?? " ";
    const isAlnum = (c: string) => /[a-z0-9]/.test(c);
    if (!isAlnum(before) && !isAlnum(after)) return true;
    from = idx + 1;
  }
  return false;
}

function cleanVendor(line: string): string {
  return line
    .replace(/[\u0000-\u001F<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

const HEADER_SKIP = /facture|invoice|recu|receipt|date|tel|phone|www\.|http|@|courriel|email|no\.|#|client|page|total|merci|thank/;

function guessVendorLine(lines: string[], folded: string[]): string | null {
  for (let i = 0; i < Math.min(lines.length, 8); i += 1) {
    const f = folded[i]!;
    if (HEADER_SKIP.test(f)) continue;
    const letters = f.replace(/[^a-z]/g, "").length;
    const digits = f.replace(/[^0-9]/g, "").length;
    if (letters < 3 || digits > letters) continue;
    const v = cleanVendor(lines[i]!);
    if (v.length >= 3) return v;
  }
  return null;
}

const INVOICE_LABEL = /(?:facture|invoice|inv|recu|receipt|transaction|trans|commande|order|bon)\s?(?:numero|number|num|no|n|#)?\.?\s?[:#°]?\s?([a-z0-9][a-z0-9-]{2,29})/;

function findInvoiceNumber(foldedLines: string[], lines: string[]): string | null {
  for (let i = 0; i < foldedLines.length; i += 1) {
    const f = foldedLines[i]!;
    if (!/facture|invoice|inv|recu|receipt|transaction|trans|commande|order|bon/.test(f)) continue;
    if (/date|tps|tvq|gst|qst|total/.test(f)) continue;
    const m = INVOICE_LABEL.exec(f);
    if (!m) continue;
    const candidate = m[1]!;
    if (!/[0-9]/.test(candidate)) continue;
    const original = lines[i]!;
    const idx = foldText(original).indexOf(candidate);
    const raw = idx >= 0 ? original.slice(idx, idx + candidate.length) : candidate;
    return raw.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 30) || null;
  }
  return null;
}

const SUBTOTAL_RE = /sous[- ]?total|subtotal|sub-total|total partiel|montant avant taxes|total avant taxes|montant hors taxes|total ht\b/;
const TOTAL_STRONG_RE = /grand total|total a payer|montant total|total ttc|montant du|total du|amount due|balance due|total due|net a payer|solde du/;
const GST_RE = /\b(tps|gst|tvh|hst)\b/;
const QST_RE = /\b(tvq|qst|pst|tvp)\b/;
const TAXES_RE = /\btaxes?\b|\btax\b/;
const REG_NUMBER_RE = /\brt ?\d{4}\b|\btq ?\d{4}\b|\bno\b|numero|number|enregistrement|registration|reg\b|#/;

export function parseInvoiceText(input: string): InvoiceExtraction {
  const text = (input ?? "").slice(0, MAX_PARSE_CHARS).replace(/\r\n?/g, "\n");
  const lines = text
    .split("\n")
    .slice(0, MAX_LINES * 2)
    .map((l) => l.replace(/[\t\u00A0]/g, " ").replace(/ {2,}/g, " ").trim().slice(0, MAX_LINE))
    .filter((l) => l.length > 0)
    .slice(0, MAX_LINES);
  const folded = lines.map(foldText);
  const all = folded.join("\n");
  const fieldsFound: string[] = [];

  const frScore = ["facture", "sous-total", "tps", "tvq", "montant", "merci", "recu"].filter((w) => all.includes(w)).length;
  const enScore = ["invoice", "subtotal", "gst", "receipt", "amount due", "thank you"].filter((w) => all.includes(w)).length;
  const preferMonthFirst = enScore > frScore && !all.includes("qst") && !all.includes("tvq");

  // Vendor
  let vendorName: string | null = null;
  let suggestedKind: ExpenseKind = "expense";
  let suggestedCategory: ExpenseCategory = "other";
  let vendorRuleHit = false;
  for (const rule of VENDORS) {
    if (rule.keys.some((k) => hasWord(all, k))) {
      vendorName = rule.name;
      suggestedKind = rule.kind;
      suggestedCategory = rule.category;
      vendorRuleHit = true;
      break;
    }
  }
  if (!vendorName) vendorName = guessVendorLine(lines, folded);
  if (vendorName) fieldsFound.push("vendorName");
  if (!vendorRuleHit) {
    for (const group of CATEGORY_KEYWORDS) {
      if (group.words.some((w) => all.includes(w))) {
        suggestedCategory = group.category;
        suggestedKind = group.kind;
        break;
      }
    }
  }
  if (/bon de commande|purchase order|achat de stock|inventaire/.test(all) && suggestedCategory !== "fuel") {
    suggestedKind = "purchase";
  }

  // Date: prefer a line labelled "date"
  let expenseDate: string | null = null;
  for (const f of folded) {
    if (!/date/.test(f) || /echeance|due date|expir/.test(f)) continue;
    expenseDate = findDate(f, preferMonthFirst);
    if (expenseDate) break;
  }
  if (!expenseDate) {
    for (const f of folded) {
      if (/echeance|due date|expir/.test(f)) continue;
      expenseDate = findDate(f, preferMonthFirst);
      if (expenseDate) break;
    }
  }
  if (expenseDate) fieldsFound.push("expenseDate");

  const invoiceNumber = findInvoiceNumber(folded, lines);
  if (invoiceNumber) fieldsFound.push("invoiceNumber");

  // Amounts
  let subtotal: number | null = null;
  let gst: number | null = null;
  let qst: number | null = null;
  let taxes: number | null = null;
  let strongTotal: number | null = null;
  let lastTotal: number | null = null;
  for (const f of folded) {
    if (SUBTOTAL_RE.test(f)) {
      const v = bestAmount(f);
      if (v !== null) subtotal = v;
      continue;
    }
    const isGst = GST_RE.test(f);
    const isQst = QST_RE.test(f);
    if ((isGst || isQst) && !/total/.test(f)) {
      if (REG_NUMBER_RE.test(f) && !/\d[.,]\d{2}\b/.test(f)) continue;
      const v = bestAmount(f);
      if (v === null) continue;
      if (isGst && isQst) taxes = roundMoney((taxes ?? 0) + v);
      else if (isGst) gst = v;
      else qst = v;
      continue;
    }
    if (TOTAL_STRONG_RE.test(f)) {
      const v = bestAmount(f);
      if (v !== null) strongTotal = v;
      continue;
    }
    if (/\btotal\b/.test(f) && !/taxes? total|total (des )?taxes|total tax/.test(f)) {
      const v = bestAmount(f);
      if (v !== null) lastTotal = v;
      continue;
    }
    if (TAXES_RE.test(f) && !/avant|before|excl|hors/.test(f)) {
      const v = bestAmount(f);
      if (v !== null && taxes === null) taxes = v;
    }
  }

  let total = strongTotal ?? lastTotal;
  let tax: number | null = null;
  if (gst !== null || qst !== null) tax = roundMoney((gst ?? 0) + (qst ?? 0) + (taxes ?? 0));
  else if (taxes !== null) tax = taxes;

  if (total === null && subtotal !== null && tax !== null) total = roundMoney(subtotal + tax);
  if (total === null) {
    let max = 0;
    for (const f of folded) {
      for (const a of extractAmounts(f)) if (a.cents && a.value > max) max = a.value;
    }
    if (max > 0) total = max;
  }
  if (total !== null && tax !== null && tax > total) tax = null;
  if (subtotal === null && total !== null && tax !== null) subtotal = roundMoney(total - tax);
  if (tax === null && subtotal !== null && total !== null && total >= subtotal) {
    tax = roundMoney(total - subtotal);
  }
  if (subtotal !== null && total !== null && subtotal > total) subtotal = null;

  if (total !== null) fieldsFound.push("totalAmount");
  if (subtotal !== null) fieldsFound.push("subtotalAmount");
  if (tax !== null) fieldsFound.push("taxAmount");

  let currency: ExpenseCurrency = "CAD";
  if (/\busd\b|us\$|\$ ?us\b|\$us/.test(all)) currency = "USD";
  else if (/€|\beur\b/.test(all)) currency = "EUR";

  const weights: Record<string, number> = {
    totalAmount: 0.35,
    vendorName: 0.2,
    expenseDate: 0.2,
    taxAmount: 0.1,
    subtotalAmount: 0.05,
    invoiceNumber: 0.1,
  };
  const confidence = Math.round(fieldsFound.reduce((s, f) => s + (weights[f] ?? 0), 0) * 100) / 100;

  return {
    vendorName,
    invoiceNumber,
    expenseDate,
    subtotalAmount: subtotal,
    taxAmount: tax,
    gstAmount: gst,
    qstAmount: qst,
    totalAmount: total,
    currency,
    suggestedKind,
    suggestedCategory,
    description: vendorName ? (suggestedKind === "purchase" ? "Achat" : "Dépense") + " — " + vendorName : null,
    confidence: Math.min(1, confidence),
    fieldsFound,
  };
}
