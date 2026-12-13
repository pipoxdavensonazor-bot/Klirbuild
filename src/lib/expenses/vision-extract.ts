/**
 * Tier 1 (optionnel) : lecture IA vision de la facture via les clés déjà utilisées par KlirBuild
 * (OPENAI_API_KEY, GEMINI_API_KEY / GOOGLE_GENERATIVE_AI_API_KEY, OPENROUTER_API_KEY + OPENROUTER_VISION_MODEL).
 * Fixed provider endpoints only (no user-controlled URLs). Never throws: returns null on any failure.
 */
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CURRENCIES,
  EXPENSE_KINDS,
  cleanText,
  isIsoDate,
  parseAmount,
  type ExpenseCategory,
  type ExpenseCurrency,
  type ExpenseKind,
} from "@/lib/expenses/expense-core";
import type { InvoiceExtraction } from "@/lib/expenses/invoice-parser";

const VISION_MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 25_000;

export type VisionProvider = "openai" | "gemini" | "openrouter";

const PROMPT = [
  "Tu lis une facture ou un reçu (souvent au Québec, en français ou en anglais).",
  "Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, avec ces clés :",
  '{"vendorName": string|null, "invoiceNumber": string|null, "expenseDate": "YYYY-MM-DD"|null,',
  '"subtotalAmount": number|null, "gstAmount": number|null, "qstAmount": number|null, "taxAmount": number|null,',
  '"totalAmount": number|null, "currency": "CAD"|"USD"|"EUR", "suggestedKind": "expense"|"purchase",',
  '"suggestedCategory": "materials"|"subcontractor"|"fuel"|"equipment"|"office"|"software"|"travel"|"utilities"|"maintenance"|"other",',
  '"description": string|null, "confidence": number between 0 and 1}',
  "TPS = GST (5 %), TVQ = QST (9,975 %). purchase = achat de matériaux/marchandises/équipement ; expense = charge d'exploitation (carburant, services, logiciels, repas...).",
  "Montants en nombres décimaux (point). Ne devine pas : mets null si absent.",
].join("\n");

export function visionProviders(env: Record<string, string | undefined> = process.env): VisionProvider[] {
  const list: VisionProvider[] = [];
  if (env.OPENAI_API_KEY?.trim()) list.push("openai");
  if (env.GEMINI_API_KEY?.trim() || env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()) list.push("gemini");
  if (env.OPENROUTER_API_KEY?.trim() && env.OPENROUTER_VISION_MODEL?.trim()) list.push("openrouter");
  return list;
}

function pickEnum<T extends string>(list: readonly T[], value: unknown, fallback: T): T {
  return typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : fallback;
}

function amountOrNull(value: unknown): number | null {
  const n = parseAmount(value);
  return n !== null && n >= 0 && n <= 999_999_999.99 ? n : null;
}

