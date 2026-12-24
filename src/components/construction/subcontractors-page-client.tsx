"use client";

import { useI18n } from "@/lib/i18n/client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import {
  DOCUMENT_LABELS,
  type ComplianceAssessment,
  type ComplianceSummary,
  type DocumentCompliance,
  type SubcontractorOperationalStatus,
} from "@/lib/construction/subcontractor-compliance";
import {
  computeHoldback,
  type BillPaymentStatus,
} from "@/lib/construction/subcontractor-holdback";
import type {
  ConstructionJobOption,
  HoldbackTotals,
  SubcontractorBillRecord,
  SubcontractorRecord,
} from "@/lib/construction/subcontractor-types";

const SELECT_CLASS =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm";

const COMPLIANCE_LABEL: Record<DocumentCompliance, string> = {
  compliant: "Conforme",
  expiring_soon: "Expire bientôt",
  expired: "Expiré",
  missing: "Manquant",
};

const COMPLIANCE_CLASS: Record<DocumentCompliance, string> = {
  compliant: "border-emerald-200 bg-emerald-50 text-emerald-800",
  expiring_soon: "border-amber-200 bg-amber-50 text-amber-800",
  expired: "border-red-200 bg-red-50 text-red-800",
  missing: "border-red-200 bg-red-50 text-red-800",
};

const SUB_STATUS_LABEL: Record<SubcontractorOperationalStatus, string> = {
  active: "Actif",
  suspended: "Suspendu",
  inactive: "Inactif",
};

const BILL_STATUS_LABEL: Record<BillPaymentStatus, string> = {
  pending: "En attente",
  approved: "Approuvée",
  paid: "Payée",
};

type SubForm = {
  id: string | null;
  companyName: string;
  trade: string;
  contactName: string;
  email: string;
  phone: string;
  rbqLicenseNumber: string;
  rbqExpiryDate: string;
  insurancePolicyNumber: string;
  insuranceExpiryDate: string;
  cnesstCertNumber: string;
  cnesstExpiryDate: string;
  revenuQuebecExpiryDate: string;
  holdbackRate: string;
  status: SubcontractorOperationalStatus;
  notes: string;
};

type BillForm = {
  id: string | null;
  subcontractorId: string;
  jobId: string;
  number: string;
  description: string;
  grossAmount: string;
  holdbackRate: string;
};

type PendingPayment = {
  billId: string;
  action: "approve" | "pay" | "release_holdback";
  reasons: string[];
};

class ApiError extends Error {
  code?: string;
  compliance?: ComplianceAssessment;

  constructor(message: string, code?: string, compliance?: ComplianceAssessment) {
    super(message);
    this.code = code;
    this.compliance = compliance;
  }
}

function emptySubcontractor(): SubForm {
  return {
    id: null,
    companyName: "",
    trade: "",
    contactName: "",
    email: "",
    phone: "",
    rbqLicenseNumber: "",
    rbqExpiryDate: "",
    insurancePolicyNumber: "",
    insuranceExpiryDate: "",
    cnesstCertNumber: "",
    cnesstExpiryDate: "",
    revenuQuebecExpiryDate: "",
    holdbackRate: "10",
    status: "active",
    notes: "",
  };
}

function subcontractorToForm(row: SubcontractorRecord): SubForm {
  return {
    id: row.id,
    companyName: row.companyName,
    trade: row.trade,
    contactName: row.contactName,
    email: row.email,
    phone: row.phone,
    rbqLicenseNumber: row.rbqLicenseNumber,
    rbqExpiryDate: row.rbqExpiryDate ?? "",
    insurancePolicyNumber: row.insurancePolicyNumber,
    insuranceExpiryDate: row.insuranceExpiryDate ?? "",
    cnesstCertNumber: row.cnesstCertNumber,
    cnesstExpiryDate: row.cnesstExpiryDate ?? "",
    revenuQuebecExpiryDate: row.revenuQuebecExpiryDate ?? "",
    holdbackRate: String(row.holdbackRate),
    status: row.status,
    notes: row.notes,
  };
}

function emptyBill(subcontractorId = "", holdbackRate = "10"): BillForm {
  return {
    id: null,
    subcontractorId,
    jobId: "",
    number: "",
    description: "",
    grossAmount: "",
    holdbackRate,
  };
}

function formatMoney(amount: number) {
  return new Intl.NumberFormat("fr-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatStamp(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium" }).format(date);
}

