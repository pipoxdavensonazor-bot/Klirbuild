"use client";

import { useI18n } from "@/lib/i18n/client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, CalendarDays } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import { useConstructionWorkspace } from "@/components/construction/use-construction-workspace";
import { cn } from "@/lib/utils";
import {
  allowedStatusTargets,
  conflictingAssignmentIds,
  formatConflictSummary,
  formatIsoFr,
  formatWeekLabel,
  isIsoDate,
  isScheduleId,
  isScheduleStatus,
  isoToday,
  addIsoDays,
  startOfIsoWeek,
  weekdayShortFr,
  weekDays,
  SCHEDULE_STATUS_LABELS,
  type ScheduleAssignmentDto,
  type ScheduleConflict,
  type ScheduleStatus,
} from "@/lib/construction/schedule-conflicts";

const fieldClass =
  "h-11 w-full rounded-md border border-border bg-background px-3 text-sm";

const STATUS_BADGE: Record<ScheduleStatus, string> = {
  scheduled: "border-brand-200 bg-brand-50 text-brand-700",
  in_progress: "border-sky-200 bg-sky-50 text-sky-700",
  completed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  cancelled: "border-slate-200 bg-slate-50 text-slate-600",
};

const STATUS_BAR: Record<ScheduleStatus, string> = {
  scheduled: "bg-brand-500 text-white",
  in_progress: "bg-sky-600 text-white",
  completed: "bg-emerald-600 text-white",
  cancelled: "bg-slate-300 text-slate-700",
};

const ACTION_LABEL: Record<ScheduleStatus, Partial<Record<ScheduleStatus, string>>> = {
  scheduled: { in_progress: "Démarrer", completed: "Terminer", cancelled: "Marquer annulé" },
  in_progress: { scheduled: "Replanifier", completed: "Terminer", cancelled: "Marquer annulé" },
  completed: { scheduled: "Rouvrir", in_progress: "Reprendre" },
  cancelled: { scheduled: "Réactiver" },
};

type FormState = {
  title: string;
  roleOrTrade: string;
  jobId: string;
  employeeId: string;
  subcontractorId: string;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  status: ScheduleStatus;
  notes: string;
};

type EditorState = {
  id: string | null;
  originStatus: ScheduleStatus;
  form: FormState;
  conflicts: ScheduleConflict[];
};

type Directory = {
  employees: { id: string; name: string; jobTitle: string | null }[];
  subcontractors: { id: string; name: string; trade: string }[];
};

type ScheduleRow = {
  key: string;
  label: string;
  hint: string;
  assignments: ScheduleAssignmentDto[];
};

function emptyForm(jobId: string, day: string): FormState {
  return {
    title: "",
    roleOrTrade: "",
    jobId,
    employeeId: "",
    subcontractorId: "",
    startDate: day,
    endDate: day,
    allDay: true,
    startTime: "08:00",
    endTime: "16:30",
    status: "scheduled",
    notes: "",
  };
}

function formFromAssignment(assignment: ScheduleAssignmentDto): FormState {
  return {
    title: assignment.title,
    roleOrTrade: assignment.roleOrTrade ?? "",
    jobId: assignment.jobId,
    employeeId: assignment.employeeId ?? "",
    subcontractorId: assignment.subcontractorId ?? "",
    startDate: assignment.startDate,
    endDate: assignment.endDate,
    allDay: assignment.allDay,
    startTime: assignment.startTime ?? "08:00",
    endTime: assignment.endTime ?? "16:30",
    status: assignment.status,
    notes: assignment.notes,
  };
}

function isConflict(value: unknown): value is ScheduleConflict {
  if (!value || typeof value !== "object") return false;
  const row = value as ScheduleConflict;
  return (
    (row.resourceType === "employee" || row.resourceType === "subcontractor") &&
    typeof row.resourceId === "string" &&
    typeof row.resourceName === "string" &&
    typeof row.leftId === "string" &&
    typeof row.rightId === "string" &&
    typeof row.leftJobLabel === "string" &&
    typeof row.rightJobLabel === "string" &&
    typeof row.leftTitle === "string" &&
    typeof row.rightTitle === "string" &&
    isIsoDate(row.overlapStart) &&
    isIsoDate(row.overlapEnd)
  );
}