/** Strictly coerces untrusted model JSON into an extraction. */
export function coerceVisionJson(raw: string): InvoiceExtraction | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start || end - start > 20_000) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  const date = typeof o.expenseDate === "string" && isIsoDate(o.expenseDate.trim()) ? o.expenseDate.trim() : null;
  const gst = amountOrNull(o.gstAmount);
  const qst = amountOrNull(o.qstAmount);
  let tax = amountOrNull(o.taxAmount);
  if (tax === null && (gst !== null || qst !== null)) tax = Math.round(((gst ?? 0) + (qst ?? 0)) * 100) / 100;
  const invoice = cleanText(o.invoiceNumber, 30).toUpperCase().replace(/[^A-Z0-9-]/g, "");
  const confidence = typeof o.confidence === "number" && Number.isFinite(o.confidence)
    ? Math.min(1, Math.max(0, o.confidence))
    : 0.7;
  const out: InvoiceExtraction = {
    vendorName: cleanText(o.vendorName, 80) || null,
    invoiceNumber: invoice || null,
    expenseDate: date,
    subtotalAmount: amountOrNull(o.subtotalAmount),
    taxAmount: tax,
    gstAmount: gst,
    qstAmount: qst,
    totalAmount: amountOrNull(o.totalAmount),
    currency: pickEnum<ExpenseCurrency>(EXPENSE_CURRENCIES, o.currency, "CAD"),
    suggestedKind: pickEnum<ExpenseKind>(EXPENSE_KINDS, o.suggestedKind, "expense"),
    suggestedCategory: pickEnum<ExpenseCategory>(EXPENSE_CATEGORIES, o.suggestedCategory, "other"),
    description: cleanText(o.description, 200) || null,
    confidence,
    fieldsFound: [],
  };
  for (const key of ["vendorName", "invoiceNumber", "expenseDate", "subtotalAmount", "taxAmount", "totalAmount"] as const) {
    if (out[key] !== null) out.fieldsFound.push(key);
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

function chatContent(data: unknown): string {
  const d = data as { choices?: { message?: { content?: unknown } }[] } | null;
  const c = d?.choices?.[0]?.message?.content;
  return typeof c === "string" ? c : "";
}

async function runProvider(
  provider: VisionProvider,
  bytes: Uint8Array,
  mimeType: string,
  env: Record<string, string | undefined>
): Promise<string> {
  const b64 = toBase64(bytes);
  if (provider === "gemini") {
    const key = (env.GEMINI_API_KEY?.trim() || env.GOOGLE_GENERATIVE_AI_API_KEY?.trim())!;
    const model = (env.GEMINI_VISION_MODEL?.trim() || env.GEMINI_MODEL?.trim() || "gemini-2.0-flash").replace(/[^A-Za-z0-9._-]/g, "");
    const data = await postJson(
      "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent",
      { "x-goog-api-key": key },
      {
        contents: [{ role: "user", parts: [{ text: PROMPT }, { inline_data: { mime_type: mimeType, data: b64 } }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json" },
      }
    );
    const d = data as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
    return d?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  }
  if (mimeType === "application/pdf") return "";
  const imagePart = { type: "image_url", image_url: { url: "data:" + mimeType + ";base64," + b64 } };
  if (provider === "openai") {
    const data = await postJson(
      "https://api.openai.com/v1/chat/completions",
      { Authorization: "Bearer " + env.OPENAI_API_KEY!.trim() },
      {
        model: env.OPENAI_VISION_MODEL?.trim() || "gpt-4o-mini",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, imagePart] }],
      }
    );
    return chatContent(data);
  }
  const data = await postJson(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      Authorization: "Bearer " + env.OPENROUTER_API_KEY!.trim(),
      "HTTP-Referer": env.NEXT_PUBLIC_APP_URL?.trim() || "https://klirline.app",
      "X-Title": "KlirBuild",
    },
    {
      model: env.OPENROUTER_VISION_MODEL!.trim(),
      temperature: 0,
      messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, imagePart] }],
    }
  );
  return chatContent(data);
}

export async function extractWithVision(
  bytes: Uint8Array,
  mimeType: string,
  env: Record<string, string | undefined> = process.env
): Promise<{ extraction: InvoiceExtraction; provider: VisionProvider } | null> {
  if (bytes.byteLength === 0 || bytes.byteLength > VISION_MAX_BYTES) return null;
  for (const provider of visionProviders(env)) {
    try {
      const text = await runProvider(provider, bytes, mimeType, env);
      const extraction = text ? coerceVisionJson(text) : null;
      if (extraction && extraction.fieldsFound.length) return { extraction, provider };
    } catch {
      // try next provider
    }
  }
  return null;
}

/** AI fields win when present; the local parser fills the gaps. */
export function mergeExtractions(primary: InvoiceExtraction, fallback: InvoiceExtraction | null): InvoiceExtraction {
  if (!fallback) return primary;
  const merged: InvoiceExtraction = { ...primary, fieldsFound: [] };
  for (const key of ["vendorName", "invoiceNumber", "expenseDate", "subtotalAmount", "taxAmount", "gstAmount", "qstAmount", "totalAmount", "description"] as const) {
    if (merged[key] === null && fallback[key] !== null) {
      (merged as Record<string, unknown>)[key] = fallback[key];
    }
  }
  if (primary.suggestedCategory === "other" && fallback.suggestedCategory !== "other") {
    merged.suggestedCategory = fallback.suggestedCategory;
    merged.suggestedKind = fallback.suggestedKind;
  }
  for (const key of ["vendorName", "invoiceNumber", "expenseDate", "subtotalAmount", "taxAmount", "totalAmount"] as const) {
    if (merged[key] !== null) merged.fieldsFound.push(key);
  }
  return merged;
}
