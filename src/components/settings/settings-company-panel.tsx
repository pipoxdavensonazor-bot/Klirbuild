"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Check, RefreshCw } from "lucide-react";
import { apiUrl } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsPaymentPanel } from "@/components/settings/settings-payment-panel";
import { useI18n } from "@/lib/i18n/client";

const DEFAULT_INBOX_DOMAIN = "inbox.klirline.ca";

type CompanyProfile = {
  name: string;
  email: string;
  phone: string;
  website: string;
  emailFrom: string;
  inboxEmail: string;
  emailSenderName: string;
  employerBn: string;
};

/** Slug ASCII pour le préfixe (ex. « Adm Klirbuild » → « adm-klirbuild »). */
function slugifyCompanyName(name: string) {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return base || "entreprise";
}

function splitInbox(email: string, domain: string) {
  const value = email.trim().toLowerCase();
  const suffix = `@${domain}`;
  if (value.endsWith(suffix)) return value.slice(0, -suffix.length);
  const at = value.indexOf("@");
  return at === -1 ? value : value.slice(0, at);
}

function toProfile(raw: Record<string, unknown>): CompanyProfile {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    name: str(raw.name),
    email: str(raw.email),
    phone: str(raw.phone),
    website: str(raw.website),
    emailFrom: str(raw.emailFrom) || str(raw.email),
    inboxEmail: str(raw.inboxEmail) || str(raw.email),
    emailSenderName: str(raw.emailSenderName) || str(raw.name),
    employerBn: str(raw.employerBn),
  };
}

export function SettingsCompanyPanel() {
  const { t } = useI18n();
  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [inboxDomain, setInboxDomain] = useState(DEFAULT_INBOX_DOMAIN);
  const [inboxPrefix, setInboxPrefix] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const applyResponse = useCallback((data: Record<string, unknown>) => {
    const domain =
      typeof data.inboxDomain === "string" && data.inboxDomain.trim()
        ? data.inboxDomain.trim().toLowerCase()
        : DEFAULT_INBOX_DOMAIN;
    setInboxDomain(domain);
    if (data.company && typeof data.company === "object") {
      const profile = toProfile(data.company as Record<string, unknown>);
      setCompany(profile);
      setInboxPrefix(splitInbox(profile.inboxEmail, domain));
    }
  }, []);

  const load = useCallback(async () => {
    const res = await fetch(apiUrl("/api/company"), { credentials: "include" });
    const data = await res.json();
    applyResponse(data);
  }, [applyResponse]);

  useEffect(() => {
    void load();
  }, [load]);

  const fullInbox = inboxPrefix.trim()
    ? `${inboxPrefix.trim().toLowerCase()}@${inboxDomain}`
    : "";

  async function copyInbox() {
    if (!fullInbox) return;
    try {
      await navigator.clipboard.writeText(fullInbox);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t("settingsCompany.copyFailed"));
    }
  }

  function syncWithName() {
    if (!company) return;
    setInboxPrefix(slugifyCompanyName(company.name));
    setMessage("");
    setError("");
  }

  function syncSenderName() {
    if (!company) return;
    setCompany({ ...company, emailSenderName: company.name });
    setMessage("");
    setError("");
  }

  async function save() {
    if (!company) return;
    setSaving(true);
    setMessage("");
    setError("");
    const res = await fetch(apiUrl("/api/company"), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: company.name,
        email: company.email,
        phone: company.phone,
        website: company.website,
        emailFrom: company.emailFrom,
        emailSenderName: company.emailSenderName,
        employerBn: company.employerBn,
        inboxEmail: fullInbox,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(typeof data.error === "string" ? data.error : t("settingsCompany.saveError"));
      return;
    }
    setMessage(t("settingsCompany.saved"));
    applyResponse(data);
  }

  if (!company) {
    return <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;
  }

  const inboxChanged =
    fullInbox !== company.inboxEmail.trim().toLowerCase() && Boolean(fullInbox);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("settingsCompany.intro")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          placeholder={t("settingsCompany.namePlaceholder")}
          value={company.name}
          onChange={(e) => setCompany({ ...company, name: e.target.value })}
        />
        <Input
          placeholder={t("settingsCompany.emailPlaceholder")}
          value={company.email}
          onChange={(e) => setCompany({ ...company, email: e.target.value })}
        />
        <Input
          placeholder={t("settingsCompany.phonePlaceholder")}
          value={company.phone}
          onChange={(e) => setCompany({ ...company, phone: e.target.value })}
        />
        <Input
          placeholder={t("settingsCompany.websitePlaceholder")}
          value={company.website}
          onChange={(e) => setCompany({ ...company, website: e.target.value })}
        />
        <div className="sm:col-span-2">
          <p className="mb-1 text-xs text-muted-foreground">{t("settingsCompany.bnLabel")}</p>
          <Input
            placeholder="000000000RP0001"
            value={company.employerBn}
            onChange={(e) => setCompany({ ...company, employerBn: e.target.value })}
          />
        </div>
      </div>
      <div className="space-y-3 rounded-lg border border-border p-4">
        <p className="text-sm font-medium">{t("settingsCompany.emailIdentity")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {t("settingsCompany.senderNameLabel")}
              </p>
              <button
                type="button"
                className="text-xs text-primary underline-offset-2 hover:underline"
                onClick={syncSenderName}
              >
                {t("settingsCompany.useCompanyName")}
              </button>
            </div>
            <Input
              value={company.emailSenderName}
              onChange={(e) => setCompany({ ...company, emailSenderName: e.target.value })}
            />
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              {t("settingsCompany.emailFromLabel")}
            </p>
            <Input
              value={company.emailFrom}
              onChange={(e) => setCompany({ ...company, emailFrom: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <p className="mb-1 text-xs text-muted-foreground">{t("settingsCompany.inboxLabel")}</p>
            <div className="flex flex-wrap gap-2">
              <div className="flex min-w-[240px] flex-1 items-stretch overflow-hidden rounded-md border border-input focus-within:ring-2 focus-within:ring-ring">
                <Input
                  aria-label={t("settingsCompany.inboxPrefixAria")}
                  value={inboxPrefix}
                  onChange={(e) => {
                    let v = e.target.value.toLowerCase();
                    const at = v.indexOf("@");
                    if (at !== -1) v = v.slice(0, at);
                    setInboxPrefix(v.replace(/\s+/g, ""));
                  }}
                  maxLength={48}
                  spellCheck={false}
                  autoCapitalize="none"
                  className="rounded-none border-0 font-mono text-sm shadow-none focus-visible:ring-0"
                />
                <span className="flex items-center border-l border-input bg-muted px-3 font-mono text-sm text-muted-foreground">
                  @{inboxDomain}
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                onClick={copyInbox}
                title={t("settingsCompany.copyAddress")}
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                onClick={syncWithName}
                title={t("settingsCompany.syncTooltip")}
              >
                <RefreshCw className="mr-2 h-4 w-4" />
                {t("settingsCompany.syncWithName")}
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("settingsCompany.currentAddress")}{" "}
              <span className="font-mono">{company.inboxEmail}</span>
              {inboxChanged ? (
                <>
                  {" "}
                  {t("settingsCompany.newAddress")}{" "}
                  <span className="font-mono">{fullInbox}</span>
                </>
              ) : null}
            </p>
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
              {t("settingsCompany.inboxWarning")}
            </p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("settingsCompany.inboxHelp")}</p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>
      ) : null}
      <Button onClick={save} disabled={saving}>
        {saving ? t("settingsCompany.saving") : t("settingsCompany.save")}
      </Button>
      <SettingsPaymentPanel />
    </div>
  );
}