function Pill({ label, className }: { label: string; className: string }) {
  return (
    <span className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${className}`}>
      {label}
    </span>
  );
}

async function requestJson(path: string, init?: RequestInit) {
  const res = await fetch(apiUrl(path), {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const json = await parseApiResponse(res);
  if (!res.ok) {
    const compliance =
      json.compliance && typeof json.compliance === "object"
        ? (json.compliance as ComplianceAssessment)
        : undefined;
    throw new ApiError(
      typeof json.error === "string" ? json.error : "Opération échouée",
      typeof json.code === "string" ? json.code : undefined,
      compliance
    );
  }
  return json;
}

function Field({
  label,
  children,
  full,
}: {
  label: string;
  children: ReactNode;
  full?: boolean;
}) {
  return (
    <label className={`block text-sm ${full ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function SubcontractorsPageClient() {
  const { t } = useI18n();
  const [subcontractors, setSubcontractors] = useState<SubcontractorRecord[]>([]);
  const [summary, setSummary] = useState<ComplianceSummary | null>(null);
  const [bills, setBills] = useState<SubcontractorBillRecord[]>([]);
  const [jobs, setJobs] = useState<ConstructionJobOption[]>([]);
  const [holdbacks, setHoldbacks] = useState<HoldbackTotals | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [subForm, setSubForm] = useState<SubForm | null>(null);
  const [billForm, setBillForm] = useState<BillForm | null>(null);
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  const load = useCallback(async () => {
    try {
      const [directory, ledger] = await Promise.all([
        requestJson("/api/construction/subcontractors"),
        requestJson("/api/construction/subcontractor-bills"),
      ]);
      setSubcontractors((directory.subcontractors as SubcontractorRecord[]) ?? []);
      setSummary((directory.summary as ComplianceSummary) ?? null);
      setBills((ledger.bills as SubcontractorBillRecord[]) ?? []);
      setJobs((ledger.jobs as ConstructionJobOption[]) ?? []);
      setHoldbacks((ledger.holdbacks as HoldbackTotals) ?? null);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Chargement échoué");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedSub = useMemo(
    () => subcontractors.find((row) => row.id === billForm?.subcontractorId) ?? null,
    [billForm?.subcontractorId, subcontractors]
  );

  const preview = useMemo(() => {
    if (!billForm) return null;
    return computeHoldback(billForm.grossAmount, billForm.holdbackRate);
  }, [billForm]);

  function flash(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3500);
  }

  async function saveSubcontractor() {
    if (!subForm) return;
    setBusy(true);
    setError("");
    try {
      const payload = {
        companyName: subForm.companyName,
        trade: subForm.trade,
        contactName: subForm.contactName,
        email: subForm.email,
        phone: subForm.phone,
        rbqLicenseNumber: subForm.rbqLicenseNumber,
        rbqExpiryDate: subForm.rbqExpiryDate || null,
        insurancePolicyNumber: subForm.insurancePolicyNumber,
        insuranceExpiryDate: subForm.insuranceExpiryDate || null,
        cnesstCertNumber: subForm.cnesstCertNumber,
        cnesstExpiryDate: subForm.cnesstExpiryDate || null,
        revenuQuebecExpiryDate: subForm.revenuQuebecExpiryDate || null,
        holdbackRate: subForm.holdbackRate,
        status: subForm.status,
        notes: subForm.notes,
      };
      if (subForm.id) {
        await requestJson(`/api/construction/subcontractors/${subForm.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        await requestJson("/api/construction/subcontractors", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      setSubForm(null);
      await load();
      flash(subForm.id ? "Sous-traitant mis à jour." : "Sous-traitant ajouté.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enregistrement échoué");
    } finally {
      setBusy(false);
    }
  }

  async function removeSubcontractor(id: string) {
    if (!window.confirm("Supprimer ce sous-traitant ?")) return;
    setBusy(true);
    setError("");
    try {
      await requestJson(`/api/construction/subcontractors/${id}`, { method: "DELETE" });
      await load();
      flash("Sous-traitant supprimé.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suppression échouée");
    } finally {
      setBusy(false);
    }
  }

  async function saveBill() {
    if (!billForm || !preview) return;
    setBusy(true);
    setError("");
    try {
      const payload = {
        subcontractorId: billForm.subcontractorId,
        jobId: billForm.jobId,
        number: billForm.number,
        description: billForm.description,
        grossAmount: preview.grossAmount,
        holdbackRate: preview.holdbackRate,
        status: "pending",
      };
      if (billForm.id) {
        await requestJson(`/api/construction/subcontractor-bills/${billForm.id}`, {
          method: "PATCH",
          body: JSON.stringify({ action: "save", ...payload }),
        });
      } else {
        await requestJson("/api/construction/subcontractor-bills", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      setBillForm(null);
      await load();
      flash(billForm.id ? "Facture mise à jour." : "Facture enregistrée.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enregistrement échoué");
    } finally {
      setBusy(false);
    }
  }

  async function runBillAction(
    billId: string,
    action: PendingPayment["action"],
    acknowledgeRisk = false
  ) {
    setBusy(true);
    setError("");
    try {
      await requestJson(`/api/construction/subcontractor-bills/${billId}`, {
        method: "PATCH",
        body: JSON.stringify({ action, acknowledgeRisk }),
      });
      setPendingPayment(null);
      setAcknowledged(false);
      await load();
      flash(
        action === "release_holdback"
          ? "Retenue libérée."
          : action === "pay"
            ? "Facture marquée payée."
            : "Facture approuvée."
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === "COMPLIANCE_ACK_REQUIRED") {
        setPendingPayment({
          billId,
          action,
          reasons: err.compliance?.blockingReasons ?? [
            "La conformité de ce sous-traitant bloque le paiement.",
          ],
        });
        setAcknowledged(false);
        setError("");
        return;
      }
      setError(err instanceof Error ? err.message : "Opération échouée");
    } finally {
      setBusy(false);
    }
  }

  function askBillAction(bill: SubcontractorBillRecord, action: PendingPayment["action"]) {
    if (bill.compliance.blocksPayment) {
      setPendingPayment({
        billId: bill.id,
        action,
        reasons: bill.compliance.blockingReasons,
      });
      setAcknowledged(false);
      setError("");
      return;
    }
    void runBillAction(bill.id, action, false);
  }

  if (loading) return <p className="p-8 text-muted-foreground">Chargement…</p>;

  const alerts = summary?.alerts ?? [];
  const nonCompliant = (summary?.expired ?? 0) + (summary?.missing ?? 0);

  return (
    <div>
      <PageHeader
        title={t("cos.sub.title")}
        description={t("cos.sub.desc")}
        actions={
          <Button onClick={() => setSubForm(emptySubcontractor())}>
            <Plus className="h-4 w-4" />
            Nouveau sous-traitant
          </Button>
        }
      />

      {notice ? <p className="mb-4 text-sm text-emerald-700">{notice}</p> : null}
      {error ? (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("cos.sub.compliant")} value={String(summary?.compliant ?? 0)} hint={`${summary?.total ?? 0} sous-traitants`} />
        <StatCard
          label={t("cos.sub.expiringSoon")}
          value={String(summary?.expiringSoon ?? 0)}
          hint="Dans les 30 jours"
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <StatCard
          label={t("cos.sub.expiredMissing")}
          value={String(nonCompliant)}
          hint={t("cos.sub.doNotPayHint")}
          icon={<ShieldCheck className="h-4 w-4" />}
        />
        <StatCard
          label={t("cos.sub.holdbacksToRelease")}
          value={formatMoney(holdbacks?.unreleasedAmount ?? 0)}
          hint={`${holdbacks?.unreleasedCount ?? 0} facture(s) approuvée(s) ou payée(s)`}
        />
      </div>

      <Card className="mb-6" id="alertes">
        <CardHeader>
          <CardTitle>{t("cos.sub.alertsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {alerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("cos.sub.noAlerts")}
            </p>
          ) : (
            alerts.map((alert) => (
              <button
                key={`${alert.subcontractorId}-${alert.message}`}
                type="button"
                className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm ${
                  alert.severity === "block"
                    ? "border-red-200 bg-red-50 text-red-900"
                    : "border-amber-200 bg-amber-50 text-amber-950"
                }`}
                onClick={() => {
                  const row = subcontractors.find((item) => item.id === alert.subcontractorId);
                  if (row) setSubForm(subcontractorToForm(row));
                }}
              >
                <span>
                  <span className="font-medium">{alert.companyName}</span>
                  <span className="text-current/80"> · {alert.trade}</span>
                  <span className="mt-0.5 block">{alert.message}</span>
                </span>
                <span className="text-xs font-semibold uppercase tracking-wide">
                  {alert.severity === "block" ? t("cos.sub.payBlock") : t("cos.sub.toRenew")}
                </span>
              </button>
            ))
          )}
        </CardContent>
      </Card>

      {subForm ? (
        <Card className="mb-6 border-brand-200">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">
              {subForm.id ? "Modifier le sous-traitant" : "Nouveau sous-traitant"}
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setSubForm(null)} aria-label="Fermer">
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("cos.sub.company")}>
                <Input value={subForm.companyName} onChange={(e) => setSubForm({ ...subForm, companyName: e.target.value })} />
              </Field>
              <Field label={t("cos.sub.trade")}>
                <Input value={subForm.trade} placeholder="Électricien, plombier…" onChange={(e) => setSubForm({ ...subForm, trade: e.target.value })} />
              </Field>
              <Field label={t("cos.sub.contact")}>
                <Input value={subForm.contactName} onChange={(e) => setSubForm({ ...subForm, contactName: e.target.value })} />
              </Field>
              <Field label={t("cos.field.email")}>
                <Input type="email" value={subForm.email} onChange={(e) => setSubForm({ ...subForm, email: e.target.value })} autoComplete="off" />
              </Field>
              <Field label={t("cos.field.phone")}>
                <Input value={subForm.phone} onChange={(e) => setSubForm({ ...subForm, phone: e.target.value })} autoComplete="off" />
              </Field>
              <Field label={t("cos.sub.defaultHoldback")}>
                <Input type="number" min={0} max={100} step="0.01" value={subForm.holdbackRate} onChange={(e) => setSubForm({ ...subForm, holdbackRate: e.target.value })} />
              </Field>
              <Field label="Licence RBQ">
                <Input value={subForm.rbqLicenseNumber} onChange={(e) => setSubForm({ ...subForm, rbqLicenseNumber: e.target.value })} />
              </Field>
              <Field label="Expiration RBQ">
                <Input type="date" value={subForm.rbqExpiryDate} onChange={(e) => setSubForm({ ...subForm, rbqExpiryDate: e.target.value })} />
              </Field>
              <Field label="Police d'assurance responsabilité">
                <Input value={subForm.insurancePolicyNumber} onChange={(e) => setSubForm({ ...subForm, insurancePolicyNumber: e.target.value })} />
              </Field>
              <Field label="Expiration assurance">
                <Input type="date" value={subForm.insuranceExpiryDate} onChange={(e) => setSubForm({ ...subForm, insuranceExpiryDate: e.target.value })} />
              </Field>
              <Field label="Attestation CNESST">
                <Input value={subForm.cnesstCertNumber} onChange={(e) => setSubForm({ ...subForm, cnesstCertNumber: e.target.value })} />
              </Field>
              <Field label="Expiration CNESST">
                <Input type="date" value={subForm.cnesstExpiryDate} onChange={(e) => setSubForm({ ...subForm, cnesstExpiryDate: e.target.value })} />
              </Field>
              <Field label="Expiration attestation Revenu Québec">
                <Input type="date" value={subForm.revenuQuebecExpiryDate} onChange={(e) => setSubForm({ ...subForm, revenuQuebecExpiryDate: e.target.value })} />
              </Field>
              <Field label={t("cos.field.status")}>
                <select className={SELECT_CLASS} value={subForm.status} onChange={(e) => setSubForm({ ...subForm, status: e.target.value as SubcontractorOperationalStatus })}>
                  <option value="active">Actif</option>
                  <option value="suspended">Suspendu</option>
                  <option value="inactive">Inactif</option>
                </select>
              </Field>
              <Field label={t("cos.field.notes")} full>
                <Textarea value={subForm.notes} onChange={(e) => setSubForm({ ...subForm, notes: e.target.value })} />
              </Field>
            </div>
            <div className="mt-4 flex gap-2">
              <Button disabled={busy} onClick={() => void saveSubcontractor()}>Enregistrer</Button>
              <Button variant="outline" onClick={() => setSubForm(null)}>Annuler</Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <section className="mb-8" id="repertoire">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("cos.sub.directory")}</h2>
        </div>
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-soft">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground dark:bg-slate-900/50">
              <tr>
                <th className="px-4 py-3">Entreprise</th>
                <th className="px-4 py-3">{t("cos.field.trade")}</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">{t("cos.subnav.compliance")}</th>
                <th className="px-4 py-3">Retenue</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {subcontractors.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="px-4 py-3">
                    <p className="font-medium">{row.companyName}</p>
                    <p className="text-xs text-muted-foreground">
                      RBQ {row.rbqLicenseNumber || "—"} · CNESST {row.cnesstCertNumber || "—"}
                    </p>
                  </td>
                  <td className="px-4 py-3">{row.trade}</td>
                  <td className="px-4 py-3">
                    <p>{row.contactName || "—"}</p>
                    <p className="text-xs text-muted-foreground">{row.email || row.phone || "—"}</p>
                  </td>
                  <td className="px-4 py-3">
                    <Pill label={COMPLIANCE_LABEL[row.compliance.overall]} className={COMPLIANCE_CLASS[row.compliance.overall]} />
                    <p className="mt-1 text-xs text-muted-foreground">
                      {DOCUMENT_LABELS.rbq} {COMPLIANCE_LABEL[row.compliance.documents.rbq].toLowerCase()}
                    </p>
                  </td>
                  <td className="px-4 py-3">{row.holdbackRate} %</td>
                  <td className="px-4 py-3">{SUB_STATUS_LABEL[row.status]}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setSubForm(subcontractorToForm(row))} aria-label={`Modifier ${row.companyName}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="sm" className="text-red-600" onClick={() => void removeSubcontractor(row.id)} aria-label={`Supprimer ${row.companyName}`}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {subcontractors.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Aucun sous-traitant pour le moment.</p>
          ) : null}
        </div>
      </section>

      <section id="factures">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Factures et retenues contractuelles</h2>
            <p className="text-sm text-muted-foreground">
              Brut, retenue et net à payer. Libérez la retenue une fois le chantier ou la garantie terminé.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() =>
              setBillForm(
                emptyBill(
                  subcontractors[0]?.id ?? "",
                  String(subcontractors[0]?.holdbackRate ?? 10)
                )
              )
            }
          >
            <Plus className="h-4 w-4" />
            Nouvelle facture
          </Button>
        </div>

        {billForm ? (
          <Card className="mb-4 border-brand-200">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">{billForm.id ? t("cos.sub.editBill") : t("cos.sub.newBill")}</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => setBillForm(null)} aria-label="Fermer le formulaire">
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              {selectedSub?.compliance.blocksPayment ? (
                <div className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900" role="alert">
                  <p className="font-semibold">Ne payez pas ce sous-traitant tant que la conformité n&apos;est pas rétablie.</p>
                  <ul className="mt-1 list-disc pl-5">
                    {selectedSub.compliance.blockingReasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {selectedSub && !selectedSub.compliance.blocksPayment && selectedSub.compliance.cautionReasons.length > 0 ? (
                <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  {selectedSub.compliance.cautionReasons.map((reason) => (
                    <p key={reason}>{reason}</p>
                  ))}
                </div>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Sous-traitant">
                  <select
                    className={SELECT_CLASS}
                    value={billForm.subcontractorId}
                    onChange={(e) => {
                      const next = subcontractors.find((row) => row.id === e.target.value);
                      setBillForm({
                        ...billForm,
                        subcontractorId: e.target.value,
                        holdbackRate: String(next?.holdbackRate ?? billForm.holdbackRate),
                      });
                    }}
                  >
                    <option value="">Choisir…</option>
                    {subcontractors.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.companyName} — {COMPLIANCE_LABEL[row.compliance.overall]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("cos.field.job")}>
                  <select className={SELECT_CLASS} value={billForm.jobId} onChange={(e) => setBillForm({ ...billForm, jobId: e.target.value })}>
                    <option value="">Choisir…</option>
                    {jobs.map((job) => (
                      <option key={job.id} value={job.id}>
                        {job.number} — {job.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="N° de facture">
                  <Input value={billForm.number} placeholder="Généré si vide" onChange={(e) => setBillForm({ ...billForm, number: e.target.value })} />
                </Field>
                <Field label="Libellé / contrat">
                  <Input value={billForm.description} onChange={(e) => setBillForm({ ...billForm, description: e.target.value })} />
                </Field>
                <Field label="Montant brut ($)">
                  <Input type="number" min={0} step="0.01" value={billForm.grossAmount} onChange={(e) => setBillForm({ ...billForm, grossAmount: e.target.value })} />
                </Field>
                <Field label="Retenue contractuelle (%)">
                  <Input type="number" min={0} max={100} step="0.01" value={billForm.holdbackRate} onChange={(e) => setBillForm({ ...billForm, holdbackRate: e.target.value })} />
                </Field>
              </div>
              <div className="mt-4 grid gap-2 rounded-lg bg-slate-50 px-3 py-3 text-sm dark:bg-slate-900/40 sm:grid-cols-3">
                <p>Brut : {preview ? formatMoney(preview.grossAmount) : "—"}</p>
                <p>Retenue : {preview ? formatMoney(preview.holdbackAmount) : "—"}</p>
                <p className="font-semibold">Net à payer : {preview ? formatMoney(preview.netPayable) : "—"}</p>
              </div>
              {!preview && billForm.grossAmount ? (
                <p className="mt-2 text-sm text-red-700">Montant ou retenue invalide.</p>
              ) : null}
              <div className="mt-4 flex gap-2">
                <Button disabled={busy || !preview || !billForm.subcontractorId || !billForm.jobId} onClick={() => void saveBill()}>
                  Enregistrer en attente
                </Button>
                <Button variant="outline" onClick={() => setBillForm(null)}>Annuler</Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-soft">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground dark:bg-slate-900/50">
              <tr>
                <th className="px-4 py-3">Facture</th>
                <th className="px-4 py-3">Sous-traitant</th>
                <th className="px-4 py-3">Chantier</th>
                <th className="px-4 py-3">Brut</th>
                <th className="px-4 py-3">Retenue</th>
                <th className="px-4 py-3">Net</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {bills.map((bill) => (
                <tr key={bill.id} className="border-t border-border align-top">
                  <td className="px-4 py-3">
                    <p className="font-medium">{bill.number}</p>
                    <p className="text-xs text-muted-foreground">{bill.description || "—"}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p>{bill.subcontractorName}</p>
                    {bill.compliance.blocksPayment ? (
                      <p className="mt-1 text-xs font-medium text-red-700">{t("cos.sub.insufficient")}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">{bill.jobNumber} · {bill.jobName}</td>
                  <td className="px-4 py-3">{formatMoney(bill.grossAmount)}</td>
                  <td className="px-4 py-3">
                    <p>{formatMoney(bill.holdbackAmount)}</p>
                    <p className="text-xs text-muted-foreground">{bill.holdbackRate} %</p>
                    {bill.holdbackReleasedAt ? (
                      <p className="text-xs text-emerald-700">Libérée le {formatStamp(bill.holdbackReleasedAt)}</p>
                    ) : (
                      <p className="text-xs text-muted-foreground">{t("cos.sub.unreleased")}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium">{formatMoney(bill.netPayable)}</td>
                  <td className="px-4 py-3">{BILL_STATUS_LABEL[bill.status]}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      {bill.status === "pending" ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setBillForm({
                              id: bill.id,
                              subcontractorId: bill.subcontractorId,
                              jobId: bill.jobId,
                              number: bill.number,
                              description: bill.description,
                              grossAmount: String(bill.grossAmount),
                              holdbackRate: String(bill.holdbackRate),
                            })
                          }
                        >
                          Modifier
                        </Button>
                      ) : null}
                      {bill.status === "pending" ? (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => askBillAction(bill, "approve")}>
                          Approuver
                        </Button>
                      ) : null}
                      {bill.status === "pending" || bill.status === "approved" ? (
                        <Button size="sm" disabled={busy} onClick={() => askBillAction(bill, "pay")}>
                          Payer
                        </Button>
                      ) : null}
                      {(bill.status === "approved" || bill.status === "paid") && !bill.holdbackReleasedAt ? (
                        <Button size="sm" variant="accent" disabled={busy} onClick={() => askBillAction(bill, "release_holdback")}>
                          {t("cos.sub.releaseHoldback")}
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {bills.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Aucune facture de sous-traitant.</p>
          ) : null}
        </div>
      </section>

      {pendingPayment ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="compliance-warning-title">
          <div className="w-full max-w-lg rounded-xl border border-red-200 bg-white p-5 shadow-xl dark:bg-slate-950">
            <h3 id="compliance-warning-title" className="text-lg font-semibold text-red-800">
              Sous-traitant non conforme
            </h3>
            <p className="mt-2 text-sm text-foreground">
              Des documents sont expirés ou manquants, ou le sous-traitant est suspendu ou inactif. Confirmez seulement si vous acceptez de continuer malgré tout.
            </p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-red-900">
              {pendingPayment.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            <label className="mt-4 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
              />
              <span>Je confirme vouloir continuer malgré cette non-conformité.</span>
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setPendingPayment(null);
                  setAcknowledged(false);
                }}
              >
                Annuler
              </Button>
              <Button
                variant="destructive"
                disabled={!acknowledged || busy}
                onClick={() => void runBillAction(pendingPayment.billId, pendingPayment.action, true)}
              >
                {t("cos.sub.confirmAnyway")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
