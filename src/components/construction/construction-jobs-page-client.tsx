"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/badge";
import {
  ConstructionCrudPanel,
  type FieldDef,
} from "@/components/construction/construction-crud-panel";
import {
  useConstructionWorkspace,
  useJobSites,
} from "@/components/construction/use-construction-workspace";
import { useI18n } from "@/lib/i18n/client";
import type { ConstructionJob } from "@/modules/construction-os/types";
import { TRADE_LABELS } from "@/modules/construction-os/types";
import { clientPortalAdminHref } from "@/lib/construction/client-portal-paths";
import { dailyLogsJobHref } from "@/lib/construction/daily-log-validation";
import { punchListJobHref } from "@/lib/construction/punch-safety-validation";
import { scheduleJobHref } from "@/lib/construction/schedule-conflicts";
import { formatCurrency, formatDate } from "@/lib/utils";

function emptyJob(): ConstructionJob {
  return {
    id: "",
    number: `CH-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 900) + 100)}`,
    name: "",
    clientName: "",
    address: "",
    city: "Montréal",
    province: "QC",
    status: "estimating",
    contractValue: 0,
    budgetCost: 0,
    actualCost: 0,
    progressPct: 0,
    holdbackPct: 10,
    startDate: new Date().toISOString().slice(0, 10),
    superintendent: "",
    trades: [],
  };
}