function readConflicts(json: Record<string, unknown>) {
  if (!Array.isArray(json.conflicts)) return [];
  return json.conflicts.filter(isConflict);
}

function isAssignment(value: unknown): value is ScheduleAssignmentDto {
  if (!value || typeof value !== "object") return false;
  const row = value as ScheduleAssignmentDto;
  return (
    isScheduleId(row.id) &&
    isScheduleId(row.jobId) &&
    typeof row.title === "string" &&
    isIsoDate(row.startDate) &&
    isIsoDate(row.endDate) &&
    isScheduleStatus(row.status) &&
    typeof row.jobNumber === "string" &&
    typeof row.jobName === "string" &&
    typeof row.jobLabel === "string"
  );
}

function readDirectory(json: Record<string, unknown>): Directory {
  const directory = json.directory;
  if (!directory || typeof directory !== "object") {
    return { employees: [], subcontractors: [] };
  }
  const record = directory as {
    employees?: unknown;
    subcontractors?: unknown;
  };
  const employees = Array.isArray(record.employees)
    ? record.employees.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as { id?: unknown; name?: unknown; jobTitle?: unknown };
        if (typeof row.id !== "string" || !isScheduleId(row.id) || typeof row.name !== "string") return [];
        return [{ id: row.id, name: row.name, jobTitle: typeof row.jobTitle === "string" ? row.jobTitle : null }];
      })
    : [];
  const subcontractors = Array.isArray(record.subcontractors)
    ? record.subcontractors.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as { id?: unknown; name?: unknown; trade?: unknown };
        if (typeof row.id !== "string" || !isScheduleId(row.id) || typeof row.name !== "string") return [];
        return [{ id: row.id, name: row.name, trade: typeof row.trade === "string" ? row.trade : "" }];
      })
    : [];
  return { employees, subcontractors };
}

function resourceLabel(assignment: ScheduleAssignmentDto) {
  const parts = [assignment.employeeName, assignment.subcontractorName, assignment.roleOrTrade].filter(
    (part): part is string => Boolean(part)
  );
  return parts.join(" · ") || "Ressource";
}

function timeLabel(assignment: ScheduleAssignmentDto) {
  if (assignment.allDay || !assignment.startTime || !assignment.endTime) return "Journée";
  return `${assignment.startTime}–${assignment.endTime}`;
}

function layoutBars(assignments: ScheduleAssignmentDto[], days: string[]) {
  const weekStart = days[0] ?? "";
  const weekEnd = days[6] ?? "";
  const visible = assignments
    .filter((assignment) => assignment.endDate >= weekStart && assignment.startDate <= weekEnd)
    .sort((left, right) => left.startDate.localeCompare(right.startDate) || left.title.localeCompare(right.title, "fr"));
  const laneEnds: string[] = [];
  const placed = visible.map((assignment) => {
    const start = assignment.startDate < weekStart ? weekStart : assignment.startDate;
    const end = assignment.endDate > weekEnd ? weekEnd : assignment.endDate;
    let lane = laneEnds.findIndex((laneEnd) => laneEnd < start);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    return {
      assignment,
      lane,
      startIdx: Math.max(0, days.indexOf(start)),
      endIdx: Math.max(0, days.indexOf(end)),
    };
  });
  const lanes = placed.reduce((max, item) => Math.max(max, item.lane), 0) + 1;
  return placed.map((bar) => ({ ...bar, lanes }));
}

function StatusPill({ status }: { status: ScheduleStatus }) {
  return <Badge className={STATUS_BADGE[status]}>{SCHEDULE_STATUS_LABELS[status]}</Badge>;
}

