"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/client";

export function SettingsSecurityPanel() {
  const { t } = useI18n();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpSecret, setTotpSecret] = useState("");
  const [totpUri, setTotpUri] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [totpLoading, setTotpLoading] = useState(false);

  async function load2fa() {
    try {
      const res = await fetch(apiUrl("/api/auth/2fa"), { credentials: "include" });
      const data = await parseApiResponse(res);
      if (res.ok) setTotpEnabled(Boolean(data.totpEnabled));
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void load2fa();
  }, []);

  async function changePassword() {
    setError("");
    setMessage("");
    if (newPassword !== confirmPassword) {
      setError(t("settingsSec.mismatch"));
      return;
    }
    if (newPassword.length < 8) {
      setError(t("settingsSec.tooShort"));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(apiUrl("/api/auth/change-password"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("settingsSec.changeFailed"));
        return;
      }
      setMessage(t("settingsSec.passwordUpdated"));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.networkError"));
    } finally {
      setLoading(false);
    }
  }

  async function start2fa() {
    setError("");
    setMessage("");
    setTotpLoading(true);
    try {
      const res = await fetch(apiUrl("/api/auth/2fa"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setup" }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("settingsSec.setupFailed"));
        return;
      }
      setTotpSecret(typeof data.secret === "string" ? data.secret : "");
      setTotpUri(typeof data.uri === "string" ? data.uri : "");
      setMessage(t("settingsSec.setupReady"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.networkError"));
    } finally {
      setTotpLoading(false);
    }
  }

  async function enable2fa() {
    setError("");
    setMessage("");
    setTotpLoading(true);
    try {
      const res = await fetch(apiUrl("/api/auth/2fa"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "enable", code: totpCode }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("settingsSec.invalidCode"));
        return;
      }
      setTotpEnabled(true);
      setTotpSecret("");
      setTotpUri("");
      setTotpCode("");
      setMessage(t("settingsSec.enabledMsg"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.networkError"));
    } finally {
      setTotpLoading(false);
    }
  }

  async function disable2fa() {
    setError("");
    setMessage("");
    setTotpLoading(true);
    try {
      const res = await fetch(apiUrl("/api/auth/2fa"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "disable",
          password: disablePassword,
          code: disableCode,
        }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("settingsSec.disableFailed"));
        return;
      }
      setTotpEnabled(false);
      setDisablePassword("");
      setDisableCode("");
      setMessage(t("settingsSec.disabledMsg"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.networkError"));
    } finally {
      setTotpLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium">{t("settingsSec.changePassword")}</p>
        <p className="text-xs text-muted-foreground">{t("settingsSec.passwordHint")}</p>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {message}
        </div>
      ) : null}

      <div className="grid max-w-md gap-3">
        <Input
          type="password"
          placeholder={t("settingsSec.currentPlaceholder")}
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          disabled={loading}
        />
        <Input
          type="password"
          placeholder={t("settingsSec.newPlaceholder")}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          disabled={loading}
        />
        <Input
          type="password"
          placeholder={t("settingsSec.confirmPlaceholder")}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={loading}
        />
        <Button onClick={() => void changePassword()} disabled={loading}>
          {loading ? t("settingsCompany.saving") : t("settingsSec.updatePassword")}
        </Button>
      </div>

      <div className="max-w-lg space-y-3 border-t border-border pt-4">
        <div>
          <p className="text-sm font-medium">{t("settingsSec.totpTitle")}</p>
          <p className="text-xs text-muted-foreground">
            {t("settingsSec.totpStatus", {
              status: totpEnabled ? t("settingsSec.totpEnabled") : t("settingsSec.totpDisabled"),
            })}
          </p>
        </div>

        {!totpEnabled && !totpSecret ? (
          <Button variant="outline" onClick={() => void start2fa()} disabled={totpLoading}>
            {totpLoading ? t("settingsSec.generating") : t("settingsSec.configure2fa")}
          </Button>
        ) : null}

        {totpSecret ? (
          <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
            <p className="text-xs text-muted-foreground">{t("settingsSec.secretHint")}</p>
            <code className="block break-all rounded bg-muted px-2 py-1 text-xs">{totpSecret}</code>
            {totpUri ? (
              <a href={totpUri} className="text-xs text-primary underline">
                {t("settingsSec.openOtpAuth")}
              </a>
            ) : null}
            <Input
              type="text"
              inputMode="numeric"
              placeholder={t("settingsSec.codePlaceholder")}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
            />
            <Button onClick={() => void enable2fa()} disabled={totpLoading}>
              {t("settingsSec.enable2fa")}
            </Button>
          </div>
        ) : null}

        {totpEnabled ? (
          <div className="grid max-w-md gap-2">
            <Input
              type="password"
              placeholder={t("settingsSec.disablePasswordPlaceholder")}
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
            />
            <Input
              type="text"
              inputMode="numeric"
              placeholder={t("settingsSec.disableCodePlaceholder")}
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value)}
            />
            <Button variant="destructive" onClick={() => void disable2fa()} disabled={totpLoading}>
              {t("settingsSec.disable2fa")}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
