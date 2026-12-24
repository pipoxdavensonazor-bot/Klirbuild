"use client";

import { useI18n } from "@/lib/i18n/client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Camera, ClipboardList, Printer } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/badge";
import { DailyLogPhotoImage } from "@/components/construction/daily-log-photo";
import { useConstructionWorkspace } from "@/components/construction/use-construction-workspace";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import {
  buildDailyLogReportText,
  DAILY_LOG_STATUSES,
  DAILY_LOG_STATUS_LABELS,
  PHOTO_TAG_LABELS,
  PHOTO_TAGS,
  WEATHER_CONDITIONS,
  WEATHER_LABELS,
  type DailyLogStatus,
  type PhotoTag,
  type WeatherCondition,
} from "@/lib/construction/daily-log-validation";
import type { DailyLogDto, DailyLogPhotoDto } from "@/lib/construction/daily-log-service";

const fieldClass =
  "h-11 w-full rounded-md border border-border bg-background px-3 text-sm";

type FormState = {
  jobId: string;
  logDate: string;
  weather: WeatherCondition;
  temperatureC: string;
  crewCount: string;
  workersText: string;
  workCompleted: string;
  deliveries: string;
  delays: string;
  safetyNotes: string;
  status: DailyLogStatus;
};

function todayIso() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function emptyForm(jobId = ""): FormState {
  return {
    jobId,
    logDate: todayIso(),
    weather: "sunny",
    temperatureC: "",
    crewCount: "",
    workersText: "",
    workCompleted: "",
    deliveries: "",
    delays: "",
    safetyNotes: "",
    status: "draft",
  };
}

function formFromLog(log: DailyLogDto): FormState {
  return {
    jobId: log.jobId,
    logDate: log.logDate,
    weather: log.weather,
    temperatureC: log.temperatureC == null ? "" : String(log.temperatureC),
    crewCount: String(log.crewCount),
    workersText: log.workersPresent.join("\n"),
    workCompleted: log.workCompleted,
    deliveries: log.deliveries,
    delays: log.delays,
    safetyNotes: log.safetyNotes,
    status: log.status,
  };
}

async function apiError(res: Response, json: Record<string, unknown>, fallback: string) {
  if (res.ok) return "";
  return typeof json.error === "string" ? json.error : fallback;
}

