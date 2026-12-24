"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getPlan } from "@/lib/billing/plans";
import { moduleRegistry } from "@/modules/registry";
import { useSessionStore } from "@/lib/workforce/session";
import { apiUrl } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { SettingsUsersPanel } from "@/components/settings/settings-users-panel";
import { SettingsCompanyPanel } from "@/components/settings/settings-company-panel";
import { SettingsRolesPanel } from "@/components/settings/settings-roles-panel";
import { ProductionSetupChecklist } from "@/components/settings/production-setup-checklist";
import { IntegrationStatusCards } from "@/components/settings/integration-status-cards";
import { SettingsSecurityPanel } from "@/components/settings/settings-security-panel";
import { SettingsApiKeysPanel } from "@/components/settings/settings-api-keys-panel";
import { SettingsAuditLogsPanel } from "@/components/settings/settings-audit-logs-panel";
import { useI18n } from "@/lib/i18n/client";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import type { MessageKey } from "@/lib/i18n/messages";

const TAB_KEYS: Record<(typeof tabs)[number], MessageKey> = {
  Company: "settings.tab.company",
  Users: "settings.tab.users",
  Roles: "settings.tab.roles",
  Branding: "settings.tab.branding",
  Security: "settings.tab.security",
  Notifications: "settings.tab.notifications",
  "API Keys": "settings.tab.apiKeys",
  Integrations: "settings.tab.integrations",
  Languages: "settings.tab.languages",
  Subscription: "settings.tab.subscription",
  Modules: "settings.tab.modules",
  "Audit Logs": "settings.tab.auditLogs",
};

const tabs = [
  "Company",
  "Users",
  "Roles",
  "Branding",
  "Security",
  "Notifications",
  "API Keys",
  "Integrations",
  "Languages",
  "Subscription",
  "Modules",
  "Audit Logs",
] as const;

