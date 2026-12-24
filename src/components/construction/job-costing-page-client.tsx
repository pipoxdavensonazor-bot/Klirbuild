"use client";

import { useI18n } from "@/lib/i18n/client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Plus, Trash2 } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  BUDGET_ALERT_LABELS,
  JOB_EXPENSE_CATEGORIES,
  JOB_EXPENSE_CATEGORY_LABELS,
  PO_STATUS_LABELS,
  PO_STATUSES,
  VENDOR_STATUS_LABELS,
  VENDOR_STATUSES,
  sanitizeReceiptHref,
  type BudgetAlert,
  type ExpenseRecord,
  type JobCostingSnapshot,
  type JobCostingSummary,
  type PurchaseOrderRecord,
  type PurchaseOrderStatus,
  type VendorRecord,
} from "@/lib/construction/job-costing";

type Tab = "margin" | "vendors" | "orders" | "expenses";

const fieldClass =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

function moneyLabel(amount: number) {
  return new Intl.NumberFormat("fr-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function pctLabel(value: number | null) {
  if (value == null) return "—";
  return `${value.toLocaleString("fr-CA", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

async function sendJson(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; expense?: ExpenseRecord };
  if (!res.ok) throw new Error(data.error || "Enregistrement impossible.");
  return data;
}

function alertTone(alert: BudgetAlert) {
  if (alert === "exceeded") return "border-red-200 bg-red-50 text-red-800";
  if (alert === "warning") return "border-amber-200 bg-amber-50 text-amber-900";
  return "border-emerald-200 bg-emerald-50 text-emerald-800";
}

function ReceiptView({ receipt }: { receipt: ExpenseRecord["receipt"] }) {
  const { t } = useI18n();
  if (!receipt) return <span className="text-xs text-muted-foreground">{t("cos.costing.noReceipt")}</span>;
  const href = sanitizeReceiptHref(receipt.href);
  return (
    <span className="block">
      {href ? (
        <a href={href} className="text-sm text-brand-600 underline">
          {receipt.name}
        </a>
      ) : (
        <span className="text-sm">{receipt.name}</span>
      )}
    </span>
  );
}

export function JobCostingPageClient() {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("margin");
  const [data, setData] = useState<JobCostingSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [jobFilter, setJobFilter] = useState("");
  const [selectedId, setSelectedId] = useState("");

  async function load() {
    setError("");
    const res = await fetch("/api/construction/job-costing");
    const body = (await res.json().catch(() => ({}))) as JobCostingSnapshot & { error?: string };
    if (!res.ok) {
      setError(body.error || "Chargement impossible.");
      setLoading(false);
      return;
    }
    setData(body);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Enregistrement impossible.";
      await load();
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    setError("");
    const query = jobFilter ? `?format=csv&jobId=${encodeURIComponent(jobFilter)}` : "?format=csv";
    const res = await fetch(`/api/construction/job-costing${query}`);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error || "Export impossible.");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "rentabilite-chantiers.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const summaries = useMemo(() => {
    const rows = data?.summaries ?? [];
    return jobFilter ? rows.filter((row) => row.jobId === jobFilter) : rows;
  }, [data, jobFilter]);
  const selected = summaries.find((row) => row.jobId === selectedId) ?? summaries[0] ?? null;
  const atRisk = summaries.filter((row) => row.alert !== "ok").length;
  const totalMargin = summaries.reduce((sum, row) => sum + row.margin, 0);
  const totalActual = summaries.reduce((sum, row) => sum + row.actualCost, 0);

  if (loading) return <p className="p-8 text-muted-foreground">Chargement…</p>;

  return (
    <div>
      <PageHeader
        title={t("cos.costing.title")}
        description={t("cos.costing.desc")}
        actions={
          <Button variant="outline" onClick={() => void exportCsv()} disabled={busy}>
            <Download className="h-4 w-4" />
            Exporter CSV
          </Button>
        }
      />
      {error ? <p className="mb-4 text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="mb-4 text-sm text-emerald-700">{notice}</p> : null}
      <div className="mb-4 flex gap-1 overflow-x-auto">
        {(
          [
            ["margin", t("cos.costing.tabMargin")],
            ["vendors", t("cos.costing.tabVendors")],
            ["orders", t("cos.costing.tabPo")],
            ["expenses", t("cos.costing.tabExpenses")],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm ${
              tab === id ? "bg-brand-500 text-white" : "text-muted-foreground hover:bg-slate-100"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="mb-4 block max-w-sm text-sm">
        <span className="mb-1 block text-muted-foreground">Filtrer par chantier</span>
        <select className={fieldClass} value={jobFilter} onChange={(event) => setJobFilter(event.target.value)}>
          <option value="">Tous les chantiers</option>
          {(data?.summaries ?? []).map((job) => (
            <option key={job.jobId} value={job.jobId}>
              {job.number} · {job.name}
            </option>
          ))}
        </select>
      </label>

      {tab === "margin" ? (
        <MarginTab
          summaries={summaries}
          selected={selected}
          atRisk={atRisk}
          totalMargin={totalMargin}
          totalActual={totalActual}
          unlinked={data?.unlinkedTimeEntries ?? []}
          busy={busy}
          onSelect={setSelectedId}
          onLink={(timeEntryId, jobId) =>
            run(async () => {
              await sendJson("/api/construction/job-costing/labor", "POST", { timeEntryId, jobId });
              setNotice(jobId ? "Heures attribuées au chantier." : "Heures retirées du chantier.");
            })
          }
        />
      ) : null}
      {tab === "vendors" ? (
        <VendorsTab
          vendors={data?.vendors ?? []}
          busy={busy}
          onSave={(id, body) =>
            run(async () => {
              await sendJson(
                id ? `/api/construction/job-costing/vendors/${id}` : "/api/construction/job-costing/vendors",
                id ? "PATCH" : "POST",
                body
              );
              setNotice("Fournisseur enregistré.");
            })
          }
          onDelete={(id) =>
            run(async () => {
              if (!confirm("Supprimer ce fournisseur ?")) return;
              await sendJson(`/api/construction/job-costing/vendors/${id}`, "DELETE");
              setNotice("Fournisseur supprimé.");
            })
          }
        />
      ) : null}
      {tab === "orders" ? (
        <OrdersTab
          orders={(data?.purchaseOrders ?? []).filter((order) => !jobFilter || order.jobId === jobFilter)}
          jobs={data?.summaries ?? []}
          vendors={data?.vendors ?? []}
          busy={busy}
          onSave={(id, body) =>
            run(async () => {
              await sendJson(
                id
                  ? `/api/construction/job-costing/purchase-orders/${id}`
                  : "/api/construction/job-costing/purchase-orders",
                id ? "PATCH" : "POST",
                body
              );
              setNotice("Bon de commande enregistré.");
            })
          }
          onDelete={(id) =>
            run(async () => {
              if (!confirm("Supprimer ce bon de commande ?")) return;
              await sendJson(`/api/construction/job-costing/purchase-orders/${id}`, "DELETE");
              setNotice("Bon de commande supprimé.");
            })
          }
        />
      ) : null}
      {tab === "expenses" ? (
        <ExpensesTab
          expenses={(data?.expenses ?? []).filter((expense) => !jobFilter || expense.jobId === jobFilter)}
          jobs={data?.summaries ?? []}
          vendors={data?.vendors ?? []}
          orders={data?.purchaseOrders ?? []}
          busy={busy}
          onSave={(id, body, file) =>
            run(async () => {
              const saved = await sendJson(
                id ? `/api/construction/job-costing/expenses/${id}` : "/api/construction/job-costing/expenses",
                id ? "PATCH" : "POST",
                body
              );
              const expenseId =
                id ||
                (saved && typeof saved === "object" && "expense" in saved
                  ? (saved.expense as ExpenseRecord).id
                  : "");
              if (file && expenseId) {
                const form = new FormData();
                form.append("file", file);
                const res = await fetch(`/api/construction/job-costing/expenses/${expenseId}/receipt`, {
                  method: "POST",
                  body: form,
                });
                const payload = (await res.json().catch(() => ({}))) as { error?: string };
                if (!res.ok) throw new Error(payload.error || "Reçu non enregistré.");
              }
              setNotice("Dépense enregistrée.");
            })
          }
          onDelete={(id) =>
            run(async () => {
              if (!confirm("Supprimer cette dépense ?")) return;
              await sendJson(`/api/construction/job-costing/expenses/${id}`, "DELETE");
              setNotice("Dépense supprimée.");
            })
          }
          onClearReceipt={(id) =>
            run(async () => {
              await sendJson(`/api/construction/job-costing/expenses/${id}/receipt`, "DELETE");
              setNotice("Reçu retiré.");
            })
          }
        />
      ) : null}
    </div>
  );
}

function MarginTab({
  summaries,
  selected,
  atRisk,
  totalMargin,
  totalActual,
  unlinked,
  busy,
  onSelect,
  onLink,
}: {
  summaries: JobCostingSummary[];
  selected: JobCostingSummary | null;
  atRisk: number;
  totalMargin: number;
  totalActual: number;
  unlinked: JobCostingSnapshot["unlinkedTimeEntries"];
  busy: boolean;
  onSelect: (id: string) => void;
  onLink: (timeEntryId: string, jobId: string | null) => void;
}) {
  const { t } = useI18n();
  const [entryId, setEntryId] = useState("");
  return (
    <div>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label={t("cos.costing.actualCost")} value={moneyLabel(totalActual)} hint={t("cos.costing.actualHint")} />
        <StatCard label={t("cos.costing.grossMargin")} value={moneyLabel(totalMargin)} hint={t("cos.costing.marginHint")} />
        <StatCard label={t("cos.costing.atRisk")} value={String(atRisk)} hint={t("cos.costing.atRiskHint")} />
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Revenu = estimés acceptés, sinon valeur du contrat, plus les ordres de changement approuvés.
        Le coût réel additionne les heures liées (taux horaire, ou taux de la fiche de paie approuvée/payée),
        les dépenses et le solde des bons envoyés, reçus ou facturés qui ne sont pas déjà couverts par une dépense.
      </p>
      {summaries.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Aucun chantier. <Link href="/construction/jobs" className="text-brand-600 underline">Créer un chantier</Link>
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-muted-foreground dark:bg-slate-900/40">
              <tr>
                <th className="px-3 py-2">Chantier</th>
                <th className="px-3 py-2">Revenu</th>
                <th className="px-3 py-2">Coût réel</th>
                <th className="px-3 py-2">Marge</th>
                <th className="px-3 py-2">Alerte</th>
              </tr>
            </thead>
            <tbody>
              {summaries.map((row) => (
                <tr
                  key={row.jobId}
                  className={`cursor-pointer border-t border-border ${selected?.jobId === row.jobId ? "bg-brand-50/60" : ""}`}
                  onClick={() => onSelect(row.jobId)}
                >
                  <td className="px-3 py-2">
                    <p className="font-medium">{row.number} · {row.name}</p>
                    <p className="text-xs text-muted-foreground">{row.clientName}</p>
                  </td>
                  <td className="px-3 py-2">{moneyLabel(row.revenue)}</td>
                  <td className="px-3 py-2">{moneyLabel(row.actualCost)}</td>
                  <td className={`px-3 py-2 ${row.margin < 0 ? "text-red-700" : ""}`}>
                    {moneyLabel(row.margin)} ({pctLabel(row.marginPct)})
                  </td>
                  <td className="px-3 py-2">
                    <Badge className={alertTone(row.alert)}>{BUDGET_ALERT_LABELS[row.alert]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selected ? <JobDetail row={selected} /> : null}
      <Card className="mt-4">
        <CardHeader><CardTitle>{t("cos.costing.assignHours")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Les pointages ne comptent dans le coût de main-d{"'"}œuvre qu{"'"}une fois liés à un chantier.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[240px] flex-1 text-sm">
              <span className="mb-1 block text-muted-foreground">{t("cos.costing.unlinkedEntry")}</span>
              <select className={fieldClass} value={entryId} onChange={(event) => setEntryId(event.target.value)}>
                <option value="">Choisir</option>
                {unlinked.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.employeeName} · {entry.clockInAt.slice(0, 10)} · {entry.hours} h
                  </option>
                ))}
              </select>
            </label>
            <Button
              disabled={busy || !entryId || !selected}
              onClick={() => selected && onLink(entryId, selected.jobId)}
            >
              Attribuer
            </Button>
          </div>
          {selected?.laborLines.length ? (
            <ul className="space-y-2">
              {selected.laborLines.map((line) => (
                <li key={line.timeEntryId || `${line.employeeId}-${line.date}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                  <span>
                    {line.employeeName || "Employé"} · {line.date} · {line.hours} h · {moneyLabel(line.cost)}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {line.source === "payslip" ? "Fiche de paie" : line.source === "unrated" ? "Taux manquant" : "Taux horaire"}
                    </span>
                  </span>
                  {line.timeEntryId ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => onLink(line.timeEntryId, null)}>
                      Retirer
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("cos.costing.noHours")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function JobDetail({ row }: { row: JobCostingSummary }) {
  const ratio = row.budgetCost > 0 ? Math.min(100, (row.actualCost / row.budgetCost) * 100) : row.actualCost > 0 ? 100 : 0;
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>{row.number} · {row.name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className={`rounded-lg border px-3 py-2 text-sm ${alertTone(row.alert)}`}>
          {BUDGET_ALERT_LABELS[row.alert]}
          {row.budgetCost > 0 ? ` · ${pctLabel((row.actualCost / row.budgetCost) * 100)} du budget` : ""}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full ${row.alert === "exceeded" ? "bg-red-600" : row.alert === "warning" ? "bg-amber-500" : "bg-emerald-600"}`}
            style={{ width: `${ratio}%` }}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <p>Contrat : {moneyLabel(row.contractValue)}</p>
          <p>Estimés acceptés : {moneyLabel(row.acceptedEstimates)}</p>
          <p>Ordres approuvés : {moneyLabel(row.approvedChangeOrders)}</p>
          <p>Budget : {moneyLabel(row.budgetCost)}</p>
          <p>Main-d{"'"}œuvre : {moneyLabel(row.laborCost)}</p>
          <p>Dépenses : {moneyLabel(row.expenseCost)}</p>
          <p>PO engagés : {moneyLabel(row.committedPurchaseOrders)}</p>
          <p>Source revenu : {row.revenueSource === "estimates" ? "Estimés acceptés" : "Valeur du contrat"}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-5 text-sm">
          {JOB_EXPENSE_CATEGORIES.map((category) => (
            <p key={category}>
              {JOB_EXPENSE_CATEGORY_LABELS[category]} : {moneyLabel(row.expenseByCategory[category])}
            </p>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function VendorsTab({
  vendors,
  busy,
  onSave,
  onDelete,
}: {
  vendors: VendorRecord[];
  busy: boolean;
  onSave: (id: string | null, body: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useI18n();
  const [id, setId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    contactName: "",
    email: "",
    phone: "",
    taxNumber: "",
    notes: "",
    status: "active",
  });

  function edit(vendor: VendorRecord) {
    setId(vendor.id);
    setForm({
      name: vendor.name,
      contactName: vendor.contactName,
      email: vendor.email,
      phone: vendor.phone,
      taxNumber: vendor.taxNumber,
      notes: vendor.notes,
      status: vendor.status,
    });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <Card>
        <CardHeader><CardTitle>{id ? t("cos.costing.editVendor") : t("cos.costing.newVendor")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Input placeholder="Nom" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <Input placeholder="Contact" value={form.contactName} onChange={(event) => setForm({ ...form, contactName: event.target.value })} />
          <Input placeholder="Courriel" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
          <Input placeholder="Téléphone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
          <Input placeholder="N° de taxe" value={form.taxNumber} onChange={(event) => setForm({ ...form, taxNumber: event.target.value })} />
          <Textarea placeholder="Notes" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          <select className={fieldClass} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
            {VENDOR_STATUSES.map((status) => (
              <option key={status} value={status}>{VENDOR_STATUS_LABELS[status]}</option>
            ))}
          </select>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => onSave(id, form)}>Enregistrer</Button>
            {id ? (
              <Button
                variant="outline"
                onClick={() => {
                  setId(null);
                  setForm({ name: "", contactName: "", email: "", phone: "", taxNumber: "", notes: "", status: "active" });
                }}
              >
                Annuler
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t("cos.costing.tabVendors")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {vendors.length === 0 ? <p className="text-sm text-muted-foreground">Aucun fournisseur.</p> : null}
          {vendors.map((vendor) => (
            <div key={vendor.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
              <div>
                <p className="font-medium">{vendor.name}</p>
                <p className="text-xs text-muted-foreground">
                  {[vendor.contactName, vendor.email, vendor.phone, vendor.taxNumber].filter(Boolean).join(" · ") || "Sans contact"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{VENDOR_STATUS_LABELS[vendor.status]}</Badge>
                <Button size="sm" variant="outline" onClick={() => edit(vendor)}>Modifier</Button>
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => onDelete(vendor.id)}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function OrdersTab({
  orders,
  jobs,
  vendors,
  busy,
  onSave,
  onDelete,
}: {
  orders: PurchaseOrderRecord[];
  jobs: JobCostingSummary[];
  vendors: VendorRecord[];
  busy: boolean;
  onSave: (id: string | null, body: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useI18n();
  const [id, setId] = useState<string | null>(null);
  const [form, setForm] = useState({
    number: `BC-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
    jobId: jobs[0]?.jobId ?? "",
    vendorId: vendors[0]?.id ?? "",
    status: "draft" as PurchaseOrderStatus,
    expectedDelivery: "",
    notes: "",
    taxAmount: "0",
    lines: [{ description: "", quantity: "1", unitCost: "0" }],
  });

  function edit(order: PurchaseOrderRecord) {
    setId(order.id);
    setForm({
      number: order.number,
      jobId: order.jobId,
      vendorId: order.vendorId,
      status: order.status,
      expectedDelivery: order.expectedDelivery ?? "",
      notes: order.notes,
      taxAmount: String(order.taxAmount),
      lines: order.lines.map((line) => ({
        description: line.description,
        quantity: String(line.quantity),
        unitCost: String(line.unitCost),
      })),
    });
  }

  const subtotal = form.lines.reduce((sum, line) => {
    const qty = Number(line.quantity);
    const cost = Number(line.unitCost);
    if (!Number.isFinite(qty) || !Number.isFinite(cost)) return sum;
    return sum + qty * cost;
  }, 0);
  const total = subtotal + (Number(form.taxAmount) || 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>{id ? t("cos.costing.editPo") : t("cos.costing.newPo")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {jobs.length === 0 || vendors.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Un chantier et un fournisseur sont requis.{" "}
              <Link href="/construction/jobs" className="text-brand-600 underline">Chantiers</Link>
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input value={form.number} onChange={(event) => setForm({ ...form, number: event.target.value })} placeholder="N° BC" />
            <select className={fieldClass} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as PurchaseOrderStatus })}>
              {PO_STATUSES.map((status) => (
                <option key={status} value={status}>{PO_STATUS_LABELS[status]}</option>
              ))}
            </select>
            <select className={fieldClass} value={form.jobId} onChange={(event) => setForm({ ...form, jobId: event.target.value })}>
              {jobs.map((job) => (
                <option key={job.jobId} value={job.jobId}>{job.number} · {job.name}</option>
              ))}
            </select>
            <select className={fieldClass} value={form.vendorId} onChange={(event) => setForm({ ...form, vendorId: event.target.value })}>
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>{vendor.name}</option>
              ))}
            </select>
            <Input type="date" value={form.expectedDelivery} onChange={(event) => setForm({ ...form, expectedDelivery: event.target.value })} />
            <Input type="number" min="0" step="0.01" value={form.taxAmount} onChange={(event) => setForm({ ...form, taxAmount: event.target.value })} placeholder="Taxes ($)" />
          </div>
          {form.lines.map((line, index) => (
            <div key={index} className="grid gap-2 sm:grid-cols-[1fr_100px_120px_auto]">
              <Input
                placeholder="Description"
                value={line.description}
                onChange={(event) => {
                  const lines = [...form.lines];
                  lines[index] = { ...line, description: event.target.value };
                  setForm({ ...form, lines });
                }}
              />
              <Input
                type="number"
                min="0"
                step="0.001"
                value={line.quantity}
                onChange={(event) => {
                  const lines = [...form.lines];
                  lines[index] = { ...line, quantity: event.target.value };
                  setForm({ ...form, lines });
                }}
              />
              <Input
                type="number"
                min="0"
                step="0.01"
                value={line.unitCost}
                onChange={(event) => {
                  const lines = [...form.lines];
                  lines[index] = { ...line, unitCost: event.target.value };
                  setForm({ ...form, lines });
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setForm({ ...form, lines: form.lines.filter((_, i) => i !== index) })}
              >
                Retirer
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setForm({ ...form, lines: [...form.lines, { description: "", quantity: "1", unitCost: "0" }] })}
            >
              <Plus className="h-4 w-4" /> Ligne
            </Button>
            <p className="text-sm">Sous-total {moneyLabel(subtotal)} · Total {moneyLabel(total)}</p>
          </div>
          <Textarea placeholder="Notes" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          <Button
            disabled={busy || !form.jobId || !form.vendorId}
            onClick={() =>
              onSave(id, {
                number: form.number,
                jobId: form.jobId,
                vendorId: form.vendorId,
                status: form.status,
                expectedDelivery: form.expectedDelivery || null,
                notes: form.notes,
                taxAmount: Number(form.taxAmount) || 0,
                lines: form.lines.map((line) => ({
                  description: line.description,
                  quantity: Number(line.quantity),
                  unitCost: Number(line.unitCost),
                })),
              })
            }
          >
            Enregistrer
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2 py-4">
          {orders.length === 0 ? <p className="text-sm text-muted-foreground">Aucun bon de commande.</p> : null}
          {orders.map((order) => (
            <div key={order.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
              <div>
                <p className="font-medium">{order.number} · {order.vendorName}</p>
                <p className="text-xs text-muted-foreground">
                  {order.jobNumber} {order.jobName} · {moneyLabel(order.total)}
                  {order.expectedDelivery ? ` · livraison ${order.expectedDelivery}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{PO_STATUS_LABELS[order.status]}</Badge>
                <Button size="sm" variant="outline" onClick={() => edit(order)}>Modifier</Button>
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => onDelete(order.id)}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function ExpensesTab({
  expenses,
  jobs,
  vendors,
  orders,
  busy,
  onSave,
  onDelete,
  onClearReceipt,
}: {
  expenses: ExpenseRecord[];
  jobs: JobCostingSummary[];
  vendors: VendorRecord[];
  orders: PurchaseOrderRecord[];
  busy: boolean;
  onSave: (id: string | null, body: Record<string, unknown>, file: File | null) => void;
  onDelete: (id: string) => void;
  onClearReceipt: (id: string) => void;
}) {
  const { t } = useI18n();
  const [id, setId] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    jobId: jobs[0]?.jobId ?? "",
    vendorId: "",
    purchaseOrderId: "",
    category: "materials",
    amount: "",
    expenseDate: new Date().toISOString().slice(0, 10),
    description: "",
  });
  const jobOrders = orders.filter((order) => order.jobId === form.jobId);

  function edit(expense: ExpenseRecord) {
    setId(expense.id);
    setFile(null);
    setForm({
      jobId: expense.jobId,
      vendorId: expense.vendorId ?? "",
      purchaseOrderId: expense.purchaseOrderId ?? "",
      category: expense.category,
      amount: String(expense.amount),
      expenseDate: expense.expenseDate,
      description: expense.description,
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>{id ? t("cos.costing.editExpense") : t("cos.costing.newExpense")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <select className={fieldClass} value={form.jobId} onChange={(event) => setForm({ ...form, jobId: event.target.value, purchaseOrderId: "" })}>
            {jobs.map((job) => (
              <option key={job.jobId} value={job.jobId}>{job.number} · {job.name}</option>
            ))}
          </select>
          <select className={fieldClass} value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
            {JOB_EXPENSE_CATEGORIES.map((category) => (
              <option key={category} value={category}>{JOB_EXPENSE_CATEGORY_LABELS[category]}</option>
            ))}
          </select>
          <select className={fieldClass} value={form.vendorId} onChange={(event) => setForm({ ...form, vendorId: event.target.value })}>
            <option value="">Fournisseur (optionnel)</option>
            {vendors.map((vendor) => (
              <option key={vendor.id} value={vendor.id}>{vendor.name}</option>
            ))}
          </select>
          <select className={fieldClass} value={form.purchaseOrderId} onChange={(event) => setForm({ ...form, purchaseOrderId: event.target.value })}>
            <option value="">Bon de commande (optionnel)</option>
            {jobOrders.map((order) => (
              <option key={order.id} value={order.id}>{order.number}</option>
            ))}
          </select>
          <Input type="number" min="0" step="0.01" placeholder="Montant ($)" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          <Input type="date" value={form.expenseDate} onChange={(event) => setForm({ ...form, expenseDate: event.target.value })} />
          <Textarea className="sm:col-span-2" placeholder="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block text-muted-foreground">Reçu (JPEG, PNG, WebP, GIF ou PDF, 10 Mo max)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <Button
            disabled={busy || !form.jobId}
            onClick={() =>
              onSave(
                id,
                {
                  jobId: form.jobId,
                  vendorId: form.vendorId || null,
                  purchaseOrderId: form.purchaseOrderId || null,
                  category: form.category,
                  amount: Number(form.amount),
                  expenseDate: form.expenseDate,
                  description: form.description,
                },
                file
              )
            }
          >
            Enregistrer
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-3 py-4">
          {expenses.length === 0 ? <p className="text-sm text-muted-foreground">{t("cos.costing.noExpense")}</p> : null}
          {expenses.map((expense) => (
            <div key={expense.id} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{expense.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {expense.jobNumber} · {JOB_EXPENSE_CATEGORY_LABELS[expense.category]} · {expense.expenseDate} · {moneyLabel(expense.amount)}
                    {expense.vendorName ? ` · ${expense.vendorName}` : ""}
                    {expense.purchaseOrderNumber ? ` · ${expense.purchaseOrderNumber}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => edit(expense)}>Modifier</Button>
                  {expense.receipt ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => onClearReceipt(expense.id)}>
                      {t("cos.costing.removeReceipt")}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="destructive" disabled={busy} onClick={() => onDelete(expense.id)}>
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
              <div className="mt-2">
                <ReceiptView receipt={expense.receipt} />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
