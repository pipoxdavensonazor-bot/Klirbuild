"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Calculator, Camera, Download, FileText, Pencil, Receipt, Trash2, Upload } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiUrl } from "@/lib/api-client";
import { sanitizeReceiptHref } from "@/lib/construction/job-costing";
import { downloadCsv } from "@/lib/export/download-csv";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_KIND_LABELS,
  EXPENSE_STATUSES,
  EXPENSE_STATUS_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  SCAN_SOURCE_LABELS,
  accountLabel,
  creditAccountFor,
  debitAccountFor,
  parseAmount,
  roundMoney,
  type ExpenseCategory,
  type ExpenseKind,
  type ExpenseRecord,
  type ExpenseStatus,
  type ExpenseSummary,
  type PaymentMethod,
  type ScanSource,
} from "@/lib/expenses/expense-core";
import type { InvoiceExtraction } from "@/lib/expenses/invoice-parser";

const fieldClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

type ScanReceipt = { storageKey: string; name: string; mimeType: string; sizeBytes: number; href: string | null };
type ScanResponse = {
  mode: "ai_vision" | "text_parser" | "manual_assist";
  provider: string | null;
  extraction: InvoiceExtraction | null;
  message: string;
  warnings: string[];
  receipt: ScanReceipt | null;
  error?: string;
};

type FormState = {
  kind: ExpenseKind;
  vendorName: string;
  invoiceNumber: string;
  expenseDate: string;
  category: ExpenseCategory;
  projectId: string;
  subtotalAmount: string;
  gstAmount: string;
  qstAmount: string;
  taxAmount: string;
  totalAmount: string;
  currency: string;
  paymentMethod: PaymentMethod;
  status: ExpenseStatus;
  description: string;
  notes: string;
  scanSource: ScanSource;
  scanConfidence: number | null;
  receipt: ScanReceipt | null;
  postToAccounting: boolean;
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function emptyForm(): FormState {
  return {
    kind: "expense",
    vendorName: "",
    invoiceNumber: "",
    expenseDate: today(),
    category: "other",
    projectId: "",
    subtotalAmount: "",
    gstAmount: "",
    qstAmount: "",
    taxAmount: "",
    totalAmount: "",
    currency: "CAD",
    paymentMethod: "card",
    status: "paid",
    description: "",
    notes: "",
    scanSource: "manual",
    scanConfidence: null,
    receipt: null,
    postToAccounting: true,
  };
}

function money(amount: number, currency = "CAD") {
  return new Intl.NumberFormat("fr-CA", { style: "currency", currency, minimumFractionDigits: 2 }).format(amount);
}

function num(v: number | null | undefined) {
  return v === null || v === undefined ? "" : v.toFixed(2);
}

async function sendJson<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(apiUrl(url), {
    method,
    credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "Opération impossible.");
  return data;
}

function ReceiptLink({ receipt }: { receipt: { name: string; href: string | null } | null }) {
  if (!receipt) return <span className="text-xs text-muted-foreground">—</span>;
  const href = sanitizeReceiptHref(receipt.href);
  if (!href) return <span className="text-xs">{receipt.name}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-600 underline">
      <FileText className="h-3 w-3" /> Voir
    </a>
  );
}

