"use client";

import { useCallback, useEffect, useState } from "react";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EMPTY_PAYMENT_SETTINGS,
  PAYMENT_LIMITS,
  type PaymentSettingsDto,
} from "@/lib/payments/payment-details";

/** Champs texte du formulaire : tout est des chaînes ; vide = non renseigné. */
type Form = {
  interacEmail: string;
  interacAutodeposit: boolean;
  interacQuestion: string;
  interacAnswer: string;
  bankBeneficiary: string;
  bankInstitutionName: string;
  bankInstitutionNumber: string;
  bankTransitNumber: string;
  bankAccountNumber: string;
  paymentInstructions: string;
};

function toForm(s: PaymentSettingsDto): Form {
  return {
    interacEmail: s.interacEmail ?? "",
    interacAutodeposit: s.interacAutodeposit,
    interacQuestion: s.interacQuestion ?? "",
    interacAnswer: s.interacAnswer ?? "",
    bankBeneficiary: s.bankBeneficiary ?? "",
    bankInstitutionName: s.bankInstitutionName ?? "",
    bankInstitutionNumber: s.bankInstitutionNumber ?? "",
    bankTransitNumber: s.bankTransitNumber ?? "",
    bankAccountNumber: s.bankAccountNumber ?? "",
    paymentInstructions: s.paymentInstructions ?? "",
  };
}

type ConnectStatus = {
  status: "not_connected" | "incomplete" | "active";
  connected: boolean;
  accountHint: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
};

const CONNECT_LABELS: Record<ConnectStatus["status"], string> = {
  not_connected: "Non connecté",
  incomplete: "Inscription incomplète",
  active: "Actif",
};

