"use client";

import { useI18n } from "@/lib/i18n/client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Camera, ClipboardList, Printer, ShieldCheck } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { PunchPhotoImage } from "@/components/construction/punch-photo";
import { useConstructionWorkspace } from "@/components/construction/use-construction-workspace";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import {
  buildPunchReceptionReport,
  buildSafetyReport,
  PUNCH_ADVANCE_LABELS,
  PUNCH_PRIORITIES,
  PUNCH_PRIORITY_LABELS,
  PUNCH_STATUSES,
  PUNCH_STATUS_LABELS,
  SAFETY_SEVERITIES,
  SAFETY_SEVERITY_LABELS,
  SAFETY_STATUSES,
  SAFETY_STATUS_LABELS,
  SAFETY_TYPE_LABELS,
  SAFETY_TYPES,
  type PunchPriority,
  type PunchStatus,
  type SafetyChecklistItem,
  type SafetySeverity,
  type SafetyStatus,
  type SafetyType,
} from "@/lib/construction/punch-safety-validation";
import type { PunchItemDto, SafetyRecordDto } from "@/lib/construction/punch-safety-service";

const fieldClass = "h-11 w-full rounded-md border border-border bg-background px-3 text-sm";

type Tab = "punch" | "safety";

type PunchForm = {
  jobId: string;
  subcontractorId: string;
  title: string;
  description: string;
  location: string;
  priority: PunchPriority;
  dueDate: string;
};

type SafetyForm = {
  jobId: string;
  type: SafetyType;
  recordDate: string;
  title: string;
  summary: string;
  severity: "" | SafetySeverity;
  participantsCount: string;
  checklist: SafetyChecklistItem[];
  correctiveActions: string;
  status: SafetyStatus;
};

type SubOption = { id: string; companyName: string };

function todayIso() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function emptyPunch(jobId = ""): PunchForm {
  return {
    jobId,
    subcontractorId: "",
    title: "",
    description: "",
    location: "",
    priority: "medium",
    dueDate: "",
  };
}

function emptySafety(jobId = ""): SafetyForm {
  return {
    jobId,
    type: "inspection",
    recordDate: todayIso(),
    title: "",
    summary: "",
    severity: "",
    participantsCount: "",
    checklist: [],
    correctiveActions: "",
    status: "open",
  };
}

function punchFromItem(item: PunchItemDto): PunchForm {
  return {
    jobId: item.jobId,
    subcontractorId: item.subcontractorId ?? "",
    title: item.title,
    description: item.description,
    location: item.location,
    priority: item.priority,
    dueDate: item.dueDate ?? "",
  };
}

function safetyFromRecord(record: SafetyRecordDto): SafetyForm {
  return {
    jobId: record.jobId,
    type: record.type,
    recordDate: record.recordDate,
    title: record.title,
    summary: record.summary,
    severity: record.severity ?? "",
    participantsCount: record.participantsCount == null ? "" : String(record.participantsCount),
    checklist: record.checklist.map((item) => ({ ...item })),
    correctiveActions: record.correctiveActions,
    status: record.status,
  };
}

async function apiError(res: Response, json: Record<string, unknown>, fallback: string) {
  if (res.ok) return "";
  return typeof json.error === "string" ? json.error : fallback;
}

