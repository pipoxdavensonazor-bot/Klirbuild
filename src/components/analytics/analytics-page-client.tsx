"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiUrl } from "@/lib/api-client";
import type { AnalyticsStats } from "@/lib/analytics/analytics-service";
import { formatCurrency } from "@/lib/utils";

const emptyStats: AnalyticsStats = {
  revenueMtd: 0,
  mrr: 0,
  pipeline: 0,
  winRate: 0,
  revenueSeries: [],
  moduleVolume: [],
  summary: "Aucune donnée — connectez la base et ajoutez clients/factures.",
  overdueInvoices: 0,
  tasksOpen: 0,
  activeProjects: 0,
  leadsOpen: 0,
};

export function AnalyticsPageClient() {
  const t = useTranslations();
  const [stats, setStats] = useState<AnalyticsStats>(emptyStats);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void fetch(apiUrl("/api/analytics"), { credentials: "include" })
      .then((r) => r.json())
      .then((data: AnalyticsStats) => {
        if (data && typeof data.revenueMtd === "number") setStats(data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  function exportCsv() {
    const rows = [
      ["Métrique", "Valeur"],
      ["Revenus MTD", String(stats.revenueMtd)],
      ["Revenu mensuel moyen (3 mois)", String(stats.mrr)],
      ["Pipeline", String(stats.pipeline)],
      ["Taux conversion deals", `${stats.winRate}%`],
      ["Factures en retard", String(stats.overdueInvoices)],
      ["Tâches ouvertes", String(stats.tasksOpen)],
      ["Projets actifs", String(stats.activeProjects)],
      ["Leads ouverts", String(stats.leadsOpen)],
      [],
      ["Mois", "Revenus"],
      ...stats.revenueSeries.map((r) => [r.month, String(r.revenue)]),
      [],
      ["Module", "Volume"],
      ...stats.moduleVolume.map((m) => [m.name, String(m.value)]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `klirbuild-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return <p className="p-8 text-muted-foreground">{t("analytics.loading")}</p>;
  }

  return (
    <div>
      <PageHeader
        title={t("analytics.title")}
        description={t("analytics.description")}
        actions={
          <>
            <Button variant="outline" onClick={exportCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              Export PDF
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("analytics.revenueMtd")} value={formatCurrency(stats.revenueMtd)} />
        <StatCard
          label={t("analytics.avgMonthlyRev")}
          value={formatCurrency(stats.mrr)}
          hint="Moyenne 3 derniers mois"
        />
        <StatCard label={t("analytics.pipeline")} value={formatCurrency(stats.pipeline)} />
        <StatCard label={t("analytics.winRate")} value={`${stats.winRate}%`} />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("analytics.revenueTrend")}</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={stats.revenueSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} />
                <Tooltip formatter={(v) => formatCurrency(Number(v ?? 0))} />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  stroke="#1A365D"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("analytics.volumeByModule")}</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.moduleVolume}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value" fill="#C4A574" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("analytics.overdueInvoices")} value={String(stats.overdueInvoices)} />
        <StatCard label={t("analytics.openTasks")} value={String(stats.tasksOpen)} />
        <StatCard label={t("analytics.openLeads")} value={String(stats.leadsOpen)} />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{t("analytics.execSummary")}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">{stats.summary}</CardContent>
      </Card>
    </div>
  );
}