function StripeConnectSection({ canEdit }: { canEdit: boolean }) {
  const [connect, setConnect] = useState<ConnectStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!canEdit) return;
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("stripe_connect");
    if (flag === "refresh_failed") {
      setError("Le lien Stripe a expiré et n'a pas pu être régénéré. Réessayez.");
    }
    // Au retour de l'onboarding, relire le compte chez Stripe.
    const url = flag === "return" ? "/api/stripe/connect?refresh=1" : "/api/stripe/connect";
    fetch(apiUrl(url), { credentials: "include" })
      .then((r) => parseApiResponse(r))
      .then((d) => {
        if (d.connect) setConnect(d.connect as ConnectStatus);
        if (flag === "return") setNotice("Retour de Stripe : statut mis à jour.");
      })
      .catch(() => setConnect(null));
  }, [canEdit]);

  async function call(path: string, method: "POST" | "DELETE") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(apiUrl(path), { method, credentials: "include" });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Action Stripe échouée");
        return null;
      }
      return data;
    } catch {
      setError("Erreur réseau");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function onboard() {
    const data = await call("/api/stripe/connect/onboard", "POST");
    if (data && typeof data.url === "string") window.location.href = data.url;
  }

  async function dashboard() {
    const data = await call("/api/stripe/connect/login-link", "POST");
    if (data && typeof data.url === "string") window.open(data.url, "_blank", "noopener");
  }

  async function disconnect() {
    if (
      !window.confirm(
        "Déconnecter votre compte Stripe de KlirBuild ? Le bouton « Payer en ligne » sera masqué. Votre compte Stripe et vos fonds ne sont pas supprimés."
      )
    ) {
      return;
    }
    const data = await call("/api/stripe/connect", "DELETE");
    if (data?.connect) setConnect(data.connect as ConnectStatus);
  }

  if (!canEdit) return null;
  const status = connect?.status ?? "not_connected";

  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Paiement par carte — Stripe</p>
        <span
          className={
            status === "active"
              ? "rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800"
              : status === "incomplete"
                ? "rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800"
                : "rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700"
          }
        >
          {CONNECT_LABELS[status]}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        Reliez votre propre compte Stripe : les factures payées par carte sont versées
        directement sur votre compte (en CAD). Le bouton « Payer en ligne » apparaît sur vos
        factures dès que le compte est actif.
      </p>
      {connect?.connected ? (
        <p className="text-xs text-muted-foreground">
          Compte {connect.accountHint} · paiements {connect.chargesEnabled ? "activés" : "en attente"} ·
          virements {connect.payoutsEnabled ? "activés" : "en attente"}
        </p>
      ) : null}
      {error ? <p className="text-xs text-red-600 dark:text-red-400">{error}</p> : null}
      {notice ? <p className="text-xs text-emerald-700 dark:text-emerald-300">{notice}</p> : null}
      <div className="flex flex-wrap gap-2">
        {status !== "active" ? (
          <Button size="sm" onClick={() => void onboard()} disabled={busy}>
            {status === "incomplete" ? "Terminer l'inscription Stripe" : "Connecter mon compte Stripe"}
          </Button>
        ) : null}
        {connect?.detailsSubmitted ? (
          <Button size="sm" variant="outline" onClick={() => void dashboard()} disabled={busy}>
            Tableau de bord Stripe
          </Button>
        ) : null}
        {connect?.connected ? (
          <Button size="sm" variant="ghost" onClick={() => void disconnect()} disabled={busy}>
            Déconnecter
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function SettingsPaymentPanel() {
  const [form, setForm] = useState<Form>(toForm(EMPTY_PAYMENT_SETTINGS));
  const [canEdit, setCanEdit] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/api/company/payment-settings"), {
        credentials: "include",
      });
      const data = await parseApiResponse(res);
      if (res.ok && data.settings) {
        setForm(toForm(data.settings as PaymentSettingsDto));
        setCanEdit(data.canEdit === true);
      }
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save() {
    setSaving(true);
    setError("");
    setMessage("");
    setFieldErrors({});
    try {
      const res = await fetch(apiUrl("/api/company/payment-settings"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(form),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Enregistrement échoué");
        if (data.errors && typeof data.errors === "object") {
          setFieldErrors(data.errors as Record<string, string>);
        }
        return;
      }
      setForm(toForm(data.settings as PaymentSettingsDto));
      setMessage("Coordonnées de paiement enregistrées.");
    } catch {
      setError("Erreur réseau");
    } finally {
      setSaving(false);
    }
  }

  if (!loaded) return null;

  const disabled = !canEdit || saving;
  const err = (key: string) =>
    fieldErrors[key] ? (
      <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors[key]}</p>
    ) : null;

  return (
    <div className="space-y-4 rounded-lg border border-border p-4">
      <div>
        <p className="text-sm font-medium">Comment vos clients vous paient</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Ces informations s&apos;affichent dans le bloc « Comment payer » de vos factures et
          dans le courriel d&apos;envoi, avec le numéro de facture comme référence. Seuls les
          modes renseignés sont affichés. Elles sont propres à votre entreprise.
        </p>
        {!canEdit ? (
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
            Lecture seule : seul un administrateur de l&apos;entreprise peut les modifier.
          </p>
        ) : null}
      </div>

      <StripeConnectSection canEdit={canEdit} />

      <div className="space-y-3">
        <p className="text-sm font-medium">Virement Interac</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <p className="mb-1 text-xs text-muted-foreground">Courriel Interac</p>
            <Input
              type="email"
              inputMode="email"
              autoComplete="off"
              maxLength={PAYMENT_LIMITS.email}
              value={form.interacEmail}
              disabled={disabled}
              onChange={(e) => set("interacEmail", e.target.value)}
            />
            {err("interacEmail")}
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={form.interacAutodeposit}
              disabled={disabled}
              onChange={(e) => set("interacAutodeposit", e.target.checked)}
            />
            Dépôt automatique activé (aucune question de sécurité)
          </label>
          {!form.interacAutodeposit ? (
            <>
              <div>
                <p className="mb-1 text-xs text-muted-foreground">
                  Question de sécurité (optionnel)
                </p>
                <Input
                  maxLength={PAYMENT_LIMITS.interacQuestion}
                  value={form.interacQuestion}
                  disabled={disabled}
                  onChange={(e) => set("interacQuestion", e.target.value)}
                />
                {err("interacQuestion")}
              </div>
              <div>
                <p className="mb-1 text-xs text-muted-foreground">Réponse</p>
                <Input
                  maxLength={PAYMENT_LIMITS.interacAnswer}
                  autoComplete="off"
                  value={form.interacAnswer}
                  disabled={disabled}
                  onChange={(e) => set("interacAnswer", e.target.value)}
                />
                {err("interacAnswer")}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="space-y-3">
        <p className="text-sm font-medium">Virement bancaire</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Nom du bénéficiaire</p>
            <Input
              maxLength={PAYMENT_LIMITS.bankBeneficiary}
              value={form.bankBeneficiary}
              disabled={disabled}
              onChange={(e) => set("bankBeneficiary", e.target.value)}
            />
            {err("bankBeneficiary")}
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Institution financière</p>
            <Input
              maxLength={PAYMENT_LIMITS.bankInstitutionName}
              value={form.bankInstitutionName}
              disabled={disabled}
              onChange={(e) => set("bankInstitutionName", e.target.value)}
            />
            {err("bankInstitutionName")}
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">N° d&apos;institution (3 chiffres)</p>
            <Input
              inputMode="numeric"
              maxLength={5}
              autoComplete="off"
              value={form.bankInstitutionNumber}
              disabled={disabled}
              onChange={(e) => set("bankInstitutionNumber", e.target.value)}
            />
            {err("bankInstitutionNumber")}
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">N° de transit (5 chiffres)</p>
            <Input
              inputMode="numeric"
              maxLength={7}
              autoComplete="off"
              value={form.bankTransitNumber}
              disabled={disabled}
              onChange={(e) => set("bankTransitNumber", e.target.value)}
            />
            {err("bankTransitNumber")}
          </div>
          <div className="sm:col-span-2">
            <p className="mb-1 text-xs text-muted-foreground">N° de compte (7 à 12 chiffres)</p>
            <Input
              inputMode="numeric"
              maxLength={16}
              autoComplete="off"
              value={form.bankAccountNumber}
              disabled={disabled}
              onChange={(e) => set("bankAccountNumber", e.target.value)}
            />
            {err("bankAccountNumber")}
          </div>
        </div>
      </div>

      <div>
        <p className="mb-1 text-sm font-medium">Autres instructions</p>
        <textarea
          className="min-h-[88px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          placeholder="Ex. : chèque à l'ordre de « Mon Entreprise inc. », à poster à…"
          maxLength={PAYMENT_LIMITS.paymentInstructions}
          value={form.paymentInstructions}
          disabled={disabled}
          onChange={(e) => set("paymentInstructions", e.target.value)}
        />
        {err("paymentInstructions")}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>
      ) : null}
      {canEdit ? (
        <Button onClick={() => void save()} disabled={saving}>
          {saving ? "Enregistrement…" : "Enregistrer les coordonnées de paiement"}
        </Button>
      ) : null}
    </div>
  );
}