export function SchedulePageClient() {
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const requestedJob = searchParams.get("jobId") ?? "";
  const requestedJobId = isScheduleId(requestedJob) ? requestedJob : "";
  const { data } = useConstructionWorkspace();
  const jobs = useMemo(
    () =>
      (data?.jobs ?? []).flatMap((job) =>
        isScheduleId(job.id) && job.number && job.name
          ? [{ id: job.id, number: job.number, name: job.name }]
          : []
      ),
    [data?.jobs]
  );

  const [weekStart, setWeekStart] = useState(() => startOfIsoWeek(isoToday()));
  const [groupBy, setGroupBy] = useState<"job" | "resource">("job");
  const [filterJob, setFilterJob] = useState(requestedJobId);
  const [filterEmployee, setFilterEmployee] = useState("");
  const [filterSub, setFilterSub] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [assignments, setAssignments] = useState<ScheduleAssignmentDto[]>([]);
  const [conflicts, setConflicts] = useState<ScheduleConflict[]>([]);
  const [directory, setDirectory] = useState<Directory>({ employees: [], subcontractors: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [pendingStatus, setPendingStatus] = useState<{
    id: string;
    status: ScheduleStatus;
    conflicts: ScheduleConflict[];
  } | null>(null);

  const days = weekDays(weekStart);
  const rangeFrom = days[0] ?? "";
  const rangeTo = days[6] ?? "";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (isIsoDate(rangeFrom)) params.set("from", rangeFrom);
      if (isIsoDate(rangeTo)) params.set("to", rangeTo);
      if (isScheduleId(filterJob)) params.set("jobId", filterJob);
      if (isScheduleId(filterEmployee)) params.set("employeeId", filterEmployee);
      if (isScheduleId(filterSub)) params.set("subcontractorId", filterSub);
      if (isScheduleStatus(filterStatus)) params.set("status", filterStatus);
      const response = await fetch(apiUrl(`/api/construction/schedule?${params}`), {
        credentials: "include",
      });
      const json = await parseApiResponse(response);
      if (!response.ok) {
        setError(typeof json.error === "string" ? json.error : "Chargement du planning impossible.");
        return;
      }
      setAssignments(Array.isArray(json.assignments) ? json.assignments.filter(isAssignment) : []);
      setConflicts(readConflicts(json));
      setDirectory(readDirectory(json));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setLoading(false);
    }
  }, [filterEmployee, filterJob, filterStatus, filterSub, rangeFrom, rangeTo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (requestedJobId) setFilterJob(requestedJobId);
  }, [requestedJobId]);

  useEffect(() => {
    if (!editor) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setEditor(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor]);

  const conflictIds = useMemo(() => new Set(conflictingAssignmentIds(conflicts)), [conflicts]);
  const activeCount = assignments.filter((assignment) => assignment.status === "in_progress").length;

  const jobOptions = useMemo(() => {
    const map = new Map(jobs.map((job) => [job.id, `${job.number} · ${job.name}`]));
    for (const assignment of assignments) {
      if (!map.has(assignment.jobId)) map.set(assignment.jobId, assignment.jobLabel);
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [assignments, jobs]);

  const rows = useMemo<ScheduleRow[]>(() => {
    if (groupBy === "resource") {
      const map = new Map<string, ScheduleRow>();
      for (const assignment of assignments) {
        const keys: ScheduleRow[] = [];
        if (assignment.employeeId) {
          keys.push({
            key: `employee:${assignment.employeeId}`,
            label: assignment.employeeName || "Employé",
            hint: "Équipe",
            assignments: [],
          });
        }
        if (assignment.subcontractorId) {
          keys.push({
            key: `sub:${assignment.subcontractorId}`,
            label: assignment.subcontractorName || "Sous-traitant",
            hint: "Sous-traitant",
            assignments: [],
          });
        }
        for (const key of keys) {
          const current = map.get(key.key) ?? key;
          current.assignments.push(assignment);
          map.set(key.key, current);
        }
      }
      return [...map.values()].sort((left, right) => left.label.localeCompare(right.label, "fr"));
    }

    const map = new Map<string, ScheduleRow>();
    if (isScheduleId(filterJob)) {
      const known = jobOptions.find((job) => job.id === filterJob);
      map.set(filterJob, {
        key: filterJob,
        label: known?.label || "Chantier",
        hint: "Chantier filtré",
        assignments: [],
      });
    }
    for (const assignment of assignments) {
      const current = map.get(assignment.jobId) ?? {
        key: assignment.jobId,
        label: assignment.jobLabel,
        hint: "Chantier",
        assignments: [],
      };
      current.assignments.push(assignment);
      map.set(assignment.jobId, current);
    }
    return [...map.values()].sort((left, right) => left.label.localeCompare(right.label, "fr"));
  }, [assignments, filterJob, groupBy, jobOptions]);

  function openCreate() {
    setMessage("");
    setEditor({
      id: null,
      originStatus: "scheduled",
      form: emptyForm(filterJob, rangeFrom),
      conflicts: [],
    });
  }

  function openEdit(assignment: ScheduleAssignmentDto) {
    setMessage("");
    setEditor({
      id: assignment.id,
      originStatus: assignment.status,
      form: formFromAssignment(assignment),
      conflicts: conflicts.filter(
        (conflict) => conflict.leftId === assignment.id || conflict.rightId === assignment.id
      ),
    });
  }

  async function save(confirm: boolean) {
    if (!editor) return;
    setBusy(true);
    setError("");
    try {
      const payload = {
        title: editor.form.title,
        roleOrTrade: editor.form.roleOrTrade,
        jobId: editor.form.jobId,
        employeeId: editor.form.employeeId || null,
        subcontractorId: editor.form.subcontractorId || null,
        startDate: editor.form.startDate,
        endDate: editor.form.endDate,
        allDay: editor.form.allDay,
        startTime: editor.form.allDay ? null : editor.form.startTime,
        endTime: editor.form.allDay ? null : editor.form.endTime,
        status: editor.form.status,
        notes: editor.form.notes,
        confirmConflicts: confirm,
      };
      const path = editor.id
        ? `/api/construction/schedule/${encodeURIComponent(editor.id)}`
        : "/api/construction/schedule";
      const response = await fetch(apiUrl(path), {
        method: editor.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await parseApiResponse(response);
      if (response.status === 409) {
        setEditor({ ...editor, conflicts: readConflicts(json) });
        setError(typeof json.error === "string" ? json.error : "Conflit d'horaire.");
        return;
      }
      if (!response.ok) {
        setError(typeof json.error === "string" ? json.error : "Enregistrement impossible.");
        return;
      }
      setEditor(null);
      setMessage(editor.id ? "Affectation mise à jour." : "Affectation ajoutée.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function removeAssignment() {
    if (!editor?.id || !isScheduleId(editor.id)) return;
    if (!window.confirm("Supprimer cette affectation ?")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        apiUrl(`/api/construction/schedule/${encodeURIComponent(editor.id)}`),
        { method: "DELETE", credentials: "include" }
      );
      const json = await parseApiResponse(response);
      if (!response.ok) {
        setError(typeof json.error === "string" ? json.error : "Suppression impossible.");
        return;
      }
      setEditor(null);
      setMessage("Affectation supprimée.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function applyStatus(id: string, status: ScheduleStatus, confirm = false) {
    if (!isScheduleId(id)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(apiUrl(`/api/construction/schedule/${encodeURIComponent(id)}`), {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, confirmConflicts: confirm }),
      });
      const json = await parseApiResponse(response);
      if (response.status === 409) {
        setPendingStatus({ id, status, conflicts: readConflicts(json) });
        setError(typeof json.error === "string" ? json.error : "Conflit d'horaire.");
        return;
      }
      if (!response.ok) {
        setError(typeof json.error === "string" ? json.error : "Mise à jour impossible.");
        return;
      }
      setPendingStatus(null);
      setMessage("Statut mis à jour.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  function updateForm(patch: Partial<FormState>) {
    setEditor((current) => (current ? { ...current, form: { ...current.form, ...patch } } : current));
  }

  return (
    <div>
      <PageHeader
        title={t("cos.sched.title")}
        description={t("cos.sched.desc")}
        actions={
          <Button onClick={openCreate}>
            <CalendarDays className="h-4 w-4" />
            Nouvelle affectation
          </Button>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("cos.sched.assignments")} value={String(assignments.length)} hint={formatWeekLabel(weekStart)} />
        <StatCard label={t("cos.sched.conflicts")} value={String(conflicts.length)} hint={t("cos.sched.conflictsHint")} />
        <StatCard label={t("cos.status.in_progress")} value={String(activeCount)} />
      </div>

      <Card className="mb-4">
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Chantier</span>
            <select className={fieldClass} value={filterJob} onChange={(event) => setFilterJob(event.target.value)}>
              <option value="">Tous les chantiers</option>
              {jobOptions.map((job) => (
                <option key={job.id} value={job.id}>{job.label}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">{t("cos.sched.employee")}</span>
            <select className={fieldClass} value={filterEmployee} onChange={(event) => setFilterEmployee(event.target.value)}>
              <option value="">{t("cos.sched.allTeam")}</option>
              {directory.employees.map((employee) => (
                <option key={employee.id} value={employee.id}>{employee.name}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Sous-traitant</span>
            <select className={fieldClass} value={filterSub} onChange={(event) => setFilterSub(event.target.value)}>
              <option value="">Tous les sous-traitants</option>
              {directory.subcontractors.map((subcontractor) => (
                <option key={subcontractor.id} value={subcontractor.id}>{subcontractor.name}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Statut</span>
            <select className={fieldClass} value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)}>
              <option value="">Tous les statuts</option>
              {(Object.keys(SCHEDULE_STATUS_LABELS) as ScheduleStatus[]).map((status) => (
                <option key={status} value={status}>{SCHEDULE_STATUS_LABELS[status]}</option>
              ))}
            </select>
          </label>
        </CardContent>
      </Card>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setWeekStart(addIsoDays(weekStart, -7))}>
            {t("cos.sched.prevWeek")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setWeekStart(startOfIsoWeek(isoToday()))}>
            Aujourd&apos;hui
          </Button>
          <Button variant="outline" size="sm" onClick={() => setWeekStart(addIsoDays(weekStart, 7))}>
            {t("cos.sched.nextWeek")}
          </Button>
          <p className="text-sm font-medium">{formatWeekLabel(weekStart)}</p>
        </div>
        <div className="inline-flex rounded-lg border border-border p-1">
          <button
            type="button"
            className={cn("rounded-md px-3 py-1.5 text-sm", groupBy === "job" ? "bg-brand-500 text-white" : "text-muted-foreground")}
            onClick={() => setGroupBy("job")}
          >
            Chantiers
          </button>
          <button
            type="button"
            className={cn("rounded-md px-3 py-1.5 text-sm", groupBy === "resource" ? "bg-brand-500 text-white" : "text-muted-foreground")}
            onClick={() => setGroupBy("resource")}
          >
            Ressources
          </button>
        </div>
      </div>

      {error ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {message ? <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p> : null}

      {conflicts.length > 0 ? (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" />
            {conflicts.length === 1 ? "1 conflit d'horaire" : `${conflicts.length} conflits d'horaire`}
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {conflicts.slice(0, 6).map((conflict) => (
              <li key={`${conflict.resourceType}-${conflict.leftId}-${conflict.rightId}-${conflict.overlapStart}`}>
                {formatConflictSummary(conflict)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {pendingStatus ? (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-medium">Ce changement de statut chevauche une autre affectation active.</p>
          <ul className="mt-2 space-y-1">
            {pendingStatus.conflicts.slice(0, 4).map((conflict) => (
              <li key={`${conflict.leftId}-${conflict.rightId}`}>{formatConflictSummary(conflict)}</li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void applyStatus(pendingStatus.id, pendingStatus.status, true)}>
              Confirmer le statut
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPendingStatus(null)}>
              Fermer
            </Button>
          </div>
        </div>
      ) : null}

      <Card className="mb-4 hidden overflow-hidden lg:block">
        <CardContent className="p-0">
          {loading ? <p className="p-6 text-sm text-muted-foreground">Chargement…</p> : null}
          {!loading && rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">Aucune affectation sur cette semaine.</p>
          ) : null}
          {!loading && rows.length > 0 ? (
            <div className="overflow-x-auto">
              <div className="min-w-[760px]">
                <div className="grid grid-cols-[minmax(160px,220px)_1fr] border-b border-border bg-slate-50 text-xs uppercase text-muted-foreground dark:bg-slate-900/50">
                  <div className="px-3 py-2">{groupBy === "job" ? "Chantier" : "Ressource"}</div>
                  <div className="grid grid-cols-7">
                    {days.map((day) => (
                      <div key={day} className="px-2 py-2">
                        <p>{weekdayShortFr(day)}</p>
                        <p className="font-medium normal-case text-foreground">{formatIsoFr(day)}</p>
                      </div>
                    ))}
                  </div>
                </div>
                {rows.map((row) => {
                  const bars = layoutBars(row.assignments, days);
                  const lanes = bars[0]?.lanes ?? 1;
                  return (
                    <div key={row.key} className="grid grid-cols-[minmax(160px,220px)_1fr] border-t border-border">
                      <div className="px-3 py-3">
                        <p className="truncate text-sm font-medium">{row.label}</p>
                        <p className="truncate text-xs text-muted-foreground">{row.hint}</p>
                      </div>
                      <div className="relative" style={{ height: Math.max(52, lanes * 34 + 12) }}>
                        <div className="absolute inset-0 grid grid-cols-7">
                          {days.map((day, index) => (
                            <div
                              key={day}
                              className={cn("border-l border-border", index >= 5 && "bg-slate-50 dark:bg-slate-900/40")}
                            />
                          ))}
                        </div>
                        {bars.map((bar) => {
                          const conflict = conflictIds.has(bar.assignment.id);
                          return (
                            <button
                              key={bar.assignment.id}
                              type="button"
                              title={bar.assignment.title}
                              onClick={() => openEdit(bar.assignment)}
                              className={cn(
                                "absolute truncate rounded-md px-2 text-left text-xs font-medium",
                                STATUS_BAR[bar.assignment.status],
                                conflict && "ring-2 ring-red-500"
                              )}
                              style={{
                                top: 6 + bar.lane * 34,
                                height: 28,
                                left: `calc(${(bar.startIdx / 7) * 100}% + 4px)`,
                                width: `calc(${((bar.endIdx - bar.startIdx + 1) / 7) * 100}% - 8px)`,
                              }}
                            >
                              {conflict ? "Conflit · " : ""}
                              {bar.assignment.title}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="space-y-4">
        {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> : null}
        {!loading && days.map((day) => {
          const items = assignments.filter((assignment) => assignment.startDate <= day && assignment.endDate >= day);
          return (
            <section key={day} className="rounded-xl border border-border bg-card p-4">
              <h2 className="text-sm font-semibold">
                {weekdayShortFr(day)} {formatIsoFr(day)}
              </h2>
              {items.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Aucune affectation</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {items.map((assignment) => (
                    <li key={`${day}-${assignment.id}`} className="rounded-lg border border-border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">
                            {assignment.title}
                            {conflictIds.has(assignment.id) ? (
                              <Badge className="ml-2 border-red-200 bg-red-50 text-red-700">Conflit</Badge>
                            ) : null}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {assignment.jobLabel} · {resourceLabel(assignment)} · {timeLabel(assignment)}
                          </p>
                        </div>
                        <StatusPill status={assignment.status} />
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {allowedStatusTargets(assignment.status)
                          .filter((status) => status !== assignment.status)
                          .map((status) => (
                            <Button
                              key={status}
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void applyStatus(assignment.id, status)}
                            >
                              {ACTION_LABEL[assignment.status][status] ?? SCHEDULE_STATUS_LABELS[status]}
                            </Button>
                          ))}
                        <Button size="sm" variant="ghost" onClick={() => openEdit(assignment)}>
                          Modifier
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      {editor ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="schedule-editor-title"
            className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-card p-4 shadow-xl sm:max-w-lg sm:rounded-2xl sm:p-6"
          >
            <h2 id="schedule-editor-title" className="text-lg font-semibold">
              {editor.id ? "Modifier l'affectation" : "Nouvelle affectation"}
            </h2>
            {editor.conflicts.length > 0 ? (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                <p className="font-medium">{t("cos.sched.overlap")}</p>
                <ul className="mt-1 space-y-1">
                  {editor.conflicts.slice(0, 4).map((conflict) => (
                    <li key={`${conflict.leftId}-${conflict.rightId}-${conflict.resourceType}`}>
                      {formatConflictSummary(conflict)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <form
              className="mt-4 grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void save(false);
              }}
            >
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">Titre</span>
                <Input value={editor.form.title} onChange={(event) => updateForm({ title: event.target.value })} required maxLength={140} />
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">{t("cos.sched.roleOrTrade")}</span>
                <Input value={editor.form.roleOrTrade} onChange={(event) => updateForm({ roleOrTrade: event.target.value })} maxLength={80} />
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">Chantier</span>
                <select className={fieldClass} value={editor.form.jobId} onChange={(event) => updateForm({ jobId: event.target.value })} required>
                  <option value="">Choisir un chantier</option>
                  {jobOptions.map((job) => (
                    <option key={job.id} value={job.id}>{job.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">{t("cos.sched.employee")}</span>
                <select className={fieldClass} value={editor.form.employeeId} onChange={(event) => updateForm({ employeeId: event.target.value })}>
                  <option value="">{t("cos.sched.noEmployee")}</option>
                  {directory.employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}{employee.jobTitle ? ` · ${employee.jobTitle}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">Sous-traitant</span>
                <select className={fieldClass} value={editor.form.subcontractorId} onChange={(event) => updateForm({ subcontractorId: event.target.value })}>
                  <option value="">Aucun sous-traitant</option>
                  {directory.subcontractors.map((subcontractor) => (
                    <option key={subcontractor.id} value={subcontractor.id}>
                      {subcontractor.name}{subcontractor.trade ? ` · ${subcontractor.trade}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm">
                  <span className="mb-1 block text-muted-foreground">{t("cos.sched.start")}</span>
                  <Input type="date" value={editor.form.startDate} onChange={(event) => updateForm({ startDate: event.target.value })} required />
                </label>
                <label className="text-sm">
                  <span className="mb-1 block text-muted-foreground">Fin</span>
                  <Input type="date" value={editor.form.endDate} onChange={(event) => updateForm({ endDate: event.target.value })} required />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editor.form.allDay}
                  onChange={(event) => updateForm({ allDay: event.target.checked })}
                />
                {t("cos.sched.allDay")}
              </label>
              {editor.form.allDay ? null : (
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-sm">
                    <span className="mb-1 block text-muted-foreground">{t("cos.sched.startTime")}</span>
                    <Input type="time" value={editor.form.startTime} onChange={(event) => updateForm({ startTime: event.target.value })} required />
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-muted-foreground">Heure de fin</span>
                    <Input type="time" value={editor.form.endTime} onChange={(event) => updateForm({ endTime: event.target.value })} required />
                  </label>
                </div>
              )}
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">Statut</span>
                <select
                  className={fieldClass}
                  value={editor.form.status}
                  onChange={(event) => {
                    if (isScheduleStatus(event.target.value)) updateForm({ status: event.target.value });
                  }}
                >
                  {(editor.id
                    ? allowedStatusTargets(editor.originStatus)
                    : (["scheduled", "in_progress", "completed", "cancelled"] as ScheduleStatus[])
                  ).map((status) => (
                    <option key={status} value={status}>{SCHEDULE_STATUS_LABELS[status]}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">Notes</span>
                <Textarea value={editor.form.notes} onChange={(event) => updateForm({ notes: event.target.value })} maxLength={2000} />
              </label>
              <div className="mt-2 flex flex-wrap justify-between gap-2">
                {editor.id ? (
                  <Button type="button" variant="destructive" disabled={busy} onClick={() => void removeAssignment()}>
                    Supprimer
                  </Button>
                ) : <span />}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => setEditor(null)}>
                    Fermer
                  </Button>
                  <Button type="submit" disabled={busy}>
                    Enregistrer
                  </Button>
                  {editor.conflicts.length > 0 ? (
                    <Button type="button" variant="accent" disabled={busy} onClick={() => void save(true)}>
                      {t("cos.sched.saveAnyway")}
                    </Button>
                  ) : null}
                </div>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
