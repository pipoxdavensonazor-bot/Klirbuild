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
