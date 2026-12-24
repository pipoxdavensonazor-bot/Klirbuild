"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Menu, Moon, Search, Sun, Command } from "lucide-react";
import { ProfileMenu } from "@/components/profile/profile-menu";
import { NotificationsBell } from "@/components/layout/notifications-bell";
import { useTheme } from "next-themes";
import { KlirBuildLogo } from "@/components/brand/klirline-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSessionStore } from "@/lib/workforce/session";
import { getPlan, routeAllowedForPlan, type SubscriptionPlanId } from "@/lib/billing/plans";
import { showPlanRoleSimulators } from "@/lib/demo/show-simulators";
import {
  getMarket,
  isCcqMarket,
  marketProfiles,
  type MarketRegionId,
} from "@/lib/markets/regions";
import type { Role } from "@/types";
import { ALL_ROLES, roleLabelFr } from "@/lib/workforce/roles";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/client";
import { translateRole } from "@/lib/i18n/translate";
import type { MessageKey } from "@/lib/i18n/messages";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";

const commands: { label: string; href: string; key: MessageKey }[] = [
  { label: "Dashboard", href: "/dashboard", key: "nav.dashboard" },
  { label: "Marchés US/CA/Caraïbes", href: "/markets", key: "nav.marketsLong" },
  { label: "Auto-Pilot", href: "/auto-pilot", key: "nav.autoPilot" },
  { label: "Conformité", href: "/compliance", key: "nav.compliance" },
  { label: "Abonnement", href: "/billing", key: "nav.billing" },
  { label: "Construction OS", href: "/construction", key: "nav.construction" },
  { label: "Chantiers ERP", href: "/construction/jobs", key: "nav.jobs" },
  { label: "Rentabilité chantier", href: "/construction/job-costing", key: "nav.jobCosting" },
  { label: "Journal de chantier", href: "/construction/daily-logs", key: "nav.dailyLogs" },
  { label: "Planification chantiers", href: "/construction/schedule", key: "nav.schedule" },
  { label: "Liste de déficiences et SST", href: "/construction/punch-list", key: "nav.punchList" },
  { label: "Portail client chantier", href: "/construction/client-portal", key: "nav.clientPortal" },
  { label: "Estimés construction", href: "/construction/estimates", key: "nav.estimates" },
  { label: "CCQ conformité", href: "/construction/ccq", key: "nav.ccq" },
  { label: "Sous-traitants et conformité", href: "/construction/subcontractors", key: "nav.subcontractors" },
  { label: "CRM Construction", href: "/construction/crm", key: "nav.constructionCrm" },
  { label: "Paiements chantier", href: "/construction/payments", key: "nav.constructionPayments" },
  { label: "Marketing PME", href: "/construction/marketing", key: "nav.marketing" },
  { label: "Pubs réseaux sociaux", href: "/social-ads", key: "nav.socialAds" },
  { label: "Pubs sponsorisées", href: "/ads/sponsor", key: "nav.sponsorAds" },
  { label: "Console plateforme", href: "/platform", key: "nav.platform" },
  { label: "Rapports T4", href: "/reports/t4", key: "nav.t4" },
  { label: "IA Chantier", href: "/construction/ai", key: "nav.aiSite" },
  { label: "Pointage GPS", href: "/timeclock", key: "nav.timeclockGps" },
  { label: "Localisation chantier", href: "/locations", key: "nav.locationsSite" },
  { label: "Paie automatique", href: "/payroll", key: "nav.payrollAuto" },
  { label: "Comptabilité & taxes", href: "/accounting", key: "nav.accountingTaxes" },
  { label: "Chat sécurisé", href: "/team-chat", key: "nav.teamChat" },
  { label: "CRM", href: "/crm", key: "nav.crm" },
  { label: "Clients", href: "/clients", key: "nav.clients" },
  { label: "Invoices", href: "/invoices", key: "nav.invoices" },
  { label: "Projects", href: "/projects", key: "nav.projects" },
  { label: "Klir AI", href: "/ai", key: "nav.klirAi" },
  { label: "Mon profil", href: "/profile", key: "nav.profile" },
  { label: "Settings", href: "/settings", key: "nav.settings" },
  { label: "Centre d'aide", href: "/help", key: "nav.help" },
];

const roles: Role[] = ALL_ROLES;
const plans: SubscriptionPlanId[] = ["starter", "growth", "business", "enterprise"];