export function DailyLogsPageClient() {
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const requestedJobId = searchParams.get("jobId") ?? "";
  const { data, loading: jobsLoading } = useConstructionWorkspace();
  const jobs = data?.jobs ?? [];

  const [filterJob, setFilterJob] = useState(requestedJobId);
  const [filterStatus, setFilterStatus] = useState("");
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");
  const [logs, setLogs] = useState<DailyLogDto[]>([]);
  const [photos, setPhotos] = useState<DailyLogPhotoDto[]>([]);
  const [photoTag, setPhotoTag] = useState<"" | PhotoTag>("");
  const [selectedId, setSelectedId] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => emptyForm(requestedJobId));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [photoJobId, setPhotoJobId] = useState(requestedJobId);
  const [photoLogId, setPhotoLogId] = useState("");
  const [photoCaption, setPhotoCaption] = useState("");
  const [photoTagInput, setPhotoTagInput] = useState<PhotoTag>("progress");
  const [includeGps, setIncludeGps] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const logParams = new URLSearchParams();
      if (filterJob) logParams.set("jobId", filterJob);
      if (filterStatus) logParams.set("status", filterStatus);
      if (filterFrom) logParams.set("from", filterFrom);
      if (filterTo) logParams.set("to", filterTo);
      const photoParams = new URLSearchParams();
      if (filterJob) photoParams.set("jobId", filterJob);

      const [logsRes, photosRes] = await Promise.all([
        fetch(apiUrl(`/api/construction/daily-logs?${logParams}`), { credentials: "include" }),
        fetch(apiUrl(`/api/construction/daily-logs/photos?${photoParams}`), {
          credentials: "include",
        }),
      ]);
      const logsJson = await parseApiResponse(logsRes);
      const photosJson = await parseApiResponse(photosRes);
      const logsError = await apiError(logsRes, logsJson, "Chargement des journaux échoué");
      const photosError = await apiError(photosRes, photosJson, "Chargement des photos échoué");
      if (logsError || photosError) {
        setError(logsError || photosError);
        return;
      }
      setLogs(Array.isArray(logsJson.logs) ? (logsJson.logs as DailyLogDto[]) : []);
      setPhotos(Array.isArray(photosJson.photos) ? (photosJson.photos as DailyLogPhotoDto[]) : []);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setLoading(false);
    }
  }, [filterFrom, filterJob, filterStatus, filterTo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!requestedJobId) return;
    setFilterJob(requestedJobId);
    setPhotoJobId(requestedJobId);
    setForm((current) => (current.jobId ? current : { ...current, jobId: requestedJobId }));
  }, [requestedJobId]);

  const selected = logs.find((log) => log.id === selectedId) ?? null;
  const visiblePhotos = useMemo(
    () => photos.filter((photo) => !photoTag || photo.tag === photoTag),
    [photoTag, photos]
  );

  function selectLog(log: DailyLogDto) {
    setSelectedId(log.id);
    setEditingId(log.id);
    setForm(formFromLog(log));
    setPhotoJobId(log.jobId);
    setPhotoLogId(log.id);
  }

  function startNew() {
    setEditingId(null);
    setSelectedId("");
    setForm(emptyForm(filterJob || photoJobId));
    setPhotoLogId("");
    setError("");
  }

  async function saveLog(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        id: editingId ?? undefined,
        jobId: form.jobId,
        logDate: form.logDate,
        weather: form.weather,
        temperatureC: form.temperatureC === "" ? null : Number(form.temperatureC),
        crewCount: form.crewCount === "" ? undefined : Number(form.crewCount),
        workersPresent: form.workersText
          .split(/[\n,]/)
          .map((name) => name.trim())
          .filter(Boolean),
        workCompleted: form.workCompleted,
        deliveries: form.deliveries,
        delays: form.delays,
        safetyNotes: form.safetyNotes,
        status: form.status,
      };
      const res = await fetch(apiUrl("/api/construction/daily-logs"), {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Enregistrement échoué");
      if (failed) {
        setError(failed);
        return;
      }
      const saved = json.log as DailyLogDto | undefined;
      setMessage(editingId ? "Journal mis à jour." : "Journal enregistré.");
      if (saved?.id) {
        setSelectedId(saved.id);
        setEditingId(saved.id);
        setPhotoLogId(saved.id);
        setPhotoJobId(saved.jobId);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function removeLog(id: string) {
    if (!window.confirm(t("cos.daily.confirmDelete"))) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl(`/api/construction/daily-logs?id=${encodeURIComponent(id)}`), {
        method: "DELETE",
        credentials: "include",
      });
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Suppression échouée");
      if (failed) {
        setError(failed);
        return;
      }
      if (selectedId === id) startNew();
      setMessage("Journal supprimé.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function uploadPhoto(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const input = formEl.elements.namedItem("photo");
    const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
    if (!file) {
      setError("Choisissez une photo.");
      return;
    }
    if (!photoJobId) {
      setError("Choisissez un chantier pour la photo.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("jobId", photoJobId);
      body.set("tag", photoTagInput);
      body.set("caption", photoCaption);
      if (photoLogId) body.set("dailyLogId", photoLogId);
      if (file.lastModified > 0) {
        body.set("capturedAt", new Date(file.lastModified).toISOString());
      }
      if (includeGps && navigator.geolocation) {
        const position = await new Promise<GeolocationPosition | null>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve(pos),
            () => resolve(null),
            { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 }
          );
        });
        if (position) {
          body.set("latitude", String(position.coords.latitude));
          body.set("longitude", String(position.coords.longitude));
        }
      }
      const res = await fetch(apiUrl("/api/construction/daily-logs/photos"), {
        method: "POST",
        credentials: "include",
        body,
      });
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Envoi de la photo échoué");
      if (failed) {
        setError(failed);
        return;
      }
      setPhotoCaption("");
      formEl.reset();
      setMessage("Photo ajoutée.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto(id: string) {
    if (!window.confirm(t("cos.daily.confirmDeletePhoto"))) return;
    setBusy(true);
    try {
      const res = await fetch(
        apiUrl(`/api/construction/daily-logs/photos?id=${encodeURIComponent(id)}`),
        { method: "DELETE", credentials: "include" }
      );
      const json = await parseApiResponse(res);
      const failed = await apiError(res, json, "Suppression échouée");
      if (failed) {
        setError(failed);
        return;
      }
      setMessage("Photo supprimée.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    } finally {
      setBusy(false);
    }
  }

  function exportReport() {
    if (!selected) return;
    const text = buildDailyLogReportText({
      jobNumber: selected.jobNumber,
      jobName: selected.jobName,
      logDate: selected.logDate,
      authorName: selected.authorName,
      weather: selected.weather,
      temperatureC: selected.temperatureC,
      crewCount: selected.crewCount,
      workersPresent: selected.workersPresent,
      workCompleted: selected.workCompleted,
      deliveries: selected.deliveries,
      delays: selected.delays,
      safetyNotes: selected.safetyNotes,
      status: selected.status,
      photos: selected.photos.map((photo) => ({
        tag: photo.tag,
        caption: photo.caption,
        capturedAt: photo.capturedAt,
      })),
    });
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `journal-${selected.logDate.replace(/[^0-9-]/g, "")}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const reportPhotos = selected?.photos ?? [];

  return (
    <div>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #daily-log-report, #daily-log-report * { visibility: visible; }
          #daily-log-report { position: absolute; left: 0; top: 0; width: 100%; }
          #daily-log-report .no-print { display: none !important; }
        }
      `}</style>
      <div className="no-print">
        <PageHeader
          title={t("cos.daily.title")}
          description={t("cos.daily.desc")}
          actions={
            <>
              <Link href="/construction/jobs">
                <Button variant="outline" type="button">
                  Chantiers
                </Button>
              </Link>
              <Button type="button" variant="outline" onClick={startNew}>
                Nouveau journal
              </Button>
            </>
          }
        />

        <Card className="mb-6">
          <CardHeader>
            <CardTitle>{t("cos.daily.filters")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">Chantier</span>
              <select
                className={fieldClass}
                value={filterJob}
                onChange={(event) => setFilterJob(event.target.value)}
              >
                <option value="">Tous les chantiers</option>
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.number} · {job.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">Statut</span>
              <select
                className={fieldClass}
                value={filterStatus}
                onChange={(event) => setFilterStatus(event.target.value)}
              >
                <option value="">Tous</option>
                {DAILY_LOG_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {DAILY_LOG_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">Du</span>
              <Input type="date" value={filterFrom} onChange={(event) => setFilterFrom(event.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">Au</span>
              <Input type="date" value={filterTo} onChange={(event) => setFilterTo(event.target.value)} />
            </label>
          </CardContent>
        </Card>

        {error ? <p className="mb-4 text-sm text-red-700">{error}</p> : null}
        {message ? <p className="mb-4 text-sm text-emerald-700">{message}</p> : null}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="h-4 w-4" />
                {editingId ? "Modifier le journal" : "Saisie terrain"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(event) => void saveLog(event)} className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm sm:col-span-2">
                  <span className="mb-1 block text-muted-foreground">Chantier</span>
                  <select
                    className={fieldClass}
                    required
                    value={form.jobId}
                    onChange={(event) => setForm((current) => ({ ...current, jobId: event.target.value }))}
                  >
                    <option value="">Choisir un chantier</option>
                    {jobs.map((job) => (
                      <option key={job.id} value={job.id}>
                        {job.number} · {job.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Date</span>
                  <Input
                    type="date"
                    required
                    value={form.logDate}
                    onChange={(event) => setForm((current) => ({ ...current, logDate: event.target.value }))}
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">{t("cos.daily.weather")}</span>
                  <select
                    className={fieldClass}
                    value={form.weather}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        weather: event.target.value as WeatherCondition,
                      }))
                    }
                  >
                    {WEATHER_CONDITIONS.map((weather) => (
                      <option key={weather} value={weather}>
                        {WEATHER_LABELS[weather]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">{t("cos.daily.temp")}</span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min={-80}
                    max={60}
                    value={form.temperatureC}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, temperatureC: event.target.value }))
                    }
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Effectif</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={500}
                    step={1}
                    value={form.crewCount}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, crewCount: event.target.value }))
                    }
                  />
                </label>
                <label className="block text-sm sm:col-span-2">
                  <span className="mb-1 block text-muted-foreground">{t("cos.daily.workers")}</span>
                  <Textarea
                    className="min-h-[88px]"
                    placeholder={t("cos.daily.workersPlaceholder")}
                    value={form.workersText}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, workersText: event.target.value }))
                    }
                  />
                </label>
                <label className="block text-sm sm:col-span-2">
                  <span className="mb-1 block text-muted-foreground">{t("cos.daily.workDone")}</span>
                  <Textarea
                    className="min-h-[96px]"
                    value={form.workCompleted}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, workCompleted: event.target.value }))
                    }
                  />
                </label>
                <label className="block text-sm sm:col-span-2">
                  <span className="mb-1 block text-muted-foreground">{t("cos.daily.deliveries")}</span>
                  <Textarea
                    className="min-h-[72px]"
                    value={form.deliveries}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, deliveries: event.target.value }))
                    }
                  />
                </label>
                <label className="block text-sm sm:col-span-2">
                  <span className="mb-1 block text-muted-foreground">{t("cos.daily.delays")}</span>
                  <Textarea
                    className="min-h-[72px]"
                    value={form.delays}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, delays: event.target.value }))
                    }
                  />
                </label>
                <label className="block text-sm sm:col-span-2">
                  <span className="mb-1 block text-muted-foreground">{t("cos.daily.safetyNotes")}</span>
                  <Textarea
                    className="min-h-[72px]"
                    value={form.safetyNotes}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, safetyNotes: event.target.value }))
                    }
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Statut</span>
                  <select
                    className={fieldClass}
                    value={form.status}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        status: event.target.value as DailyLogStatus,
                      }))
                    }
                  >
                    {DAILY_LOG_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {DAILY_LOG_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex items-end">
                  <Button type="submit" className="w-full sm:w-auto" disabled={busy || jobsLoading}>
                    {busy ? t("settingsCompany.saving") : editingId ? t("cos.daily.update") : t("common.save")}
                  </Button>
                </div>
              </form>
              {!jobsLoading && jobs.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Aucun chantier.{" "}
                  <Link href="/construction/jobs" className="text-brand-600 underline">
                    {t("cos.daily.createJob")}
                  </Link>
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("cos.daily.logs")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> : null}
              {!loading && logs.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun journal pour ces filtres.</p>
              ) : null}
              {logs.map((log) => (
                <article
                  key={log.id}
                  className={`rounded-lg border p-3 ${
                    selectedId === log.id ? "border-brand-400 bg-brand-50/40" : "border-border"
                  }`}
                >
                  <button type="button" className="w-full text-left" onClick={() => selectLog(log)}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">
                        {log.logDate} · {log.jobNumber}
                      </p>
                      <StatusBadge status={log.status} />
                    </div>
                    <p className="mt-1 text-sm">{log.jobName}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {WEATHER_LABELS[log.weather]}
                      {log.temperatureC == null ? "" : ` · ${log.temperatureC} °C`} · {log.crewCount}{" "}
                      personnes · {log.authorName}
                    </p>
                    <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                      {log.workCompleted || t("cos.daily.noSummary")}
                    </p>
                  </button>
                  <div className="mt-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void removeLog(log.id)}
                    >
                      Supprimer
                    </Button>
                  </div>
                </article>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Camera className="h-4 w-4" />
              {t("cos.daily.photosTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(event) => void uploadPhoto(event)} className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block text-muted-foreground">Chantier</span>
                <select
                  className={fieldClass}
                  value={photoJobId}
                  onChange={(event) => {
                    const nextJobId = event.target.value;
                    setPhotoJobId(nextJobId);
                    setPhotoLogId((current) => {
                      if (!current) return "";
                      const linked = logs.find((log) => log.id === current);
                      return linked && linked.jobId === nextJobId ? current : "";
                    });
                  }}
                >
                  <option value="">Choisir un chantier</option>
                  {jobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.number} · {job.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-muted-foreground">{t("cos.daily.tag")}</span>
                <select
                  className={fieldClass}
                  value={photoTagInput}
                  onChange={(event) => setPhotoTagInput(event.target.value as PhotoTag)}
                >
                  {PHOTO_TAGS.map((tag) => (
                    <option key={tag} value={tag}>
                      {PHOTO_TAG_LABELS[tag]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">{t("cos.daily.caption")}</span>
                <Input value={photoCaption} onChange={(event) => setPhotoCaption(event.target.value)} />
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block text-muted-foreground">Fichier (JPEG, PNG, WebP, GIF · 5 Mo)</span>
                <Input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" />
              </label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={includeGps}
                  onChange={(event) => setIncludeGps(event.target.checked)}
                />
                Joindre la position GPS de l&apos;appareil
              </label>
              <div>
                <Button type="submit" disabled={busy} className="w-full sm:w-auto">
                  Ajouter la photo
                </Button>
              </div>
            </form>
            <p className="mt-2 text-xs text-muted-foreground">
              {photoLogId
                ? "La photo sera liée au journal sélectionné."
                : "Sans journal sélectionné, la photo est attachée directement au chantier."}
            </p>

            <div className="mt-4 flex gap-2 overflow-x-auto">
              <Button
                type="button"
                size="sm"
                variant={photoTag === "" ? "default" : "outline"}
                onClick={() => setPhotoTag("")}
              >
                Toutes
              </Button>
              {PHOTO_TAGS.map((tag) => (
                <Button
                  key={tag}
                  type="button"
                  size="sm"
                  variant={photoTag === tag ? "default" : "outline"}
                  onClick={() => setPhotoTag(tag)}
                >
                  {PHOTO_TAG_LABELS[tag]}
                </Button>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {visiblePhotos.map((photo) => (
                <figure key={photo.id} className="overflow-hidden rounded-lg border border-border">
                  <div className="aspect-[4/3] bg-slate-100">
                    <DailyLogPhotoImage
                      id={photo.id}
                      caption={photo.caption}
                      fallback={PHOTO_TAG_LABELS[photo.tag]}
                    />
                  </div>
                  <figcaption className="space-y-1 p-2">
                    <p className="text-xs font-medium">{PHOTO_TAG_LABELS[photo.tag]}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {photo.caption || t("cos.daily.noCaption")}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {photo.capturedAt ? photo.capturedAt.slice(0, 16).replace("T", " ") : photo.createdAt.slice(0, 10)}
                      {photo.latitude != null && photo.longitude != null
                        ? ` · ${photo.latitude.toFixed(4)}, ${photo.longitude.toFixed(4)}`
                        : ""}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void removePhoto(photo.id)}
                    >
                      Retirer
                    </Button>
                  </figcaption>
                </figure>
              ))}
            </div>
            {visiblePhotos.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Aucune photo pour ce filtre.</p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6" id="daily-log-report">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t("cos.daily.reportTitle")}</CardTitle>
          <div className="no-print flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={!selected} onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Imprimer
            </Button>
            <Button type="button" variant="outline" disabled={!selected} onClick={exportReport}>
              Exporter
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {!selected ? (
            <p className="text-sm text-muted-foreground">
              {t("cos.daily.selectPrompt")}
            </p>
          ) : (
            <div className="space-y-4 text-sm">
              <header>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">KlirBuild · Construction</p>
                <h2 className="text-lg font-semibold">
                  {selected.jobNumber} · {selected.jobName}
                </h2>
                <p>
                  {selected.logDate} · {DAILY_LOG_STATUS_LABELS[selected.status]} · Rédigé par{" "}
                  {selected.authorName}
                </p>
              </header>
              <dl className="grid gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">{t("cos.daily.weather")}</dt>
                  <dd>
                    {WEATHER_LABELS[selected.weather]}
                    {selected.temperatureC == null ? "" : ` · ${selected.temperatureC} °C`}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Effectif</dt>
                  <dd>{selected.crewCount}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">{t("cos.daily.workers")}</dt>
                  <dd>{selected.workersPresent.join(", ") || "—"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">{t("cos.daily.workDone")}</dt>
                  <dd className="whitespace-pre-wrap">{selected.workCompleted || "—"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">{t("cos.daily.deliveries")}</dt>
                  <dd className="whitespace-pre-wrap">{selected.deliveries || "—"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">Retards / blocages</dt>
                  <dd className="whitespace-pre-wrap">{selected.delays || "—"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">{t("cos.daily.safetyNotes")}</dt>
                  <dd className="whitespace-pre-wrap">{selected.safetyNotes || "—"}</dd>
                </div>
              </dl>
              {reportPhotos.length > 0 ? (
                <div className="grid grid-cols-2 gap-3">
                  {reportPhotos.map((photo) => (
                    <figure key={photo.id}>
                      <div className="aspect-[4/3] overflow-hidden rounded-md bg-slate-100">
                        <DailyLogPhotoImage
                          id={photo.id}
                          caption={photo.caption}
                          fallback={PHOTO_TAG_LABELS[photo.tag]}
                        />
                      </div>
                      <figcaption className="mt-1 text-xs">
                        {PHOTO_TAG_LABELS[photo.tag]}
                        {photo.caption ? ` — ${photo.caption}` : ""}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground">Aucune photo sur ce journal.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
