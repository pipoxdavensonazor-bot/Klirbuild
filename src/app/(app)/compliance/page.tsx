"use client";

import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Clock3, Shield } from "lucide-react";
import { RequirePlan } from "@/components/auth/require-plan";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n/client";
import {
  complianceDescriptionForRegion,
  complianceForRegion,
  compliancePackMeta,
  compliancePacksMetaForRegion,
} from "@/lib/markets/compliance";
import { useSessionStore } from "@/lib/workforce/session";

export default function CompliancePage() {
  const { t } = useI18n();
  return (
    <RequirePlan feature="compliance_hub" title={t("planGate.complianceTitle")}>
      <ComplianceInner />
    </RequirePlan>
  );
}

function ComplianceInner() {
  const { t } = useI18n();
  const marketRegion = useSessionStore((s) => s.marketRegion);
  const items = useMemo(() => complianceForRegion(marketRegion), [marketRegion]);

  const overdue = items.filter((i) => i.status === "overdue").length;
  const dueSoon = items.filter((i) => i.status === "due_soon").length;
  const action = items.filter((i) => i.status === "action").length;

  return (
    <div>
      <PageHeader
        title={t("nav.compliance")}
        description={complianceDescriptionForRegion(marketRegion)}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("compliance.trackedItems")} value={String(items.length)} />
        <StatCard
          label={t("compliance.overdue")}
          value={String(overdue)}
          hint={t("compliance.urgentAction")}
        />
        <StatCard label={t("compliance.dueSoon")} value={String(dueSoon)} />
        <StatCard label={t("compliance.toHandle")} value={String(action)} />
      </div>

      <div className="mb-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {compliancePacksMetaForRegion(marketRegion).map((meta) => {
          const pack = meta.id;
          return (
            <Card key={pack}>
              <CardContent className="flex gap-3 p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-900/40">
                  <Shield className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-medium">{meta.name}</p>
                  <p className="text-xs text-muted-foreground">{meta.description}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("compliance.queueTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-4"
            >
              <div className="flex gap-3">
                {item.status === "ok" ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />
                ) : item.status === "overdue" ? (
                  <AlertTriangle className="mt-0.5 h-5 w-5 text-red-600" />
                ) : (
                  <Clock3 className="mt-0.5 h-5 w-5 text-amber-600" />
                )}
                <div>
                  <p className="font-medium">{item.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {compliancePackMeta(item.pack, marketRegion).name} ·{" "}
                    {t("compliance.owner", { owner: item.owner })}
                    {item.dueDate ? ` · ${t("compliance.due", { date: item.dueDate })}` : ""}
                  </p>
                  {item.autoAction ? (
                    <p className="mt-1 text-xs text-brand-600 dark:text-brand-300">
                      {t("compliance.auto", { action: item.autoAction })}
                    </p>
                  ) : null}
                </div>
              </div>
              <StatusBadge
                status={
                  item.status === "ok"
                    ? "active"
                    : item.status === "overdue"
                      ? "overdue"
                      : "pending"
                }
              />
            </div>
          ))}
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("compliance.empty")}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
