"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/client";
import { useSessionStore } from "@/lib/workforce/session";

type Props = {
  open: boolean;
  onClose: () => void;
  onSent: (message: string) => void;
  onError: (message: string) => void;
};

export function EnterpriseContactForm({ open, onClose, onSent, onError }: Props) {
  const { t } = useI18n();
  const userEmail = useSessionStore((s) => s.userEmail);
  const [companyName, setCompanyName] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubject((prev) => prev || t("enterprise.defaultSubject"));
    void fetch(apiUrl("/api/company"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d.company?.name) setCompanyName(d.company.name);
      })
      .catch(() => undefined);
  }, [open, t]);

  if (!open) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    onError("");
    try {
      const res = await fetch(apiUrl("/api/billing/enterprise-inquiry"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ companyName, subject, message }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        onError(typeof data.error === "string" ? data.error : t("enterprise.sendFailed"));
        return;
      }
      onSent(t("enterprise.sent"));
      setMessage("");
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : t("common.networkError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <Card className="w-full max-w-lg">
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>{t("enterprise.title")}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t("enterprise.subtitle")}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label={t("common.close")}
          >
            <X className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void submit(e)} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                {t("enterprise.companyLabel")}
              </label>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder={t("enterprise.companyPlaceholder")}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                {t("enterprise.subjectLabel")}
              </label>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t("enterprise.subjectPlaceholder")}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                {t("enterprise.messageLabel")}
              </label>
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t("enterprise.messagePlaceholder")}
                required
                rows={5}
              />
            </div>
            {userEmail ? (
              <p className="text-xs text-muted-foreground">
                {t("enterprise.replyTo")} <strong>{userEmail}</strong>
              </p>
            ) : null}
            <div className="flex gap-2 pt-1">
              <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" className="flex-1" disabled={busy}>
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("enterprise.sending")}
                  </>
                ) : (
                  t("enterprise.send")
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
