"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Check, RefreshCw } from "lucide-react";
import { apiUrl } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsPaymentPanel } from "@/components/settings/settings-payment-panel";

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
    load();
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
      setError("Impossible de copier l'adresse.");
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
      setError(
        typeof data.error === "string" ? data.error : "Erreur lors de la sauvegarde."
      );
      return;
    }
    setMessage(
      "Profil entreprise synchronisé — les courriels partiront au nom de votre entreprise."
    );
    applyResponse(data);
  }

  if (!company) {
    return <p className="text-sm text-muted-foreground">Chargement…</p>;
  }

  const inboxChanged =
    fullInbox !== company.inboxEmail.trim().toLowerCase() && Boolean(fullInbox);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Chaque entreprise a son propre profil courriel. Les soumissions, factures et
        invitations sont envoyées au nom de votre organisation, pas de Klirline.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          placeholder="Nom de l'entreprise"
          value={company.name}
          onChange={(e) => setCompany({ ...company, name: e.target.value })}
        />
        <Input
          placeholder="Courriel principal"
          value={company.email}
          onChange={(e) => setCompany({ ...company, email: e.target.value })}
        />
        <Input
          placeholder="Téléphone"
          value={company.phone}
          onChange={(e) => setCompany({ ...company, phone: e.target.value })}
        />
        <Input
          placeholder="Site web"
          value={company.website}
          onChange={(e) => setCompany({ ...company, website: e.target.value })}
        />
        <div className="sm:col-span-2">
          <p className="mb-1 text-xs text-muted-foreground">
            N° d&apos;entreprise ARC (BN) pour T4 — ex. 123456789RP0001
          </p>
          <Input
            placeholder="000000000RP0001"
            value={company.employerBn}
            onChange={(e) => setCompany({ ...company, employerBn: e.target.value })}
          />
        </div>
      </div>
      <div className="rounded-lg border border-border p-4 space-y-3">
        <p className="text-sm font-medium">Identité courriel</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Nom affiché aux clients</p>
              <button
                type="button"
                className="text-xs text-primary underline-offset-2 hover:underline"
                onClick={syncSenderName}
              >
                Utiliser le nom de l&apos;entreprise
              </button>
            </div>
            <Input
              value={company.emailSenderName}
              onChange={(e) =>
                setCompany({ ...company, emailSenderName: e.target.value })
              }
            />
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Courriel d&apos;envoi</p>
            <Input
              value={company.emailFrom}
              onChange={(e) => setCompany({ ...company, emailFrom: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <p className="mb-1 text-xs text-muted-foreground">
              Boîte de réception KlirBuild (dédiée)
            </p>
            <div className="flex flex-wrap gap-2">
              <div className="flex min-w-[240px] flex-1 items-stretch overflow-hidden rounded-md border border-input focus-within:ring-2 focus-within:ring-ring">
                <Input
                  aria-label="Préfixe de la boîte de réception"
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
                title="Copier l'adresse"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                onClick={syncWithName}
                title="Remplir le préfixe à partir du nom de l'entreprise"
              >
                <RefreshCw className="mr-2 h-4 w-4" />
                Synchroniser avec le nom
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Adresse actuelle : <span className="font-mono">{company.inboxEmail}</span>
              {inboxChanged ? (
                <>
                  {" "}
                  → nouvelle adresse : <span className="font-mono">{fullInbox}</span>
                </>
              ) : null}
            </p>
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
              Si vous modifiez cette adresse, vos clients devront écrire à la nouvelle
              adresse : les courriels envoyés à l&apos;ancienne adresse n&apos;arriveront
              plus. Prévenez vos clients après le changement.
            </p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Publiez cette adresse auprès de vos clients, ou transférez votre courriel
          professionnel vers elle pour recevoir les messages dans KlirBuild. Le nom
          affiché à l&apos;envoi reste celui de votre entreprise.
        </p>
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
        {saving ? "Enregistrement…" : "Enregistrer l'entreprise"}
      </Button>
      <SettingsPaymentPanel />
    </div>
  );
}
