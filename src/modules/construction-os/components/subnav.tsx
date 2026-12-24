"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { HardHat } from "lucide-react";
import { constructionNavForMarket } from "@/modules/construction-os/mock-data";
import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/messages";
import { isCcqMarket } from "@/lib/markets/regions";
import { useSessionStore } from "@/lib/workforce/session";
import { cn } from "@/lib/utils";

const SUBNAV_KEYS: Record<string, MessageKey> = {
  "/construction": "cos.subnav.hub",
  "/construction/jobs": "cos.subnav.jobs",
  "/construction/job-costing": "cos.subnav.jobCosting",
  "/construction/daily-logs": "cos.subnav.dailyLogs",
  "/construction/schedule": "cos.subnav.schedule",
  "/construction/punch-list": "cos.subnav.punchList",
  "/construction/client-portal": "cos.subnav.clientPortal",
  "/construction/estimates": "cos.subnav.estimates",
  "/construction/change-orders": "cos.subnav.changeOrders",
  "/construction/crm": "cos.subnav.crm",
  "/construction/ccq": "cos.subnav.ccq",
  "/compliance": "cos.subnav.compliance",
  "/construction/subcontractors": "cos.subnav.subcontractors",
  "/construction/payments": "cos.subnav.payments",
  "/construction/marketing": "cos.subnav.marketing",
  "/construction/ai": "cos.subnav.ai",
};

export function ConstructionSubnav() {
  const { t } = useI18n();
  const pathname = usePathname();
  const marketRegion = useSessionStore((s) => s.marketRegion);
  const nav = constructionNavForMarket(marketRegion);

  return (
    <div className="mb-6 overflow-hidden rounded-xl border border-border bg-card shadow-soft">
      <div className="flex items-center gap-2 border-b border-border bg-[linear-gradient(90deg,#1A365D,#0F2744)] px-4 py-3 text-white">
        <HardHat className="h-4 w-4 text-accent-500" />
        <div>
          <p className="text-sm font-semibold">Construction OS</p>
          <p className="text-[11px] text-white/70">
            {isCcqMarket(marketRegion)
              ? t("cos.subnav.subtitleQc")
              : t("cos.subnav.subtitleOther")}
          </p>
        </div>
      </div>
      <div className="flex gap-1 overflow-x-auto p-2">
        {nav.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const labelKey = SUBNAV_KEYS[item.href];
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "whitespace-nowrap rounded-lg px-3 py-2 text-sm transition",
                active
                  ? "bg-brand-500 text-white"
                  : "text-muted-foreground hover:bg-slate-100 hover:text-foreground dark:hover:bg-slate-900"
              )}
            >
              {labelKey ? t(labelKey) : item.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
