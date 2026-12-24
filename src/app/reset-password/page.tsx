"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { KlirBuildLogo } from "@/components/brand/klirline-logo";
import { AppFooter } from "@/components/layout/app-footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiUrl } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/client";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";

function ResetInner() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { t } = useI18n();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError(t("password.mismatch"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/auth/reset-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? t("common.error"));
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError(t("common.networkError"));
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <p className="text-sm text-red-700">
        {t("password.invalidLink")}{" "}
        <Link href="/forgot-password" className="underline">
          {t("password.requestNewLink")}
        </Link>
      </p>
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      <Input
        type="password"
        placeholder={t("password.newPlaceholder")}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        minLength={8}
        required
      />
      <Input
        type="password"
        placeholder={t("password.confirmPlaceholder")}
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        minLength={8}
        required
      />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <Button className="w-full" disabled={busy}>
        {busy ? "…" : t("password.reset")}
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(circle_at_top,_rgba(26,54,93,0.08),_transparent_42%),linear-gradient(180deg,#f5f6f8,#e8ecf1)] dark:bg-slate-950">
      <div className="flex flex-1 items-center justify-center p-4">
        <Card className="relative w-full max-w-md">
          <div className="absolute right-3 top-3">
            <LanguageSwitcher />
          </div>
          <CardHeader className="items-center text-center">
            <KlirBuildLogo className="mb-3 h-[64px] w-[176px]" priority />
            <CardTitle>{t("password.resetTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Suspense>
              <ResetInner />
            </Suspense>
          </CardContent>
        </Card>
      </div>
      <AppFooter />
    </div>
  );
}
