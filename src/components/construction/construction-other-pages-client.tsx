"use client";

import { useMemo } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  HardHat,
  ClipboardList,
  CalendarDays,
  Link2,
  Receipt,
  FileSpreadsheet,
  FileDiff,
  Users,
  BadgeCheck,
  ShieldCheck,
  CreditCard,
  Megaphone,
  Bot,
} from "lucide-react";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ConstructionCrudPanel,
  type FieldDef,
} from "@/components/construction/construction-crud-panel";
import { useConstructionWorkspace } from "@/components/construction/use-construction-workspace";
import { downloadCsv } from "@/lib/export/download-csv";
import { useI18n } from "@/lib/i18n/client";
import type {
  ChangeOrder,
  ConstructionEstimate,
  ConstructionLead,
  CcqHourDeclaration,
  CcqWorker,
  MarketingCampaign,
  ProgressInvoice,
} from "@/modules/construction-os/types";
import { COMPETENCY_LABELS, TRADE_LABELS } from "@/modules/construction-os/types";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useSessionStore } from "@/lib/workforce/session";
import { getMarket, isCcqMarket } from "@/lib/markets/regions";
import { complianceForRegion, compliancePacksMetaForRegion } from "@/lib/markets/compliance";

// ——— Hub ———
export function ConstructionHubPageClient() {
  const { t } = useI18n();
  const { data, kpis, loading, error } = useConstructionWorkspace();
  const marketRegion = useSessionStore((s) => s.marketRegion);
  const isQuebec = isCcqMarket(marketRegion);
  const market = getMarket(marketRegion);
  const localPacks = compliancePacksMetaForRegion(marketRegion);
  const localItems = complianceForRegion(marketRegion);
  const localOpen = localItems.filter((i) => i.status !== "ok").length;
  const jobs = data?.jobs ?? [];

  if (loading) return <p className="p-8 text-muted-foreground">{t("common.loading")}</p>;
  if (error) return <p className="p-8 text-red-700">{error}</p>;

  const kpi = kpis ?? {
    activeJobs: 0,
    contractBacklog: 0,
    pipeline: 0,
    marginRisk: 0,
    ccqAlerts: 0,
    holdbackOpen: 0,
    openChangeOrders: 0,
    mktRevenue: 0,
  };

  const pillars = [
    { href: "/construction/jobs", title: t("cos.subnav.jobs"), desc: t("cos.hub.pillar.jobs"), icon: HardHat },
    { href: "/construction/job-costing", title: t("cos.subnav.jobCosting"), desc: t("cos.hub.pillar.costing"), icon: Receipt },
    { href: "/construction/daily-logs", title: t("cos.subnav.dailyLogs"), desc: t("cos.hub.pillar.dailyLogs"), icon: ClipboardList },
    { href: "/construction/schedule", title: t("cos.subnav.schedule"), desc: t("cos.hub.pillar.schedule"), icon: CalendarDays },
    { href: "/construction/punch-list", title: t("cos.subnav.punchList"), desc: t("cos.hub.pillar.punch"), icon: AlertTriangle },
    { href: "/construction/client-portal", title: t("cos.subnav.clientPortal"), desc: t("cos.hub.pillar.portal"), icon: Link2 },
    { href: "/construction/estimates", title: t("cos.subnav.estimates"), desc: t("cos.hub.pillar.estimates"), icon: FileSpreadsheet },
    { href: "/construction/change-orders", title: t("cos.subnav.changeOrders"), desc: t("cos.hub.pillar.co"), icon: FileDiff },
    { href: "/construction/crm", title: t("cos.subnav.crm"), desc: t("cos.hub.pillar.crm"), icon: Users },
    isQuebec
      ? { href: "/construction/ccq", title: t("cos.subnav.ccq"), desc: t("cos.hub.pillar.ccq"), icon: BadgeCheck }
      : {
          href: "/compliance",
          title: t("cos.hub.localCompliance", { market: market.label }),
          desc: localPacks.map((p) => p.name).join(" · "),
          icon: BadgeCheck,
        },
    { href: "/construction/subcontractors", title: t("cos.subnav.subcontractors"), desc: t("cos.hub.pillar.subs"), icon: ShieldCheck },
    { href: "/construction/payments", title: t("cos.subnav.payments"), desc: t("cos.hub.pillar.payments"), icon: CreditCard },
    { href: "/construction/marketing", title: t("cos.subnav.marketing"), desc: t("cos.hub.pillar.marketing"), icon: Megaphone },
    { href: "/construction/ai", title: t("cos.subnav.ai"), desc: t("cos.hub.pillar.ai"), icon: Bot },
  ];

  return (
    <div>
      <PageHeader
        title="Construction OS"
        description={isQuebec ? t("cos.hub.descQc") : t("cos.hub.descOther")}
        actions={
          <>
            <Link href="/timeclock"><Button variant="outline">{t("nav.timeclockGps")}</Button></Link>
            <Link href="/construction/jobs"><Button>{t("cos.subnav.jobs")}</Button></Link>
          </>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t("cos.hub.activeJobs")}
          value={String(kpi.activeJobs)}
          hint={t("cos.hub.backlog", { amount: formatCurrency(kpi.contractBacklog) })}
        />
        <StatCard
          label={t("cos.hub.pipeline")}
          value={formatCurrency(kpi.pipeline)}
          hint={t("cos.hub.openCo", { count: kpi.openChangeOrders })}
        />
        {isQuebec ? (
          <StatCard label={t("cos.hub.ccqAlerts")} value={String(kpi.ccqAlerts)} icon={<AlertTriangle className="h-4 w-4" />} />
        ) : (
          <Link href="/compliance" className="block">
            <StatCard
              label={t("cos.hub.localCompliance", { market: market.label })}
              value={String(localOpen)}
              hint={t("cos.hub.localComplianceHint", { count: localPacks.length })}
              icon={<AlertTriangle className="h-4 w-4" />}
            />
          </Link>
        )}
        <StatCard label={t("cos.hub.holdbackOpen")} value={formatCurrency(kpi.holdbackOpen)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {pillars.map((p) => {
          const Icon = p.icon;
          return (
            <Link key={p.href} href={p.href} className="rounded-xl border border-border bg-card p-4 shadow-soft transition hover:border-brand-300">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                <Icon className="h-4 w-4" />
              </div>
              <p className="font-semibold">{p.title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{p.desc}</p>
            </Link>
          );
        })}
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle>{t("cos.hub.recentJobs")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {jobs.slice(0, 4).map((job) => (
            <Link key={job.id} href="/construction/jobs" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 transition hover:bg-slate-50 dark:hover:bg-slate-900/40">
              <div>
                <p className="text-sm font-medium">{job.number} · {job.name}</p>
                <p className="text-xs text-muted-foreground">{job.city} · {job.clientName}</p>
              </div>
              <p className="text-sm font-semibold">{job.progressPct}%</p>
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// ——— Estimates ———
export function ConstructionEstimatesPageClient() {
  const { t } = useI18n();
  const { data, loading, error, saveEntity, removeEntity } = useConstructionWorkspace();
  const items = data?.estimates ?? [];
  const estimateFields = useMemo<FieldDef[]>(
    () => [
      { key: "number", label: t("cos.est.number"), required: true },
      { key: "title", label: t("cos.field.title"), required: true, col: "full" },
      { key: "clientName", label: t("cos.field.client"), required: true },
      { key: "validUntil", label: t("cos.est.validUntil"), type: "date" },
      {
        key: "status",
        label: t("cos.field.status"),
        type: "select",
        options: [
          { value: "draft", label: t("cos.status.draft") },
          { value: "sent", label: t("cos.status.sent") },
          { value: "accepted", label: t("cos.status.accepted") },
          { value: "rejected", label: t("cos.status.rejected") },
          { value: "expired", label: t("cos.status.expired") },
        ],
      },
      { key: "subtotal", label: t("cos.est.subtotal"), type: "number" },
      { key: "tps", label: "TPS ($)", type: "number" },
      { key: "tvq", label: "TVQ ($)", type: "number" },
      { key: "total", label: t("cos.est.totalTtc"), type: "number" },
    ],
    [t]
  );

  if (loading) return <p className="p-8 text-muted-foreground">{t("common.loading")}</p>;
  if (error) return <p className="p-8 text-red-700">{error}</p>;
  return (
    <div>
      <PageHeader title={t("cos.est.title")} description={t("cos.est.desc")} />
      <ConstructionCrudPanel<ConstructionEstimate>
        entity="estimates"
        title={t("cos.subnav.estimates")}
        items={items}
        fields={estimateFields}
        addLabel={t("cos.est.add")}
        emptyItem={() => ({
          id: "",
          number: `EST-${Date.now()}`,
          clientName: "",
          title: "",
          status: "draft",
          subtotal: 0,
          tps: 0,
          tvq: 0,
          total: 0,
          validUntil: new Date().toISOString().slice(0, 10),
          lines: [],
        })}
        onSave={async (e, p) => { await saveEntity(e, p); }}
        onRemove={async (e, id) => { await removeEntity(e, id); }}
        columns={[
          { key: "number", label: t("cos.field.number"), format: (r) => r.number },
          { key: "title", label: t("cos.field.title") },
          { key: "clientName", label: t("cos.field.client") },
          { key: "total", label: t("cos.field.total"), format: (r) => formatCurrency(r.total) },
          { key: "status", label: t("cos.field.status") },
        ]}
      />
    </div>
  );
}

// ——— Change Orders ———
export function ConstructionChangeOrdersPageClient() {
  const { t } = useI18n();
  const { data, loading, error, saveEntity, removeEntity } = useConstructionWorkspace();
  const items = data?.changeOrders ?? [];
  const coFields = useMemo<FieldDef[]>(
    () => [
      { key: "number", label: t("cos.co.number"), required: true },
      { key: "jobName", label: t("cos.field.job"), required: true },
      { key: "title", label: t("cos.field.title"), required: true },
      { key: "reason", label: t("cos.co.reason"), type: "textarea", col: "full" },
      { key: "amount", label: t("cos.field.amount"), type: "number" },
      {
        key: "status",
        label: t("cos.field.status"),
        type: "select",
        options: [
          { value: "draft", label: t("cos.status.draft") },
          { value: "submitted", label: t("cos.status.submitted") },
          { value: "approved", label: t("cos.status.approved") },
          { value: "rejected", label: t("cos.status.rejected") },
          { value: "invoiced", label: t("cos.status.invoiced") },
        ],
      },
      { key: "submittedAt", label: t("cos.co.submittedAt"), type: "date" },
      { key: "approvedAt", label: t("cos.co.approvedAt"), type: "date" },
    ],
    [t]
  );

  if (loading) return <p className="p-8 text-muted-foreground">{t("common.loading")}</p>;
  if (error) return <p className="p-8 text-red-700">{error}</p>;
  return (
    <div>
      <PageHeader title={t("cos.co.title")} description={t("cos.co.desc")} />
      <ConstructionCrudPanel<ChangeOrder>
        entity="changeOrders"
        title={t("cos.co.title")}
        items={items}
        fields={coFields}
        addLabel={t("cos.co.add")}
        emptyItem={() => ({ id: "", number: "", jobId: "", jobName: "", title: "", reason: "", amount: 0, status: "draft" })}
        onSave={async (e, p) => { await saveEntity(e, p); }}
        onRemove={async (e, id) => { await removeEntity(e, id); }}
        columns={[
          { key: "number", label: t("cos.field.number") },
          { key: "jobName", label: t("cos.field.job") },
          { key: "title", label: t("cos.field.title") },
          { key: "amount", label: t("cos.field.amount"), format: (r) => formatCurrency(r.amount) },
          { key: "status", label: t("cos.field.status") },
        ]}
      />
    </div>
  );
}

// ——— CRM ———
export function ConstructionCrmPageClient() {
  const { t } = useI18n();
  const { data, loading, error, saveEntity, removeEntity } = useConstructionWorkspace();
  const items = data?.leads ?? [];
  const leadFields = useMemo<FieldDef[]>(
    () => [
      { key: "name", label: t("cos.crm.projectLead"), required: true, col: "full" },
      { key: "source", label: t("cos.crm.source") },
      { key: "projectType", label: t("cos.crm.projectType") },
      { key: "city", label: t("cos.field.city") },
      { key: "owner", label: t("cos.field.owner") },
      { key: "valueEstimate", label: t("cos.crm.valueEstimate"), type: "number" },
      {
        key: "stage",
        label: t("cos.crm.stage"),
        type: "select",
        options: [
          { value: "new", label: t("cos.status.new") },
          { value: "qualified", label: t("cos.status.qualified") },
          { value: "estimate", label: t("cos.status.estimating") },
          { value: "negotiation", label: t("cos.status.negotiation") },
          { value: "won", label: t("cos.status.won") },
          { value: "lost", label: t("cos.status.lost") },
        ],
      },
    ],
    [t]
  );

  if (loading) return <p className="p-8 text-muted-foreground">{t("common.loading")}</p>;
  if (error) return <p className="p-8 text-red-700">{error}</p>;
  const pipeline = items.filter((l) => !["won", "lost"].includes(l.stage)).reduce((s, l) => s + l.valueEstimate, 0);
  return (
    <div>
      <PageHeader title={t("cos.subnav.crm")} description={t("cos.crm.desc")} />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("cos.crm.openLeads")} value={String(items.filter((l) => !["won", "lost"].includes(l.stage)).length)} />
        <StatCard label={t("cos.crm.pipeline")} value={formatCurrency(pipeline)} />
      </div>
      <ConstructionCrudPanel<ConstructionLead>
        entity="leads"
        title="Leads"
        items={items}
        fields={leadFields}
        addLabel={t("cos.crm.add")}
        emptyItem={() => ({ id: "", name: "", source: "", projectType: "", valueEstimate: 0, stage: "new", owner: "", city: "" })}
        onSave={async (e, p) => { await saveEntity(e, p); }}
        onRemove={async (e, id) => { await removeEntity(e, id); }}
        columns={[
          { key: "name", label: t("cos.crm.projectLead") },
          { key: "source", label: t("cos.crm.source") },
          { key: "stage", label: t("cos.crm.stage"), format: (r) => r.stage },
          { key: "valueEstimate", label: t("cos.crm.valueEstimate"), format: (r) => formatCurrency(r.valueEstimate) },
          { key: "owner", label: t("cos.field.owner") },
        ]}
      />
    </div>
  );
}

// ——— CCQ ———
export function ConstructionCcqPageClient() {
  const marketRegion = useSessionStore((s) => s.marketRegion);
  if (!isCcqMarket(marketRegion)) {
    return <CcqReservedForQuebec marketLabel={getMarket(marketRegion).label} />;
  }
  return <ConstructionCcqPageInner />;
}

function CcqReservedForQuebec({ marketLabel }: { marketLabel: string }) {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-2xl p-8">
      <Card>
        <CardHeader>
          <CardTitle>{t("cos.ccq.reservedTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          <p>{t("cos.ccq.reservedBody", { market: marketLabel })}</p>
          <Link href="/compliance">
            <Button>{t("cos.ccq.viewLocal", { market: marketLabel })}</Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}

function ConstructionCcqPageInner() {
  const { t } = useI18n();
  const { data, loading, error, saveEntity, removeEntity } = useConstructionWorkspace();
  const workers = data?.ccqWorkers ?? [];
  const decls = data?.ccqDeclarations ?? [];

  const workerFields = useMemo<FieldDef[]>(
    () => [
      { key: "name", label: t("cos.field.name"), required: true },
      { key: "ccqNumber", label: "N° CCQ" },
      { key: "trade", label: t("cos.field.trade"), type: "select", options: Object.entries(TRADE_LABELS).map(([v, l]) => ({ value: v, label: l })) },
      { key: "competency", label: t("cos.ccq.competency"), type: "select", options: Object.entries(COMPETENCY_LABELS).map(([v, l]) => ({ value: v, label: l })) },
      { key: "cardExpires", label: t("cos.ccq.cardExpires"), type: "date" },
      { key: "hoursThisPeriod", label: t("cos.ccq.hoursPeriod"), type: "number" },
      { key: "apprenticeshipRatioOk", label: t("cos.ccq.ratioOk"), type: "checkbox" },
      { key: "trainingDue", label: t("cos.ccq.trainingDue"), type: "date" },
    ],
    [t]
  );

  const declFields = useMemo<FieldDef[]>(
    () => [
      { key: "workerName", label: t("cos.ccq.worker"), required: true },
      { key: "jobName", label: t("cos.field.job"), required: true },
      { key: "trade", label: t("cos.field.trade"), type: "select", options: Object.entries(TRADE_LABELS).map(([v, l]) => ({ value: v, label: l })) },
      { key: "weekEnding", label: t("cos.ccq.weekEnding"), type: "date" },
      { key: "hours", label: t("cos.field.hours"), type: "number" },
      {
        key: "status",
        label: t("cos.field.status"),
        type: "select",
        options: [
          { value: "draft", label: t("cos.status.draft") },
          { value: "ready", label: t("cos.status.ready") },
          { value: "submitted", label: t("cos.status.submitted") },
        ],
      },
    ],
    [t]
  );

  if (loading) return <p className="p-8 text-muted-foreground">{t("common.loading")}</p>;
  if (error) return <p className="p-8 text-red-700">{error}</p>;
  return (
    <div>
      <PageHeader
        title={t("cos.ccq.title")}
        description={t("cos.ccq.desc")}
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              downloadCsv(`ccq-${new Date().toISOString().slice(0, 10)}.csv`, [
                ["section", "name", "trade", "ccqNumber", "cardExpires", "hoursThisPeriod"],
                ...workers.map((w) => ["worker", w.name, w.trade, w.ccqNumber, w.cardExpires, String(w.hoursThisPeriod)]),
                [],
                ["section", "workerName", "jobName", "trade", "weekEnding", "hours", "status"],
                ...decls.map((d) => ["declaration", d.workerName, d.jobName, d.trade, d.weekEnding, String(d.hours), d.status]),
              ]);
            }}
          >
            {t("cos.ccq.exportCsv")}
          </Button>
        }
      />
      <div className="space-y-8">
        <ConstructionCrudPanel<CcqWorker>
          entity="ccqWorkers"
          title={t("cos.ccq.workersTitle")}
          items={workers}
          fields={workerFields}
          addLabel={t("cos.ccq.addWorker")}
          emptyItem={() => ({ id: "", name: "", trade: "charpentier-menuisier", competency: "compagnon", ccqNumber: "", cardExpires: "", hoursThisPeriod: 0, apprenticeshipRatioOk: true })}
          onSave={async (e, p) => { await saveEntity(e, p); }}
          onRemove={async (e, id) => { await removeEntity(e, id); }}
          columns={[
            { key: "name", label: t("cos.field.name") },
            { key: "trade", label: t("cos.field.trade"), format: (r) => TRADE_LABELS[r.trade] },
            { key: "competency", label: t("cos.field.status"), format: (r) => COMPETENCY_LABELS[r.competency] },
            { key: "hoursThisPeriod", label: t("cos.field.hours"), format: (r) => `${r.hoursThisPeriod}h` },
          ]}
        />
        <ConstructionCrudPanel<CcqHourDeclaration>
          entity="ccqDeclarations"
          title={t("cos.ccq.declsTitle")}
          items={decls}
          fields={declFields}
          addLabel={t("cos.ccq.addDecl")}
          emptyItem={() => ({ id: "", workerId: "", workerName: "", jobId: "", jobName: "", trade: "charpentier-menuisier", weekEnding: "", hours: 0, status: "draft" })}
          onSave={async (e, p) => { await saveEntity(e, p); }}
          onRemove={async (e, id) => { await removeEntity(e, id); }}
          columns={[
            { key: "workerName", label: t("cos.ccq.worker") },
            { key: "jobName", label: t("cos.field.job") },
            { key: "hours", label: t("cos.field.hours"), format: (r) => `${r.hours}h` },
            { key: "status", label: t("cos.field.status") },
          ]}
        />
      </div>
    </div>
  );
}

// ——— Payments ———
export function ConstructionPaymentsPageClient() {
  const { t } = useI18n();
  const { data, loading, error, saveEntity, removeEntity } = useConstructionWorkspace();
  const items = data?.progressInvoices ?? [];
  const invFields = useMemo<FieldDef[]>(
    () => [
      { key: "number", label: t("cos.pay.invNumber"), required: true },
      { key: "jobName", label: t("cos.field.job"), required: true },
      { key: "periodLabel", label: t("cos.pay.period"), col: "full" },
      { key: "completionPct", label: t("cos.pay.completionPct"), type: "number" },
      { key: "amount", label: t("cos.field.amount"), type: "number" },
      { key: "holdback", label: t("cos.pay.holdback"), type: "number" },
      { key: "netDue", label: t("cos.pay.netDue"), type: "number" },
      { key: "dueDate", label: t("cos.field.dueDate"), type: "date" },
      {
        key: "status",
        label: t("cos.field.status"),
        type: "select",
        options: [
          { value: "draft", label: t("cos.status.draft") },
          { value: "sent", label: t("cos.status.sent") },
          { value: "partial", label: t("cos.status.partial") },
          { value: "paid", label: t("cos.status.paid") },
        ],
      },
    ],
    [t]
  );

  if (loading) return <p className="p-8 text-muted-foreground">{t("common.loading")}</p>;
  if (error) return <p className="p-8 text-red-700">{error}</p>;
  return (
    <div>
      <PageHeader
        title={t("cos.pay.title")}
        description={t("cos.pay.desc")}
        actions={
          <Link href="/payments">
            <Button variant="outline">{t("cos.pay.stripeBtn")}</Button>
          </Link>
        }
      />
      <ConstructionCrudPanel<ProgressInvoice>
        entity="progressInvoices"
        title={t("cos.pay.listTitle")}
        items={items}
        fields={invFields}
        addLabel={t("cos.pay.add")}
        emptyItem={() => ({ id: "", jobId: "", jobName: "", number: "", periodLabel: "", completionPct: 0, amount: 0, holdback: 0, netDue: 0, status: "draft", dueDate: new Date().toISOString().slice(0, 10) })}
        onSave={async (e, p) => { await saveEntity(e, p); }}
        onRemove={async (e, id) => { await removeEntity(e, id); }}
        columns={[
          { key: "number", label: t("cos.pay.invNumber") },
          { key: "jobName", label: t("cos.field.job") },
          { key: "amount", label: t("cos.field.amount"), format: (r) => formatCurrency(r.amount) },
          { key: "netDue", label: t("cos.pay.netDue"), format: (r) => formatCurrency(r.netDue) },
          { key: "status", label: t("cos.field.status") },
          { key: "dueDate", label: t("cos.field.dueDate"), format: (r) => formatDate(r.dueDate) },
        ]}
      />
    </div>
  );
}

// ——— Marketing ———
export function ConstructionMarketingPageClient() {
  const { t } = useI18n();
  const { data, loading, error, saveEntity, removeEntity } = useConstructionWorkspace();
  const items = data?.marketingCampaigns ?? [];
  const mktFields = useMemo<FieldDef[]>(
    () => [
      { key: "name", label: t("cos.mkt.campaign"), required: true, col: "full" },
      {
        key: "channel",
        label: t("cos.mkt.channel"),
        type: "select",
        options: [
          { value: "google", label: "Google" },
          { value: "meta", label: "Meta" },
          { value: "seo", label: "SEO" },
          { value: "referral", label: t("cos.crm.source") },
          { value: "email", label: t("cos.field.email") },
        ],
      },
      {
        key: "status",
        label: t("cos.field.status"),
        type: "select",
        options: [
          { value: "active", label: t("cos.status.active") },
          { value: "paused", label: t("cos.status.paused") },
          { value: "ended", label: t("cos.status.ended") },
        ],
      },
      { key: "spend", label: t("cos.mkt.spend"), type: "number" },
      { key: "leads", label: "Leads", type: "number" },
      { key: "contracts", label: t("cos.mkt.contracts"), type: "number" },
      { key: "revenue", label: t("cos.mkt.revenue"), type: "number" },
    ],
    [t]
  );

  if (loading) return <p className="p-8 text-muted-foreground">{t("common.loading")}</p>;
  if (error) return <p className="p-8 text-red-700">{error}</p>;
  const spend = items.reduce((s, c) => s + c.spend, 0);
  const revenue = items.reduce((s, c) => s + c.revenue, 0);
  return (
    <div>
      <PageHeader
        title={t("cos.mkt.title")}
        description={t("cos.mkt.desc")}
        actions={
          <Link href="/social-ads">
            <Button variant="outline">{t("nav.socialAds")}</Button>
          </Link>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <StatCard label={t("cos.mkt.spend")} value={formatCurrency(spend)} />
        <StatCard
          label={t("cos.mkt.revenue")}
          value={formatCurrency(revenue)}
          hint={spend > 0 ? `ROI ${Math.round((revenue / spend) * 10) / 10}x` : undefined}
        />
      </div>
      <ConstructionCrudPanel<MarketingCampaign>
        entity="marketingCampaigns"
        title={t("cos.mkt.listTitle")}
        items={items}
        fields={mktFields}
        addLabel={t("cos.mkt.add")}
        emptyItem={() => ({ id: "", name: "", channel: "google", status: "active", spend: 0, leads: 0, contracts: 0, revenue: 0 })}
        onSave={async (e, p) => { await saveEntity(e, p); }}
        onRemove={async (e, id) => { await removeEntity(e, id); }}
        columns={[
          { key: "name", label: t("cos.mkt.campaign") },
          { key: "channel", label: t("cos.mkt.channel") },
          { key: "spend", label: t("cos.mkt.spend"), format: (r) => formatCurrency(r.spend) },
          { key: "leads", label: "Leads" },
          { key: "revenue", label: t("cos.mkt.revenue"), format: (r) => formatCurrency(r.revenue) },
          { key: "status", label: t("cos.field.status") },
        ]}
      />
    </div>
  );
}