export function Topbar({ onMenu }: { onMenu?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const role = useSessionStore((s) => s.role);
  const planId = useSessionStore((s) => s.plan);
  const marketRegion = useSessionStore((s) => s.marketRegion);
  const userEmail = useSessionStore((s) => s.userEmail);
  const setRole = useSessionStore((s) => s.setRole);
  const setPlan = useSessionStore((s) => s.setPlan);
  const setMarketRegion = useSessionStore((s) => s.setMarketRegion);
  const plan = getPlan(planId);
  const market = getMarket(marketRegion);
  const { t, locale } = useI18n();
  const showSimulators = showPlanRoleSimulators(userEmail);

  const crumbs = useMemo(
    () =>
      pathname
        .split("/")
        .filter(Boolean)
        .map((part) => part.replaceAll("-", " ")),
    [pathname]
  );

  // « CCQ conformité » uniquement au Québec ; ailleurs « Conformité marché ».
  const marketCommands = commands.map((c) =>
    c.href === "/construction/ccq" && !isCcqMarket(marketRegion)
      ? { label: "Conformité marché", href: "/compliance", key: "nav.marketCompliance" as MessageKey }
      : c
  );

  const q = query.trim().toLowerCase();
  const filtered = marketCommands
    .map((c) => ({ ...c, text: t(c.key) || c.label }))
    .filter(
      (c, index, all) =>
        all.findIndex((o) => o.href === c.href && o.label === c.label) === index &&
        (c.text.toLowerCase().includes(q) || c.label.toLowerCase().includes(q)) &&
        routeAllowedForPlan(planId, c.href)
    );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="app-topbar sticky top-0 z-20 flex items-center gap-2 border-b border-border bg-background/90 px-2 backdrop-blur sm:gap-2.5 sm:px-3 md:gap-3 md:px-4">
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0 lg:hidden"
          onClick={onMenu}
          aria-label={t("topbar.openMenu")}
        >
          <Menu className="h-4 w-4" />
        </Button>

        <KlirBuildLogo
          variant="full"
          priority
          zoom={0.95}
          className="app-topbar-logo h-8 w-[88px] shrink-0 sm:h-9 sm:w-[104px] lg:hidden"
        />

        <div className="hidden min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground md:flex">
          <span className="font-medium text-foreground">KlirBuild</span>
          <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700 dark:bg-brand-950 dark:text-brand-200">
            {plan.name}
          </span>
          <span className="hidden rounded-md bg-accent-50 px-2 py-0.5 text-[10px] font-semibold text-accent-700 xl:inline">
            {market.id} · {market.currency}
          </span>
          {crumbs.map((c) => (
            <span key={c} className="flex items-center gap-2 capitalize">
              <span>/</span>
              <span>{c}</span>
            </span>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("topbar.search")}
          className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-slate-50 text-muted-foreground transition hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 md:hidden"
        >
          <Search className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ml-auto hidden h-10 w-full max-w-xs items-center gap-2 rounded-md border border-border bg-slate-50 px-3 text-sm text-muted-foreground transition hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 md:ml-0 md:flex"
        >
          <Search className="h-4 w-4" />
          <span className="flex-1 text-left">{t("topbar.searchPlaceholder")}</span>
          <kbd className="hidden items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] sm:inline-flex">
            <Command className="h-3 w-3" />K
          </kbd>
        </button>

        {showSimulators ? (
          <>
            <select
              aria-label={t("topbar.market")}
              className="hidden h-9 max-w-[150px] rounded-md border border-border bg-background px-2 text-xs xl:block"
              value={marketRegion}
              onChange={(e) => setMarketRegion(e.target.value as MarketRegionId)}
            >
              {marketProfiles.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </select>

            <select
              aria-label={t("topbar.simulatePlan")}
              className="hidden h-9 max-w-[120px] rounded-md border border-border bg-background px-2 text-xs lg:block"
              value={planId}
              onChange={(e) => setPlan(e.target.value as SubscriptionPlanId)}
            >
              {plans.map((p) => (
                <option key={p} value={p}>
                  Plan {getPlan(p).name}
                </option>
              ))}
            </select>

            <select
              aria-label={t("topbar.simulateRole")}
              className="hidden h-9 max-w-[160px] rounded-md border border-border bg-background px-2 text-xs md:block"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {translateRole(locale, r, roleLabelFr(r))}
                </option>
              ))}
            </select>
          </>
        ) : null}

        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={t("topbar.toggleTheme")}
        >
          <Sun className="h-4 w-4 dark:hidden" />
          <Moon className="hidden h-4 w-4 dark:block" />
        </Button>

        <LanguageSwitcher className="shrink-0" />

        <div className="shrink-0">
          <NotificationsBell />
        </div>

        <div className="shrink-0">
          <ProfileMenu />
        </div>
      </header>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[max(12vh,calc(env(safe-area-inset-top,0px)+4rem))]">
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-background shadow-soft">
            <div className="border-b border-border p-3">
              <Input
                autoFocus
                placeholder={t("topbar.commandPlaceholder")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="max-h-72 overflow-y-auto p-2">
              {filtered.map((item) => (
                <button
                  key={item.href}
                  className={cn(
                    "flex w-full items-center rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-900"
                  )}
                  onClick={() => {
                    setOpen(false);
                    setQuery("");
                    router.push(item.href);
                  }}
                >
                  {item.text}
                </button>
              ))}
              {filtered.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {t("topbar.noResults")}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