export function PunchListPageClient() {
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const requestedJobId = searchParams.get("jobId") ?? "";
  const { data } = useConstructionWorkspace();
  const jobs = data?.jobs ?? [];

  const [tab, setTab] = useState<Tab>("punch");
  const [filterJob, setFilterJob] = useState(requestedJobId);
  const [filterStatus, setFilterStatus] = useState("");
  const [filterPriority, setFilterPriority] = useState("");
  const [filterSub, setFilterSub] = useState("");
  const [filterType, setFilterType] = useState("");
  const [filterSafetyStatus, setFilterSafetyStatus] = useState("");
  const [items, setItems] = useState<PunchItemDto[]>([]);
  const [records, setRecords] = useState<SafetyRecordDto[]>([]);
  const [punchSummary, setPunchSummary] = useState({
    openCount: 0,
    criticalCount: 0,
    readyToVerifyCount: 0,
  });
  const [safetySummary, setSafetySummary] = useState({
    openIncidents: 0,
    inspectionsThisMonth: 0,
  });
  const [subs, setSubs] = useState<SubOption[]>([]);
  const [editingPunchId, setEditingPunchId] = useState<string | null>(null);
  const [editingSafetyId, setEditingSafetyId] = useState<string | null>(null);
  const [punchForm, setPunchForm] = useState<PunchForm>(() => emptyPunch(requestedJobId));
  const [safetyForm, setSafetyForm] = useState<SafetyForm>(() => emptySafety(requestedJobId));
  const [checklistLabel, setChecklistLabel] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoInputKey, setPhotoInputKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const punchParams = new URLSearchParams();
      const safetyParams = new URLSearchParams();
      if (filterJob) {
        punchParams.set("jobId", filterJob);
        safetyParams.set("jobId", filterJob);
      }
      if (filterStatus) punchParams.set("status", filterStatus);
      if (filterPriority) punchParams.set("priority", filterPriority);
      if (filterSub) punchParams.set("subcontractorId", filterSub);
      if (filterType) safetyParams.set("type", filterType);
      if (filterSafetyStatus) safetyParams.set("status", filterSafetyStatus);

      const [punchRes, safetyRes, subRes] = await Promise.all([
        fetch(apiUrl(`/api/construction/punch-list?${punchParams}`), { credentials: "include" }),
        fetch(apiUrl(`/api/construction/safety?${safetyParams}`), { credentials: "include" }),
        fetch(apiUrl("/api/construction/subcontractors"), { credentials: "include" }),
      ]);
      const punchJson = await parseApiResponse(punchRes);
      const safetyJson = await parseApiResponse(safetyRes);
      const punchFailed = await apiError(punchRes, punchJson, "Chargement des déficiences échoué");
      const safetyFailed = await apiError(safetyRes, safetyJson, "Chargement SST échoué");
      if (punchFailed || safetyFailed) {
        setError(punchFailed || safetyFailed);
        return;
      }
      setItems(Array.isArray(punchJson.items) ? (punchJson.items as PunchItemDto[]) : []);
      setRecords(Array.isArray(safetyJson.records) ? (safetyJson.records as SafetyRecordDto[]) : []);
      const punchTotals = punchJson.summary as typeof punchSummary | undefined;
      const safetyTotals = safetyJson.summary as typeof safetySummary | undefined;
      if (punchTotals) setPunchSummary(punchTotals);
      if (safetyTotals) setSafetySummary(safetyTotals);
      if (subRes.ok) {
        const subJson = await parseApiResponse(subRes);
        const list = Array.isArray(subJson.subcontractors) ? subJson.subcontractors : [];
        setSubs(
          list
            .filter(
              (row): row is SubOption =>
                Boolean(row) &&
                typeof row === "object" &&
                typeof (row as SubOption).id === "string" &&
                typeof (row as SubOption).companyName === "string"
            )
            .map((row) => ({ id: row.id, companyName: row.companyName }))
        );
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setLoading(false);
    }
  }, [filterJob, filterPriority, filterSafetyStatus, filterStatus, filterSub, filterType]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!requestedJobId) return;
    setFilterJob(requestedJobId);
    setPunchForm((current) => (current.jobId ? current : { ...current, jobId: requestedJobId }));
    setSafetyForm((current) => (current.jobId ? current : { ...current, jobId: requestedJobId }));
  }, [requestedJobId]);

  const selectedJob = jobs.find((job) => job.id === filterJob);
  const reportJob = selectedJob ? `${selectedJob.number} · ${selectedJob.name}` : "Sélection courante";
  const editingPunch = items.find((item) => item.id === editingPunchId) ?? null;

  const punchReport = useMemo(
    () =>
      buildPunchReceptionReport({
        jobLabel: reportJob,
        generatedOn: todayIso(),
        items: items.map((item) => ({
          title: item.title,
          location: item.location,
          priority: item.priority,
          status: item.status,
          dueDate: item.dueDate,
          subcontractorName: item.subcontractorName,
          description: item.description,
        })),
      }),
    [items, reportJob]
  );

  const safetyReport = useMemo(
    () =>
      buildSafetyReport({
        jobLabel: reportJob,
        generatedOn: todayIso(),
        records: records.map((record) => ({
          type: record.type,
          recordDate: record.recordDate,
          title: record.title,
          summary: record.summary,
          severity: record.severity,
          participantsCount: record.participantsCount,
          checklist: record.checklist,
          correctiveActions: record.correctiveActions,
          status: record.status,
        })),
      }),
    [records, reportJob]
  );

  function startPunch() {
    setEditingPunchId(null);
    setPunchForm(emptyPunch(filterJob));
    setPhotoFile(null);
    setError("");
  }

  function startSafety() {
    setEditingSafetyId(null);
    setSafetyForm(emptySafety(filterJob));
    setChecklistLabel("");
    setError("");
  }

  async function savePunch(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        jobId: punchForm.jobId,
        subcontractorId: punchForm.subcontractorId || null,
        title: punchForm.title,
        description: punchForm.description,
        location: punchForm.location,
        priority: punchForm.priority,
        dueDate: punchForm.dueDate || null,
      };
      const res = await fetch(
        apiUrl(
          editingPunchId
            ? `/api/construction/punch-list/${encodeURIComponent(editingPunchId)}`
            : "/api/construction/punch-list"
        ),
        {
          method: editingPunchId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        }
      );
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Enregistrement échoué");
      if (failed) {
        setError(failed);
        return;
      }
      const saved = json.item as PunchItemDto | undefined;
      setMessage(editingPunchId ? "Déficience mise à jour." : "Déficience ajoutée.");
      if (saved?.id) {
        setEditingPunchId(saved.id);
        setPunchForm(punchFromItem(saved));
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function advancePunch(item: PunchItemDto) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl(`/api/construction/punch-list/${encodeURIComponent(item.id)}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ advance: true }),
      });
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Transition échouée");
      if (failed) {
        setError(failed);
        return;
      }
      setMessage(`${PUNCH_STATUS_LABELS[item.status]} → étape suivante.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function removePunch(id: string) {
    if (!window.confirm("Supprimer cette déficience ?")) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl(`/api/construction/punch-list/${encodeURIComponent(id)}`), {
        method: "DELETE",
        credentials: "include",
      });
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Suppression échouée");
      if (failed) {
        setError(failed);
        return;
      }
      if (editingPunchId === id) startPunch();
      setMessage("Déficience supprimée.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function uploadPhoto(event: FormEvent) {
    event.preventDefault();
    if (!editingPunchId || !photoFile) {
      setError("Choisissez une photo après avoir enregistré la déficience.");
      return;
    }
    if (photoFile.size > 5 * 1024 * 1024) {
      setError("Taille max 5 Mo.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set("file", photoFile);
      const res = await fetch(
        apiUrl(`/api/construction/punch-list/photos/${encodeURIComponent(editingPunchId)}`),
        { method: "POST", body, credentials: "include" }
      );
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Envoi de la photo échoué");
      if (failed) {
        setError(failed);
        return;
      }
      setPhotoFile(null);
      setPhotoInputKey((value) => value + 1);
      setMessage("Photo enregistrée.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function saveSafety(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        jobId: safetyForm.jobId,
        type: safetyForm.type,
        recordDate: safetyForm.recordDate,
        title: safetyForm.title,
        summary: safetyForm.summary,
        severity: safetyForm.severity || null,
        participantsCount: safetyForm.participantsCount === "" ? null : Number(safetyForm.participantsCount),
        checklist: safetyForm.checklist,
        correctiveActions: safetyForm.correctiveActions,
        status: safetyForm.status,
      };
      const res = await fetch(
        apiUrl(
          editingSafetyId
            ? `/api/construction/safety/${encodeURIComponent(editingSafetyId)}`
            : "/api/construction/safety"
        ),
        {
          method: editingSafetyId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        }
      );
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Enregistrement SST échoué");
      if (failed) {
        setError(failed);
        return;
      }
      const saved = json.record as SafetyRecordDto | undefined;
      setMessage(editingSafetyId ? "Registre SST mis à jour." : "Registre SST ajouté.");
      if (saved?.id) {
        setEditingSafetyId(saved.id);
        setSafetyForm(safetyFromRecord(saved));
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function removeSafety(id: string) {
    if (!window.confirm("Supprimer ce registre SST ?")) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl(`/api/construction/safety/${encodeURIComponent(id)}`), {
        method: "DELETE",
        credentials: "include",
      });
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Suppression échouée");
      if (failed) {
        setError(failed);
        return;
      }
      if (editingSafetyId === id) startSafety();
      setMessage("Registre SST supprimé.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  function exportReport() {
    const text = tab === "punch" ? punchReport : safetyReport;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = tab === "punch" ? `reception-${todayIso()}.txt` : `sst-${todayIso()}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function addChecklistItem() {
    const label = checklistLabel.trim();
    if (!label) return;
    setSafetyForm((current) => ({
      ...current,
      checklist: [...current.checklist, { label: label.slice(0, 160), done: false }],
    }));
    setChecklistLabel("");
  }

  return (
    <div>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #punch-safety-report, #punch-safety-report * { visibility: visible; }
          #punch-safety-report { position: absolute; left: 0; top: 0; width: 100%; }
          #punch-safety-report .no-print { display: none !important; }
        }
      `}</style>
      <div className="no-print">
        <PageHeader
          title={t("cos.punch.title")}
          description={t("cos.punch.desc")}
          actions={
            <Link href="/construction/jobs">
              <Button variant="outline" type="button">
                Chantiers
              </Button>
            </Link>
          }
        />

        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Déficiences et SST">
          <Button
            type="button"
            variant={tab === "punch" ? "default" : "outline"}
            role="tab"
            aria-selected={tab === "punch"}
            onClick={() => setTab("punch")}
          >
            <ClipboardList className="h-4 w-4" />
            {t("cos.punch.tabPunch")}
          </Button>
          <Button
            type="button"
            variant={tab === "safety" ? "default" : "outline"}
            role="tab"
            aria-selected={tab === "safety"}
            onClick={() => setTab("safety")}
          >
            <ShieldCheck className="h-4 w-4" />
            {t("cos.punch.tabSafety")}
          </Button>
        </div>

        {error ? <p className="mb-4 text-sm text-red-700">{error}</p> : null}
        {message ? <p className="mb-4 text-sm text-emerald-700">{message}</p> : null}

        {tab === "punch" ? (
          <>
            <div className="mb-6 grid gap-4 sm:grid-cols-3">
              <StatCard label={t("cos.punch.open")} value={String(punchSummary.openCount)} />
              <StatCard label={t("cos.punch.critical")} value={String(punchSummary.criticalCount)} />
              <StatCard label={t("cos.punch.readyVerify")} value={String(punchSummary.readyToVerifyCount)} />
            </div>
            <Card className="mb-6">
              <CardHeader>
                <CardTitle>{t("cos.daily.filters")}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Chantier</span>
                  <select className={fieldClass} value={filterJob} onChange={(event) => setFilterJob(event.target.value)}>
                    <option value="">Tous</option>
                    {jobs.map((job) => (
                      <option key={job.id} value={job.id}>
                        {job.number} · {job.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Statut</span>
                  <select className={fieldClass} value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)}>
                    <option value="">Tous</option>
                    {PUNCH_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {PUNCH_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">{t("cos.punch.priority")}</span>
                  <select className={fieldClass} value={filterPriority} onChange={(event) => setFilterPriority(event.target.value)}>
                    <option value="">Toutes</option>
                    {PUNCH_PRIORITIES.map((priority) => (
                      <option key={priority} value={priority}>
                        {PUNCH_PRIORITY_LABELS[priority]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Sous-traitant</span>
                  <select className={fieldClass} value={filterSub} onChange={(event) => setFilterSub(event.target.value)}>
                    <option value="">Tous</option>
                    {subs.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.companyName}
                      </option>
                    ))}
                  </select>
                </label>
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle>{t("cos.punch.items")}</CardTitle>
                  <Button type="button" variant="outline" onClick={startPunch}>
                    Nouvelle
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> : null}
                  {!loading && items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("cos.punch.empty")}</p>
                  ) : null}
                  {items.map((item) => {
                    const advance = PUNCH_ADVANCE_LABELS[item.status];
                    return (
                      <article key={item.id} className="rounded-lg border border-border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="font-medium">{item.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {item.jobNumber} · {item.jobName}
                              {item.location ? ` · ${item.location}` : ""}
                            </p>
                            <p className="mt-1 text-xs">
                              {PUNCH_PRIORITY_LABELS[item.priority]} · {PUNCH_STATUS_LABELS[item.status]}
                              {item.dueDate ? ` · échéance ${item.dueDate}` : ""}
                              {item.subcontractorName ? ` · ${item.subcontractorName}` : ""}
                            </p>
                          </div>
                          {item.hasPhoto ? (
                            <div className="h-16 w-16 overflow-hidden rounded-md border border-border">
                              <PunchPhotoImage id={item.id} caption={item.title} fallback="Photo de déficience" />
                            </div>
                          ) : null}
                        </div>
                        {item.description ? <p className="mt-2 text-sm">{item.description}</p> : null}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingPunchId(item.id);
                              setPunchForm(punchFromItem(item));
                            }}
                          >
                            Modifier
                          </Button>
                          {advance ? (
                            <Button type="button" size="sm" disabled={busy} onClick={() => void advancePunch(item)}>
                              {advance}
                            </Button>
                          ) : null}
                          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void removePunch(item.id)}>
                            Supprimer
                          </Button>
                        </div>
                      </article>
                    );
                  })}
                </CardContent>
              </Card>

              <div className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle>{editingPunchId ? t("cos.punch.edit") : t("cos.punch.new")}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <form className="space-y-3" onSubmit={(event) => void savePunch(event)}>
                      <label className="block text-sm">
                        <span className="mb-1 block text-muted-foreground">Chantier</span>
                        <select
                          className={fieldClass}
                          required
                          value={punchForm.jobId}
                          onChange={(event) => setPunchForm({ ...punchForm, jobId: event.target.value })}
                        >
                          <option value="">Choisir</option>
                          {jobs.map((job) => (
                            <option key={job.id} value={job.id}>
                              {job.number} · {job.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block text-muted-foreground">Titre</span>
                        <Input
                          value={punchForm.title}
                          required
                          maxLength={180}
                          onChange={(event) => setPunchForm({ ...punchForm, title: event.target.value })}
                        />
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block text-muted-foreground">{t("cos.punch.zone")}</span>
                        <Input
                          value={punchForm.location}
                          maxLength={160}
                          onChange={(event) => setPunchForm({ ...punchForm, location: event.target.value })}
                        />
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block text-muted-foreground">{t("cos.punch.priority")}</span>
                        <select
                          className={fieldClass}
                          value={punchForm.priority}
                          onChange={(event) =>
                            setPunchForm({ ...punchForm, priority: event.target.value as PunchPriority })
                          }
                        >
                          {PUNCH_PRIORITIES.map((priority) => (
                            <option key={priority} value={priority}>
                              {PUNCH_PRIORITY_LABELS[priority]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block text-muted-foreground">{t("cos.field.dueDate")}</span>
                        <Input
                          type="date"
                          value={punchForm.dueDate}
                          onChange={(event) => setPunchForm({ ...punchForm, dueDate: event.target.value })}
                        />
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block text-muted-foreground">Sous-traitant</span>
                        <select
                          className={fieldClass}
                          value={punchForm.subcontractorId}
                          onChange={(event) => setPunchForm({ ...punchForm, subcontractorId: event.target.value })}
                        >
                          <option value="">Aucun</option>
                          {subs.map((sub) => (
                            <option key={sub.id} value={sub.id}>
                              {sub.companyName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block text-muted-foreground">Description</span>
                        <Textarea
                          value={punchForm.description}
                          rows={4}
                          onChange={(event) => setPunchForm({ ...punchForm, description: event.target.value })}
                        />
                      </label>
                      <Button type="submit" disabled={busy}>
                        Enregistrer
                      </Button>
                    </form>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>Photo</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {editingPunch?.hasPhoto ? (
                      <div className="mb-3 h-40 overflow-hidden rounded-md border border-border">
                        <PunchPhotoImage
                          id={editingPunch.id}
                          caption={editingPunch.photoFileName || editingPunch.title}
                          fallback="Photo de déficience"
                        />
                      </div>
                    ) : (
                      <p className="mb-3 text-sm text-muted-foreground">
                        JPEG, PNG, WebP ou GIF, 5 Mo maximum. La photo reste privée au chantier.
                      </p>
                    )}
                    <form className="space-y-3" onSubmit={(event) => void uploadPhoto(event)}>
                      <label className="flex items-center gap-2 text-sm">
                        <Camera className="h-4 w-4" />
                        <input
                          key={photoInputKey}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)}
                        />
                      </label>
                      <Button type="submit" variant="outline" disabled={busy || !editingPunchId || !photoFile}>
                        Envoyer la photo
                      </Button>
                    </form>
                  </CardContent>
                </Card>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="mb-6 grid gap-4 sm:grid-cols-2">
              <StatCard label={t("cos.punch.openIncidents")} value={String(safetySummary.openIncidents)} />
              <StatCard label={t("cos.punch.inspectionsMonth")} value={String(safetySummary.inspectionsThisMonth)} />
            </div>
            <Card className="mb-6">
              <CardHeader>
                <CardTitle>{t("cos.punch.safetyFilters")}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-3">
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Chantier</span>
                  <select className={fieldClass} value={filterJob} onChange={(event) => setFilterJob(event.target.value)}>
                    <option value="">Tous</option>
                    {jobs.map((job) => (
                      <option key={job.id} value={job.id}>
                        {job.number} · {job.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Type</span>
                  <select className={fieldClass} value={filterType} onChange={(event) => setFilterType(event.target.value)}>
                    <option value="">Tous</option>
                    {SAFETY_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {SAFETY_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Statut</span>
                  <select
                    className={fieldClass}
                    value={filterSafetyStatus}
                    onChange={(event) => setFilterSafetyStatus(event.target.value)}
                  >
                    <option value="">Tous</option>
                    {SAFETY_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {SAFETY_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </label>
              </CardContent>
            </Card>
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle>{t("cos.punch.records")}</CardTitle>
                  <Button type="button" variant="outline" onClick={startSafety}>
                    Nouveau
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> : null}
                  {!loading && records.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucun registre pour ces filtres.</p>
                  ) : null}
                  {records.map((record) => (
                    <article key={record.id} className="rounded-lg border border-border p-3">
                      <p className="text-xs text-muted-foreground">
                        {record.recordDate} · {SAFETY_TYPE_LABELS[record.type]} · {SAFETY_STATUS_LABELS[record.status]}
                        {record.severity ? ` · ${SAFETY_SEVERITY_LABELS[record.severity]}` : ""}
                      </p>
                      <p className="font-medium">{record.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {record.jobNumber} · {record.jobName}
                      </p>
                      {record.summary ? <p className="mt-2 text-sm">{record.summary}</p> : null}
                      <div className="mt-3 flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingSafetyId(record.id);
                            setSafetyForm(safetyFromRecord(record));
                          }}
                        >
                          Modifier
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void removeSafety(record.id)}>
                          Supprimer
                        </Button>
                      </div>
                    </article>
                  ))}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>{editingSafetyId ? t("cos.punch.editSafety") : t("cos.punch.newSafety")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form className="space-y-3" onSubmit={(event) => void saveSafety(event)}>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">Chantier</span>
                      <select
                        className={fieldClass}
                        required
                        value={safetyForm.jobId}
                        onChange={(event) => setSafetyForm({ ...safetyForm, jobId: event.target.value })}
                      >
                        <option value="">Choisir</option>
                        {jobs.map((job) => (
                          <option key={job.id} value={job.id}>
                            {job.number} · {job.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">Type</span>
                      <select
                        className={fieldClass}
                        value={safetyForm.type}
                        onChange={(event) => setSafetyForm({ ...safetyForm, type: event.target.value as SafetyType })}
                      >
                        {SAFETY_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {SAFETY_TYPE_LABELS[type]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">Date</span>
                      <Input
                        type="date"
                        required
                        value={safetyForm.recordDate}
                        onChange={(event) => setSafetyForm({ ...safetyForm, recordDate: event.target.value })}
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">Titre</span>
                      <Input
                        required
                        maxLength={180}
                        value={safetyForm.title}
                        onChange={(event) => setSafetyForm({ ...safetyForm, title: event.target.value })}
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">{t("cos.punch.summary")}</span>
                      <Textarea
                        rows={3}
                        value={safetyForm.summary}
                        onChange={(event) => setSafetyForm({ ...safetyForm, summary: event.target.value })}
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">{t("cos.punch.severity")}</span>
                      <select
                        className={fieldClass}
                        value={safetyForm.severity}
                        onChange={(event) =>
                          setSafetyForm({
                            ...safetyForm,
                            severity: event.target.value as "" | SafetySeverity,
                          })
                        }
                      >
                        <option value="">—</option>
                        {SAFETY_SEVERITIES.map((severity) => (
                          <option key={severity} value={severity}>
                            {SAFETY_SEVERITY_LABELS[severity]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">Participants</span>
                      <Input
                        inputMode="numeric"
                        value={safetyForm.participantsCount}
                        onChange={(event) => setSafetyForm({ ...safetyForm, participantsCount: event.target.value })}
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">Statut</span>
                      <select
                        className={fieldClass}
                        value={safetyForm.status}
                        onChange={(event) =>
                          setSafetyForm({ ...safetyForm, status: event.target.value as SafetyStatus })
                        }
                      >
                        {SAFETY_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {SAFETY_STATUS_LABELS[status]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="text-sm">
                      <span className="mb-1 block text-muted-foreground">{t("cos.punch.checklist")}</span>
                      <ul className="mb-2 space-y-1">
                        {safetyForm.checklist.map((item, index) => (
                          <li key={`${item.label}-${index}`} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={item.done}
                              onChange={(event) => {
                                const done = event.target.checked;
                                setSafetyForm((current) => ({
                                  ...current,
                                  checklist: current.checklist.map((entry, entryIndex) =>
                                    entryIndex === index ? { ...entry, done } : entry
                                  ),
                                }));
                              }}
                            />
                            <span>{item.label}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="flex gap-2">
                        <Input
                          value={checklistLabel}
                          maxLength={160}
                          placeholder="Casque, harnais, garde-corps…"
                          onChange={(event) => setChecklistLabel(event.target.value)}
                        />
                        <Button type="button" variant="outline" onClick={addChecklistItem}>
                          Ajouter
                        </Button>
                      </div>
                    </div>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">Mesures correctives</span>
                      <Textarea
                        rows={3}
                        value={safetyForm.correctiveActions}
                        onChange={(event) => setSafetyForm({ ...safetyForm, correctiveActions: event.target.value })}
                      />
                    </label>
                    <Button type="submit" disabled={busy}>
                      Enregistrer
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>

      <Card className="mt-6" id="punch-safety-report">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>
            {tab === "punch" ? t("cos.punch.reportPunch") : t("cos.punch.reportSafety")}
          </CardTitle>
          <div className="no-print flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Imprimer
            </Button>
            <Button type="button" variant="outline" onClick={exportReport}>
              Exporter
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            {reportJob} · {todayIso()}
          </p>
          {tab === "punch" ? (
            items.length === 0 ? (
              <p>Aucune déficience pour cette sélection.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Déficience</th>
                      <th className="py-2 pr-3">Zone</th>
                      <th className="py-2 pr-3">Priorité</th>
                      <th className="py-2 pr-3">Statut</th>
                      <th className="py-2 pr-3">Échéance</th>
                      <th className="py-2">Sous-traitant</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id} className="border-t border-border align-top">
                        <td className="py-2 pr-3">
                          <p className="font-medium">{item.title}</p>
                          {item.description ? <p className="text-muted-foreground">{item.description}</p> : null}
                          {item.hasPhoto ? (
                            <div className="mt-2 h-24 w-32 overflow-hidden rounded-md border border-border">
                              <PunchPhotoImage id={item.id} caption={item.title} fallback="Photo de déficience" />
                            </div>
                          ) : null}
                        </td>
                        <td className="py-2 pr-3">{item.location || "—"}</td>
                        <td className="py-2 pr-3">{PUNCH_PRIORITY_LABELS[item.priority]}</td>
                        <td className="py-2 pr-3">{PUNCH_STATUS_LABELS[item.status]}</td>
                        <td className="py-2 pr-3">{item.dueDate || "—"}</td>
                        <td className="py-2">{item.subcontractorName || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : records.length === 0 ? (
            <p>Aucun registre pour cette sélection.</p>
          ) : (
            records.map((record) => (
              <article key={record.id} className="border-t border-border pt-3">
                <p className="text-xs uppercase text-muted-foreground">
                  {record.recordDate} · {SAFETY_TYPE_LABELS[record.type]} · {SAFETY_STATUS_LABELS[record.status]}
                  {record.severity ? ` · ${SAFETY_SEVERITY_LABELS[record.severity]}` : ""}
                  {record.participantsCount == null ? "" : ` · ${record.participantsCount} participant(s)`}
                </p>
                <h3 className="font-medium">{record.title}</h3>
                <p>{record.summary || "—"}</p>
                {record.checklist.length ? (
                  <ul className="mt-2 list-none space-y-1">
                    {record.checklist.map((item, index) => (
                      <li key={`${record.id}-${index}`}>
                        [{item.done ? "x" : " "}] {item.label}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {record.correctiveActions ? (
                  <p className="mt-2">
                    <span className="font-medium">Mesures correctives. </span>
                    {record.correctiveActions}
                  </p>
                ) : null}
              </article>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