function JobSitesGpsPanel() {
  const { t } = useI18n();
  const { jobSites, saveJobSite, deleteJobSite } = useJobSites();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    address: "",
    clientName: "",
    lat: "45.5017",
    lng: "-73.5673",
    radiusM: "150",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function openCreate() {
    setEditingId(null);
    setForm({
      name: "",
      address: "",
      clientName: "",
      lat: "45.5017",
      lng: "-73.5673",
      radiusM: "150",
    });
    setOpen(true);
    setError("");
  }

  function openEdit(site: (typeof jobSites)[0]) {
    setEditingId(site.id);
    setForm({
      name: site.name,
      address: site.address ?? "",
      clientName: site.clientName ?? "",
      lat: String(site.lat),
      lng: String(site.lng),
      radiusM: String(site.radiusM),
    });
    setOpen(true);
    setError("");
  }

  async function save() {
    if (!form.name.trim()) {
      setError(t("cos.jobs.nameRequired"));
      return;
    }
    setBusy(true);
    try {
      await saveJobSite({
        id: editingId ?? undefined,
        name: form.name.trim(),
        address: form.address.trim() || undefined,
        clientName: form.clientName.trim() || undefined,
        lat: Number(form.lat) || 45.5017,
        lng: Number(form.lng) || -73.5673,
        radiusM: Number(form.radiusM) || 150,
      });
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-8">
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <MapPin className="h-4 w-4 text-brand-600" />
            {t("cos.jobs.gpsTitle")}
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t("cos.jobs.gpsDesc")}</p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          {t("cos.jobs.gpsAdd")}
        </Button>
      </CardHeader>
      <CardContent>
        {open ? (
          <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50/30 p-4 dark:bg-brand-950/20">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-medium">
                {editingId ? t("common.edit") : t("cos.jobs.gpsNew")}
              </p>
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm sm:col-span-2">
                <span className="text-muted-foreground">{t("cos.field.name")} *</span>
                <Input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className="text-muted-foreground">{t("cos.field.address")}</span>
                <Input
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                />
              </label>
              <label className="text-sm">
                <span className="text-muted-foreground">{t("cos.field.client")}</span>
                <Input
                  value={form.clientName}
                  onChange={(e) => setForm((f) => ({ ...f, clientName: e.target.value }))}
                />
              </label>
              <label className="text-sm">
                <span className="text-muted-foreground">{t("cos.jobs.gpsRadius")}</span>
                <Input
                  value={form.radiusM}
                  onChange={(e) => setForm((f) => ({ ...f, radiusM: e.target.value }))}
                />
              </label>
              <label className="text-sm">
                <span className="text-muted-foreground">Latitude</span>
                <Input
                  value={form.lat}
                  onChange={(e) => setForm((f) => ({ ...f, lat: e.target.value }))}
                />
              </label>
              <label className="text-sm">
                <span className="text-muted-foreground">Longitude</span>
                <Input
                  value={form.lng}
                  onChange={(e) => setForm((f) => ({ ...f, lng: e.target.value }))}
                />
              </label>
            </div>
            {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
            <div className="mt-3 flex gap-2">
              <Button size="sm" disabled={busy} onClick={() => void save()}>
                {t("common.save")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        ) : null}

        <div className="space-y-2">
          {jobSites.map((site) => (
            <div
              key={site.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
            >
              <div>
                <p className="font-medium">{site.name}</p>
                <p className="text-xs text-muted-foreground">
                  {site.address ?? "—"} · {site.radiusM}m · {site.lat.toFixed(4)},{" "}
                  {site.lng.toFixed(4)}
                </p>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => openEdit(site)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-600"
                  onClick={() => void deleteJobSite(site.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function ConstructionJobsPageClient() {
  const { t } = useI18n();
  const { data, loading, error, saveEntity, removeEntity } = useConstructionWorkspace();
  const jobs = data?.jobs ?? [];
  const active = jobs.filter((j) => ["in_progress", "sold"].includes(j.status));
  const totalContract = active.reduce((s, j) => s + j.contractValue, 0);
  const totalActual = active.reduce((s, j) => s + j.actualCost, 0);

  const jobFields = useMemo<FieldDef[]>(
    () => [
      { key: "number", label: t("cos.jobs.number"), required: true },
      { key: "name", label: t("cos.field.name"), required: true, col: "full" },
      { key: "clientName", label: t("cos.field.client"), required: true },
      { key: "superintendent", label: t("cos.jobs.superintendent") },
      { key: "address", label: t("cos.field.address"), col: "full" },
      { key: "city", label: t("cos.field.city") },
      {
        key: "province",
        label: t("cos.field.province"),
        type: "select",
        options: [
          { value: "QC", label: "Québec" },
          { value: "ON", label: "Ontario" },
          { value: "AB", label: "Alberta" },
          { value: "BC", label: "British Columbia" },
        ],
      },
      {
        key: "status",
        label: t("cos.field.status"),
        type: "select",
        options: [
          { value: "estimating", label: t("cos.status.estimating") },
          { value: "sold", label: t("cos.status.sold") },
          { value: "in_progress", label: t("cos.status.in_progress") },
          { value: "on_hold", label: t("cos.status.on_hold") },
          { value: "completed", label: t("cos.status.completed") },
          { value: "warranty", label: t("cos.status.warranty") },
        ],
      },
      { key: "contractValue", label: t("cos.jobs.contractVal"), type: "number" },
      { key: "budgetCost", label: t("cos.jobs.budget"), type: "number" },
      { key: "actualCost", label: t("cos.jobs.actual"), type: "number" },
      { key: "progressPct", label: t("cos.jobs.progress"), type: "number" },
      { key: "holdbackPct", label: t("cos.jobs.holdbackPct"), type: "number" },
      { key: "startDate", label: t("cos.jobs.startDate"), type: "date" },
      { key: "endDate", label: t("cos.jobs.endDate"), type: "date" },
    ],
    [t]
  );

  if (loading) return <p className="p-8 text-muted-foreground">{t("common.loading")}</p>;
  if (error) return <p className="p-8 text-red-700">{error}</p>;

  return (
    <div>
      <PageHeader
        title={t("cos.subnav.jobs")}
        description={t("cos.jobs.desc")}
        actions={
          <>
            <Link href="/construction/daily-logs">
              <Button variant="outline">{t("cos.subnav.dailyLogs")}</Button>
            </Link>
            <Link href="/construction/schedule">
              <Button variant="outline">{t("cos.subnav.schedule")}</Button>
            </Link>
            <Link href="/construction/punch-list">
              <Button variant="outline">{t("cos.subnav.punchList")}</Button>
            </Link>
            <Link href="/construction/client-portal">
              <Button variant="outline">{t("cos.subnav.clientPortal")}</Button>
            </Link>
            <Link href="/construction/estimates">
              <Button variant="outline">{t("cos.subnav.estimates")}</Button>
            </Link>
            <Link href="/timeclock">
              <Button variant="outline">{t("nav.timeclockGps")}</Button>
            </Link>
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("cos.jobs.active")} value={String(active.length)} />
        <StatCard label={t("cos.jobs.contractVal")} value={formatCurrency(totalContract)} />
        <StatCard label={t("cos.jobs.actualCost")} value={formatCurrency(totalActual)} />
      </div>

      <ConstructionCrudPanel<ConstructionJob>
        entity="jobs"
        title={t("cos.subnav.jobs")}
        items={jobs}
        fields={jobFields}
        addLabel={t("cos.jobs.add")}
        emptyItem={emptyJob}
        onSave={async (entity, payload) => {
          await saveEntity(entity, payload);
        }}
        onRemove={async (entity, id) => {
          await removeEntity(entity, id);
        }}
        columns={[
          { key: "name", label: t("cos.field.job"), format: (j) => `${j.number} · ${j.name}` },
          { key: "status", label: t("cos.field.status"), format: (j) => j.status },
          {
            key: "contractValue",
            label: t("cos.jobs.contractVal"),
            format: (j) => (j.contractValue ? formatCurrency(j.contractValue) : "—"),
          },
          {
            key: "budgetCost",
            label: t("cos.jobs.budgetActual"),
            format: (j) => `${formatCurrency(j.budgetCost)} / ${formatCurrency(j.actualCost)}`,
          },
          { key: "progressPct", label: t("cos.jobs.progress"), format: (j) => `${j.progressPct}%` },
          { key: "superintendent", label: t("cos.jobs.superintendent") },
        ]}
      />

      <div className="mt-4 overflow-x-auto rounded-xl border border-border">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-muted-foreground dark:bg-slate-900/50">
            <tr>
              <th className="px-4 py-2 text-left">{t("cos.jobs.quickDetail")}</th>
              <th className="px-4 py-2 text-left">{t("cos.field.client")}</th>
              <th className="px-4 py-2 text-left">{t("cos.jobs.trades")}</th>
              <th className="px-4 py-2 text-left">{t("cos.jobs.dates")}</th>
              <th className="px-4 py-2 text-left">{t("cos.jobs.tracking")}</th>
              <th className="px-4 py-2 text-left">{t("cos.jobs.deficiencies")}</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id} className="border-t border-border">
                <td className="px-4 py-2">
                  <StatusBadge status={job.status} />
                </td>
                <td className="px-4 py-2">{job.clientName}</td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {job.trades?.map((tr) => TRADE_LABELS[tr] ?? tr).join(", ") || "—"}
                </td>
                <td className="px-4 py-2 text-xs">
                  {formatDate(job.startDate)}
                  {job.endDate ? ` → ${formatDate(job.endDate)}` : ""}
                </td>
                <td className="px-4 py-2 text-xs">
                  <Link
                    href={
                      dailyLogsJobHref(job.id).startsWith("/construction/daily-logs")
                        ? dailyLogsJobHref(job.id)
                        : "/construction/daily-logs"
                    }
                    className="text-brand-600 underline"
                  >
                    {t("cos.subnav.dailyLogs")}
                  </Link>
                  {" · "}
                  <Link
                    href={
                      scheduleJobHref(job.id).startsWith("/construction/schedule")
                        ? scheduleJobHref(job.id)
                        : "/construction/schedule"
                    }
                    className="text-brand-600 underline"
                  >
                    {t("cos.subnav.schedule")}
                  </Link>
                  {" · "}
                  <Link href={clientPortalAdminHref(job.id)} className="text-brand-600 underline">
                    {t("cos.subnav.clientPortal")}
                  </Link>
                </td>
                <td className="px-4 py-2 text-xs">
                  <Link href={punchListJobHref(job.id)} className="text-brand-600 underline">
                    {t("cos.subnav.punchList")}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <JobSitesGpsPanel />
    </div>
  );
}
