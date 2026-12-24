"use client";

import { useCallback, useEffect, useState } from "react";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/client";
import {
  EMPTY_PAYMENT_SETTINGS,
  PAYMENT_LIMITS,
  type PaymentSettingsDto,
} from "@/lib/payments/payment-details";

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

function StripeConnectSection({ canEdit }: { canEdit: boolean }) {
  const { t } = useI18n();
  const [connect, setConnect] = useState<ConnectStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!canEdit) return;
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("stripe_connect");
    if (flag === "refresh_failed") {
      setError(t("settingsPay.stripeExpired"));
    }
    const url = flag === "return" ? "/api/stripe/connect?refresh=1" : "/api/stripe/connect";
    fetch(apiUrl(url), { credentials: "include" })
      .then((r) => parseApiResponse(r))
      .then((d) => {
        if (d.connect) setConnect(d.connect as ConnectStatus);
        if (flag === "return") setNotice(t("settingsPay.stripeReturned"));
      })
      .catch(() => setConnect(null));
  }, [canEdit, t]);

  async function call(path: string, method: "POST" | "DELETE") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(apiUrl(path), { method, credentials: "include" });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("settingsPay.stripeActionFailed"));
        return null;
      }
      return data;
    } catch {
      setError(t("common.networkError"));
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
    if (!window.confirm(t("settingsPay.stripeDisconnectConfirm"))) return;
    const data = await call("/api/stripe/connect", "DELETE");
    if (data?.connect) setConnect(data.connect as ConnectStatus);
  }

  if (!canEdit) return null;
  const status = connect?.status ?? "not_connected";
  const statusLabel =
    status === "active"
      ? t("settingsPay.stripeStatus.active")
      : status === "incomplete"
        ? t("settingsPay.stripeStatus.incomplete")
        : t("settingsPay.stripeStatus.not_connected");

  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{t("settingsPay.stripeTitle")}</p>
        <span
          className={
            status === "active"
              ? "rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800"
              : status === "incomplete"
                ? "rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800"
                : "rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700"
          }
        >
          {statusLabel}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{t("settingsPay.stripeDesc")}</p>
      {connect?.connected ? (
        <p className="text-xs text-muted-foreground">
          {t("settingsPay.stripeAccount", {
            hint: connect.accountHint ?? "",
            charges: connect.chargesEnabled ? t("settingsPay.enabled") : t("settingsPay.pending"),
            payouts: connect.payoutsEnabled ? t("settingsPay.enabled") : t("settingsPay.pending"),
          })}
        </p>
      ) : null}
      {error ? <p className="text-xs text-red-600 dark:text-red-400">{error}</p> : null}
      {notice ? <p className="text-xs text-emerald-700 dark:text-emerald-300">{notice}</p> : null}
      <div className="flex flex-wrap gap-2">
        {status !== "active" ? (
          <Button size="sm" onClick={() => void onboard()} disabled={busy}>
            {status === "incomplete"
              ? t("settingsPay.stripeFinish")
              : t("settingsPay.stripeConnect")}
          </Button>
        ) : null}
        {connect?.detailsSubmitted ? (
          <Button size="sm" variant="outline" onClick={() => void dashboard()} disabled={busy}>
            {t("settingsPay.stripeDashboard")}
          </Button>
        ) : null}
        {connect?.connected ? (
          <Button size="sm" variant="ghost" onClick={() => void disconnect()} disabled={busy}>
            {t("settingsPay.stripeDisconnect")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function SettingsPaymentPanel() {
  const { t } = useI18n();
  const [form, setForm] = useState<Form>(toForm(EMPTY_PAYMENT_SETTINGS));
  const [canEdit, setCanEdit] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/api/company/payment-settings"), { credentials: "include" });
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
        setError(typeof data.error === "string" ? data.error : t("settingsPay.saveFailed"));
        if (data.errors && typeof data.errors === "object") {
          setFieldErrors(data.errors as Record<string, string>);
        }
        return;
      }
      setForm(toForm(data.settings as PaymentSettingsDto));
      setMessage(t("settingsPay.saved"));
    } catch {
      setError(t("common.networkError"));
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
        <p className="text-sm font-medium">{t("settingsPay.title")}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t("settingsPay.intro")}</p>
        {!canEdit ? (
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
            {t("settingsPay.readOnly")}
          </p>
        ) : null}
      </div>

      <StripeConnectSection canEdit={canEdit} />

      <div className="space-y-3">
        <p className="text-sm font-medium">{t("settingsPay.interacTitle")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <p className="mb-1 text-xs text-muted-foreground">{t("settingsPay.interacEmail")}</p>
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
            {t("settingsPay.interacAutodeposit")}
          </label>
          {!form.interacAutodeposit ? (
            <>
              <div>
                <p className="mb-1 text-xs text-muted-foreground">
                  {t("settingsPay.interacQuestion")}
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
                <p className="mb-1 text-xs text-muted-foreground">
                  {t("settingsPay.interacAnswer")}
                </p>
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
        <p className="text-sm font-medium">{t("settingsPay.bankTitle")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              {t("settingsPay.bankBeneficiary")}
            </p>
            <Input
              maxLength={PAYMENT_LIMITS.bankBeneficiary}
              value={form.bankBeneficiary}
              disabled={disabled}
              onChange={(e) => set("bankBeneficiary", e.target.value)}
            />
            {err("bankBeneficiary")}
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              {t("settingsPay.bankInstitution")}
            </p>
            <Input
              maxLength={PAYMENT_LIMITS.bankInstitutionName}
              value={form.bankInstitutionName}
              disabled={disabled}
              onChange={(e) => set("bankInstitutionName", e.target.value)}
            />
            {err("bankInstitutionName")}
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              {t("settingsPay.bankInstitutionNo")}
            </p>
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
            <p className="mb-1 text-xs text-muted-foreground">
              {t("settingsPay.bankTransitNo")}
            </p>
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
            <p className="mb-1 text-xs text-muted-foreground">
              {t("settingsPay.bankAccountNo")}
            </p>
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
        <p className="mb-1 text-sm font-medium">{t("settingsPay.otherTitle")}</p>
        <textarea
          className="min-h-[88px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          placeholder={t("settingsPay.otherPlaceholder")}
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
          {saving ? t("settingsCompany.saving") : t("settingsPay.save")}
        </Button>
      ) : null}
    </div>
  );
}