export default function SettingsPage() {
  const [tab, setTab] = useState<(typeof tabs)[number]>("Company");
  const [enabledModules, setEnabledModules] = useState<string[]>(["construction-os", "crm"]);
  const [modulesSaving, setModulesSaving] = useState(false);
  const [modulesMessage, setModulesMessage] = useState("");
  const [brandingPrimary, setBrandingPrimary] = useState("#004F6E");
  const [brandingAccent, setBrandingAccent] = useState("#D4AF37");
  const planId = useSessionStore((s) => s.plan);
  const subscriptionStatus = useSessionStore((s) => s.subscriptionStatus);
  const setSessionModules = useSessionStore((s) => s.syncProfile);
  const plan = getPlan(planId);
  const { t } = useI18n();

  useEffect(() => {
    void fetch(apiUrl("/api/company"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d.company?.enabledModules?.length) {
          setEnabledModules(d.company.enabledModules);
        }
        if (d.company?.brandingPrimary) setBrandingPrimary(d.company.brandingPrimary);
        if (d.company?.brandingAccent) setBrandingAccent(d.company.brandingAccent);
      });
  }, []);

  async function toggleModule(id: string) {
    const next = enabledModules.includes(id)
      ? enabledModules.filter((m) => m !== id)
      : [...enabledModules, id];
    setEnabledModules(next);
    setModulesSaving(true);
    setModulesMessage("");
    try {
      const res = await fetch(apiUrl("/api/company"), {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabledModules: next }),
      });
      const data = await res.json();
      if (!res.ok) {
        setModulesMessage(data.error ?? t("settings.saveFailed"));
        setEnabledModules(enabledModules);
        return;
      }
      if (data.company?.enabledModules) {
        setEnabledModules(data.company.enabledModules);
        setSessionModules({ enabledModules: data.company.enabledModules });
      }
      setModulesMessage(t("settings.modulesUpdated"));
    } catch {
      setModulesMessage(t("common.networkError"));
      setEnabledModules(enabledModules);
    } finally {
      setModulesSaving(false);
    }
  }

  return (
    <div>
      <PageHeader
        title={t("settings.title")}
        description={t("settings.description")}
      />

      <div className="flex flex-col gap-6 lg:flex-row">
        <div className="flex gap-2 overflow-x-auto lg:w-52 lg:flex-col">
          {tabs.map((item) => (
            <button
              key={item}
              onClick={() => setTab(item)}
              className={cn(
                "rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap",
                tab === item
                  ? "bg-brand-500 text-white"
                  : "hover:bg-slate-100 dark:hover:bg-slate-900"
              )}
            >
              {t(TAB_KEYS[item])}
            </button>
          ))}
        </div>

        <Card className="flex-1">
          <CardHeader>
            <CardTitle>{t(TAB_KEYS[tab])}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {tab === "Company" ? <SettingsCompanyPanel /> : null}

            {tab === "Users" ? <SettingsUsersPanel /> : null}

            {tab === "Roles" ? <SettingsRolesPanel /> : null}

            {tab === "Branding" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-sm text-muted-foreground">{t("settings.primary")}</p>
                  <Input
                    type="color"
                    value={brandingPrimary}
                    onChange={(e) => setBrandingPrimary(e.target.value)}
                  />
                </div>
                <div>
                  <p className="mb-1 text-sm text-muted-foreground">{t("settings.accent")}</p>
                  <Input
                    type="color"
                    value={brandingAccent}
                    onChange={(e) => setBrandingAccent(e.target.value)}
                  />
                </div>
                <Button
                  className="w-fit"
                  onClick={() =>
                    void fetch(apiUrl("/api/company"), {
                      method: "PATCH",
                      credentials: "include",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ brandingPrimary, brandingAccent }),
                    })
                  }
                >
                  {t("settings.saveBranding")}
                </Button>
              </div>
            ) : null}

            {tab === "Security" ? <SettingsSecurityPanel /> : null}

            {tab === "Notifications" ? (
              <div className="space-y-2 text-sm">
                {([
                  "settings.notif.invoiceOverdue",
                  "settings.notif.newLead",
                  "settings.notif.taskAssigned",
                  "settings.notif.aiDigests",
                ] as MessageKey[]).map(
                  (item) => (
                    <label
                      key={item}
                      className="flex items-center justify-between rounded-lg border border-border p-3"
                    >
                      <span>{t(item)}</span>
                      <input type="checkbox" defaultChecked className="h-4 w-4" />
                    </label>
                  )
                )}
              </div>
            ) : null}

            {tab === "Integrations" ? (
              <div className="space-y-4">
                <ProductionSetupChecklist />
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-border p-4 sm:col-span-2">
                    <p className="font-medium">{t("settings.companyEmailTitle")}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("settings.companyEmailBody")}
                    </p>
                    <p className="mt-2 text-xs">
                      <a href="/inbox" className="text-brand-600 hover:underline">
                        {t("settings.openInbox")}
                      </a>
                    </p>
                  </div>
                  <IntegrationStatusCards />
                </div>
              </div>
            ) : null}

            {tab === "API Keys" ? <SettingsApiKeysPanel /> : null}

            {tab === "Languages" ? (
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">{t("settings.languagesIntro")}</p>
                <LanguageSwitcher variant="buttons" />
              </div>
            ) : null}

            {tab === "Subscription" ? (
              <div className="space-y-3 text-sm">
                <p>
                  {t("settings.plan")} <strong>{plan.name}</strong> · {subscriptionStatus}
                </p>
                <p className="text-muted-foreground">
                  {t("settings.usersModules", { users: plan.maxUsers === 9999 ? t("settings.unlimited") : plan.maxUsers, modules: plan.features.length })}
                </p>
                <div className="flex gap-2">
                  <Link href="/billing">
                    <Button>{t("settings.manageSubscription")}</Button>
                  </Link>
                  <Button variant="outline">{t("settings.customerPortal")}</Button>
                </div>
              </div>
            ) : null}

            {tab === "Modules" ? (
              <div className="space-y-3">
                {modulesMessage ? (
                  <p className="text-sm text-muted-foreground">{modulesMessage}</p>
                ) : null}
                {moduleRegistry.map((mod) => {
                  const on = enabledModules.includes(mod.id);
                  return (
                    <div
                      key={mod.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
                    >
                      <div>
                        <p className="font-medium">{mod.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {mod.description}
                        </p>
                      </div>
                      <Button
                        variant={on ? "default" : "outline"}
                        disabled={modulesSaving}
                        onClick={() => void toggleModule(mod.id)}
                      >
                        {on ? t("settings.enabled") : t("settings.enable")}
                      </Button>
                    </div>
                  );
                })}
                <p className="text-xs text-muted-foreground">
                  {t("settings.modulesStored")}
                </p>
              </div>
            ) : null}

            {tab === "Audit Logs" ? <SettingsAuditLogsPanel /> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