export function ExpensesPageClient({ canManage }: { canManage: boolean }) {
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [projects, setProjects] = useState<{ id: string; label: string }[]>([]);
  const [kindFilter, setKindFilter] = useState<"" | ExpenseKind>("");
  const [categoryFilter, setCategoryFilter] = useState<"" | ExpenseCategory>("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanInfo, setScanInfo] = useState<{ message: string; warnings: string[]; mode: ScanResponse["mode"] } | null>(null);
  const t = useTranslations();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (kindFilter) params.set("kind", kindFilter);
    if (categoryFilter) params.set("category", categoryFilter);
    if (search.trim()) params.set("search", search.trim());
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    try {
      const data = await sendJson<{ expenses: ExpenseRecord[]; summary: ExpenseSummary; projects: { id: string; label: string }[] }>(
        "/api/expenses?" + params.toString(),
        "GET"
      );
      setExpenses(data.expenses ?? []);
      setSummary(data.summary ?? null);
      setProjects(data.projects ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("expenses.loadFailed"));
    }
  }, [kindFilter, categoryFilter, search, from, to]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  const debit = debitAccountFor(form.kind, form.category);
  const credit = creditAccountFor(form.paymentMethod);
  const taxTotal = useMemo(() => {
    const explicit = parseAmount(form.taxAmount);
    if (explicit !== null) return explicit;
    return roundMoney((parseAmount(form.gstAmount) ?? 0) + (parseAmount(form.qstAmount) ?? 0));
  }, [form.taxAmount, form.gstAmount, form.qstAmount]);
  const total = parseAmount(form.totalAmount) ?? 0;

  function applyExtraction(scan: ScanResponse) {
    const x = scan.extraction;
    setForm((prev) => ({
      ...emptyForm(),
      projectId: prev.projectId,
      paymentMethod: prev.paymentMethod,
      status: prev.status,
      postToAccounting: prev.postToAccounting,
      receipt: scan.receipt ?? prev.receipt,
      kind: x?.suggestedKind ?? prev.kind,
      category: x?.suggestedCategory ?? prev.category,
      vendorName: x?.vendorName ?? "",
      invoiceNumber: x?.invoiceNumber ?? "",
      expenseDate: x?.expenseDate ?? today(),
      subtotalAmount: num(x?.subtotalAmount),
      gstAmount: num(x?.gstAmount),
      qstAmount: num(x?.qstAmount),
      taxAmount: x && (x.gstAmount !== null || x.qstAmount !== null) ? "" : num(x?.taxAmount),
      totalAmount: num(x?.totalAmount),
      currency: x?.currency ?? "CAD",
      description: x?.description ?? "",
      scanSource: scan.mode === "ai_vision" ? "ai_vision" : scan.mode === "text_parser" ? "text_parser" : "manual",
      scanConfidence: x?.confidence ?? null,
    }));
    setEditingId(null);
    setScanInfo({ message: scan.message, warnings: scan.warnings ?? [], mode: scan.mode });
  }

  async function scan(file: File | null, rawText: string) {
    setScanning(true);
    setError(null);
    setNotice(null);
    try {
      const body = new FormData();
      if (file) body.append("file", file);
      if (rawText.trim()) body.append("rawText", rawText);
      const res = await fetch(apiUrl("/api/expenses/scan"), { method: "POST", body, credentials: "include" });
      const data = (await res.json().catch(() => ({}))) as ScanResponse;
      if (!res.ok) throw new Error(data.error || "Scan impossible.");
      applyExtraction(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("expenses.scanFailed"));
    } finally {
      setScanning(false);
    }
  }

  function onFiles(files: FileList | null) {
    const file = files?.[0];
    if (file) void scan(file, pasteText);
  }

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const payload = {
      kind: form.kind,
      vendorName: form.vendorName,
      invoiceNumber: form.invoiceNumber,
      expenseDate: form.expenseDate,
      category: form.category,
      projectId: form.projectId || null,
      subtotalAmount: form.subtotalAmount || null,
      gstAmount: form.gstAmount || null,
      qstAmount: form.qstAmount || null,
      taxAmount: form.taxAmount || (form.gstAmount || form.qstAmount ? null : "0"),
      totalAmount: form.totalAmount,
      currency: form.currency,
      paymentMethod: form.paymentMethod,
      status: form.status,
      description: form.description,
      notes: form.notes,
      scanSource: form.scanSource,
      scanConfidence: form.scanConfidence,
      // Only send receipt fields for a freshly scanned file, so editing keeps the archived receipt.
      ...(form.receipt?.storageKey
        ? {
            receiptStorageKey: form.receipt.storageKey,
            receiptFileName: form.receipt.name,
            receiptSizeBytes: form.receipt.sizeBytes,
          }
        : {}),
    };
    try {
      if (editingId) {
        await sendJson("/api/expenses/" + encodeURIComponent(editingId), "PATCH", payload);
        setNotice(t("expenses.updated"));
      } else {
        const data = await sendJson<{ journalEntryId: string | null; postingError?: string }>("/api/expenses", "POST", {
          ...payload,
          postToAccounting: form.postToAccounting,
        });
        setNotice(
          data.postingError
            ? t("expenses.savedUnpostedErr", { error: data.postingError ?? "" })
            : data.journalEntryId
              ? t("expenses.savedPosted")
              : t("expenses.savedUnposted")
        );
      }
      setForm(emptyForm());
      setEditingId(null);
      setScanInfo(null);
      setPasteText("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("expenses.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function postOne(id: string) {
    setError(null);
    try {
      await sendJson("/api/expenses/" + encodeURIComponent(id) + "/post-accounting", "POST");
      setNotice(t("expenses.entryCreated"));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("expenses.postFailed"));
    }
  }

  async function unpostOne(id: string) {
    if (!window.confirm(t("expenses.unpostConfirm"))) return;
    try {
      await sendJson("/api/expenses/" + encodeURIComponent(id) + "/post-accounting", "DELETE");
      setNotice(t("expenses.unpostedDone"));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Opération impossible.");
    }
  }

  async function removeOne(row: ExpenseRecord) {
    const msg = row.posted
      ? t("expenses.deleteConfirmPosted")
      : t("expenses.deleteConfirm");
    if (!window.confirm(msg)) return;
    try {
      await sendJson("/api/expenses/" + encodeURIComponent(row.id), "DELETE");
      setNotice(t("expenses.deleted"));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("expenses.deleteFailed"));
    }
  }

  function edit(row: ExpenseRecord) {
    setEditingId(row.id);
    setScanInfo(null);
    setForm({
      kind: row.kind,
      vendorName: row.vendorName,
      invoiceNumber: row.invoiceNumber ?? "",
      expenseDate: row.expenseDate,
      category: row.category,
      projectId: row.projectId ?? "",
      subtotalAmount: num(row.subtotalAmount),
      gstAmount: num(row.gstAmount),
      qstAmount: num(row.qstAmount),
      taxAmount: row.gstAmount !== null || row.qstAmount !== null ? "" : num(row.taxAmount),
      totalAmount: num(row.totalAmount),
      currency: row.currency,
      paymentMethod: row.paymentMethod,
      status: row.status,
      description: row.description ?? "",
      notes: row.notes ?? "",
      scanSource: row.scanSource,
      scanConfidence: row.scanConfidence,
      receipt: row.receipt ? { storageKey: "", name: row.receipt.name, mimeType: row.receipt.mimeType, sizeBytes: row.receipt.sizeBytes, href: row.receipt.href } : null,
      postToAccounting: false,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function exportCsv() {
    downloadCsv("depenses-achats-" + today() + ".csv", [
      ["date", "type", "fournisseur", "facture", "categorie", "sous_total", "taxes", "total", "devise", "paiement", "debit", "credit", "comptabilise"],
      ...expenses.map((e) => [
        e.expenseDate,
        EXPENSE_KIND_LABELS[e.kind],
        e.vendorName,
        e.invoiceNumber ?? "",
        EXPENSE_CATEGORY_LABELS[e.category],
        String(e.subtotalAmount),
        String(e.taxAmount),
        String(e.totalAmount),
        e.currency,
        PAYMENT_METHOD_LABELS[e.paymentMethod],
        e.debitAccountCode,
        e.creditAccountCode,
        e.posted ? "oui" : "non",
      ]),
    ]);
  }

  const previewHref = sanitizeReceiptHref(form.receipt?.href ?? null);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <div>
      <PageHeader
        title={t("expenses.title")}
        description="Scannez une facture (photo ou PDF), validez les informations, et la dépense ou l'achat est classé et comptabilisé automatiquement."
        actions={
          <>
            <Button variant="outline" type="button" onClick={exportCsv}>
              <Download className="mr-1 h-4 w-4" /> Exporter CSV
            </Button>
            <Link href="/accounting">
              <Button variant="outline" type="button">
                <Calculator className="mr-1 h-4 w-4" /> {t("expenses.accountingBtn")}
              </Button>
            </Link>
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("expenses.totalExpenses")} value={money(summary?.totalExpenses ?? 0)} />
        <StatCard label={t("expenses.totalPurchases")} value={money(summary?.totalPurchases ?? 0)} />
        <StatCard label={t("expenses.taxesPaid")} value={money(summary?.totalTaxes ?? 0)} hint={t("expenses.taxesHint")} />
        <StatCard
          label={t("expenses.postedEntries")}
          value={String(summary?.postedCount ?? 0) + " / " + String(summary?.count ?? 0)}
          hint={summary?.unpostedCount ? t("expenses.unpostedHint", { count: summary.unpostedCount }) : t("expenses.allPostedHint")}
        />
      </div>

      {error ? <p className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p> : null}

      {canManage ? (
        <div className="mb-6 grid gap-4 xl:grid-cols-5">
          <Card className="xl:col-span-2">
            <CardHeader>
              <CardTitle>{t("expenses.scanTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  onFiles(e.dataTransfer.files);
                }}
                className={"flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-6 text-center " + (dragOver ? "border-brand-500 bg-brand-50/60" : "border-border")}
              >
                <Receipt className="h-8 w-8 text-brand-500" />
                <p className="text-sm text-muted-foreground">{t("expenses.dropHint")}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button type="button" disabled={scanning} onClick={() => fileRef.current?.click()}>
                    <Upload className="mr-1 h-4 w-4" /> {scanning ? "Lecture…" : "Scanner une facture (photo / PDF)"}
                  </Button>
                  <Button type="button" variant="outline" disabled={scanning} onClick={() => cameraRef.current?.click()}>
                    <Camera className="mr-1 h-4 w-4" /> Prendre une photo
                  </Button>
                </div>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
                <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
              </div>
              <button type="button" className="text-xs text-brand-600 underline" onClick={() => setShowPaste((v) => !v)}>
                {showPaste ? t("expenses.hidePaste") : t("expenses.showPaste")}
              </button>
              {showPaste ? (
                <div className="space-y-2">
                  <Textarea rows={6} value={pasteText} maxLength={20000} onChange={(e) => setPasteText(e.target.value)} placeholder={"RONA\nFacture no: 123456\nDate: 2026-12-10\nSous-total 100,00\nTPS 5,00\nTVQ 9,98\nTotal 114,98"} />
                  <Button type="button" variant="outline" disabled={scanning || !pasteText.trim()} onClick={() => void scan(null, pasteText)}>
                    Analyser le texte
                  </Button>
                </div>
              ) : null}
              {scanInfo ? (
                <div className={"rounded-md border p-3 text-sm " + (scanInfo.mode === "manual_assist" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900")}>
                  <p>{scanInfo.message}</p>
                  {scanInfo.warnings.map((w) => (
                    <p key={w} className="mt-1 text-xs">{w}</p>
                  ))}
                </div>
              ) : null}
              {form.receipt ? (
                <div className="rounded-md border border-border p-2">
                  <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                    <span className="truncate">{form.receipt.name}</span>
                    <Badge>{SCAN_SOURCE_LABELS[form.scanSource]}{form.scanConfidence !== null ? " · " + Math.round(form.scanConfidence * 100) + " %" : ""}</Badge>
                  </div>
                  {previewHref && form.receipt.mimeType.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewHref} alt={t("expenses.previewAlt")} className="max-h-80 w-full rounded object-contain" />
                  ) : previewHref ? (
                    <a href={previewHref} target="_blank" rel="noopener noreferrer" className="text-sm text-brand-600 underline">{t("expenses.openPdf")}</a>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card className="xl:col-span-3">
            <CardHeader>
              <CardTitle>{editingId ? t("expenses.editTitle") : t("expenses.validateTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                {(["expense", "purchase"] as const).map((k) => (
                  <Button key={k} type="button" variant={form.kind === k ? "default" : "outline"} onClick={() => set("kind", k)}>
                    {EXPENSE_KIND_LABELS[k]}
                  </Button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">Fournisseur<Input value={form.vendorName} maxLength={160} onChange={(e) => set("vendorName", e.target.value)} /></label>
                <label className="text-sm">N° de facture<Input value={form.invoiceNumber} maxLength={60} onChange={(e) => set("invoiceNumber", e.target.value)} /></label>
                <label className="text-sm">Date de la facture<Input type="date" value={form.expenseDate} onChange={(e) => set("expenseDate", e.target.value)} /></label>
                <label className="text-sm">Catégorie
                  <select className={fieldClass} value={form.category} onChange={(e) => set("category", e.target.value as ExpenseCategory)}>
                    {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{EXPENSE_CATEGORY_LABELS[c]}</option>)}
                  </select>
                </label>
                <label className="text-sm">Chantier (optionnel)
                  <select className={fieldClass} value={form.projectId} onChange={(e) => set("projectId", e.target.value)}>
                    <option value="">{t("expenses.none")}</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
                <label className="text-sm">Mode de paiement
                  <select className={fieldClass} value={form.paymentMethod} onChange={(e) => { const m = e.target.value as PaymentMethod; setForm((f) => ({ ...f, paymentMethod: m, status: m === "payable" ? "recorded" : f.status === "recorded" ? "paid" : f.status })); }}>
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
                  </select>
                </label>
                <label className="text-sm">Sous-total<Input inputMode="decimal" value={form.subtotalAmount} onChange={(e) => set("subtotalAmount", e.target.value)} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-sm">TPS<Input inputMode="decimal" value={form.gstAmount} onChange={(e) => set("gstAmount", e.target.value)} /></label>
                  <label className="text-sm">TVQ<Input inputMode="decimal" value={form.qstAmount} onChange={(e) => set("qstAmount", e.target.value)} /></label>
                </div>
                <label className="text-sm">Taxes totales (si non détaillées)<Input inputMode="decimal" value={form.taxAmount} placeholder={taxTotal ? taxTotal.toFixed(2) : "0.00"} onChange={(e) => set("taxAmount", e.target.value)} /></label>
                <label className="text-sm font-medium">Total TTC<Input inputMode="decimal" value={form.totalAmount} onChange={(e) => set("totalAmount", e.target.value)} /></label>
                <label className="text-sm">Statut
                  <select className={fieldClass} value={form.status} onChange={(e) => set("status", e.target.value as ExpenseStatus)}>
                    {EXPENSE_STATUSES.map((s) => <option key={s} value={s}>{EXPENSE_STATUS_LABELS[s]}</option>)}
                  </select>
                </label>
                <label className="text-sm">Devise
                  <select className={fieldClass} value={form.currency} onChange={(e) => set("currency", e.target.value)}>
                    <option value="CAD">CAD</option><option value="USD">USD</option><option value="EUR">EUR</option>
                  </select>
                </label>
              </div>
              <label className="block text-sm">Description<Input value={form.description} maxLength={500} onChange={(e) => set("description", e.target.value)} /></label>
              <label className="block text-sm">Notes<Textarea rows={2} value={form.notes} maxLength={2000} onChange={(e) => set("notes", e.target.value)} /></label>

              {!editingId ? (
                <label className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
                  <input type="checkbox" className="mt-1" checked={form.postToAccounting} onChange={(e) => set("postToAccounting", e.target.checked)} />
                  <span>
                    <span className="font-medium">{t("expenses.autoPost")}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Dr {accountLabel(debit)} : {money(roundMoney(total - taxTotal), form.currency)}
                      {taxTotal > 0 ? " · Dr " + accountLabel("1300") + " : " + money(taxTotal, form.currency) : ""}
                      {" · Cr "}{accountLabel(credit)} : {money(total, form.currency)}
                    </span>
                  </span>
                </label>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy || !form.vendorName.trim() || !form.totalAmount} onClick={() => void save()}>
                  {busy ? t("expenses.saving") : editingId ? t("expenses.update") : t("expenses.save")}
                </Button>
                <Button type="button" variant="outline" onClick={() => { setForm(emptyForm()); setEditingId(null); setScanInfo(null); }}>
                  {t("expenses.reset")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("expenses.listTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex flex-wrap items-end gap-2">
            {(["", "expense", "purchase"] as const).map((k) => (
              <Button key={k || "all"} type="button" size="sm" variant={kindFilter === k ? "default" : "outline"} onClick={() => setKindFilter(k)}>
                {k ? EXPENSE_KIND_LABELS[k] + "s" : "Tous"}
              </Button>
            ))}
            <select className={fieldClass + " max-w-56"} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as "" | ExpenseCategory)}>
              <option value="">{t("expenses.allCategories")}</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{EXPENSE_CATEGORY_LABELS[c]}</option>)}
            </select>
            <Input className="max-w-64" placeholder={t("expenses.searchPlaceholder")} value={search} maxLength={80} onChange={(e) => setSearch(e.target.value)} />
            <Input className="max-w-40" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t("expenses.from")} />
            <Input className="max-w-40" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t("expenses.to")} />
          </div>
          {expenses.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Aucune dépense pour ces filtres. Scannez votre première facture ci-dessus.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-2">{t("expenses.col.date")}</th>
                    <th className="py-2 pr-2">{t("expenses.col.vendor")}</th>
                    <th className="py-2 pr-2">{t("expenses.col.type")}</th>
                    <th className="py-2 pr-2">{t("expenses.col.category")}</th>
                    <th className="py-2 pr-2">{t("expenses.col.site")}</th>
                    <th className="py-2 pr-2 text-right">{t("expenses.col.taxes")}</th>
                    <th className="py-2 pr-2 text-right">{t("expenses.col.total")}</th>
                    <th className="py-2 pr-2">{t("expenses.col.receipt")}</th>
                    <th className="py-2 pr-2">{t("expenses.col.accounting")}</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {expenses.map((e) => (
                    <tr key={e.id} className="border-t border-border align-top">
                      <td className="py-2 pr-2 whitespace-nowrap">{e.expenseDate}</td>
                      <td className="py-2 pr-2">
                        <span className="font-medium">{e.vendorName}</span>
                        {e.invoiceNumber ? <span className="block text-xs text-muted-foreground">N° {e.invoiceNumber}</span> : null}
                      </td>
                      <td className="py-2 pr-2"><Badge className={e.kind === "purchase" ? "border-violet-200 bg-violet-50 text-violet-700" : "border-sky-200 bg-sky-50 text-sky-700"}>{EXPENSE_KIND_LABELS[e.kind]}</Badge></td>
                      <td className="py-2 pr-2">{EXPENSE_CATEGORY_LABELS[e.category]}</td>
                      <td className="py-2 pr-2 text-xs">{e.projectLabel ?? "—"}</td>
                      <td className="py-2 pr-2 text-right">{money(e.taxAmount, e.currency)}</td>
                      <td className="py-2 pr-2 text-right font-medium">{money(e.totalAmount, e.currency)}</td>
                      <td className="py-2 pr-2"><ReceiptLink receipt={e.receipt} /></td>
                      <td className="py-2 pr-2">
                        {e.posted ? (
                          <span className="flex flex-wrap items-center gap-1">
                            <Link href="/accounting"><Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">{t("expenses.posted")}</Badge></Link>
                            {canManage ? <button type="button" className="text-xs text-muted-foreground underline" onClick={() => void unpostOne(e.id)}>annuler</button> : null}
                          </span>
                        ) : canManage ? (
                          <Button type="button" size="sm" variant="outline" onClick={() => void postOne(e.id)}>{t("expenses.post")}</Button>
                        ) : (
                          <Badge>{t("expenses.unposted")}</Badge>
                        )}
                      </td>
                      <td className="py-2 whitespace-nowrap">
                        {canManage ? (
                          <span className="flex gap-1">
                            <Button type="button" size="sm" variant="ghost" aria-label="Modifier" onClick={() => edit(e)}><Pencil className="h-3 w-3" /></Button>
                            <Button type="button" size="sm" variant="ghost" aria-label="Supprimer" onClick={() => void removeOne(e)}><Trash2 className="h-3 w-3" /></Button>
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
