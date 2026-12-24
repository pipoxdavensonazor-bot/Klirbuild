"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/ui/badge";
import { apiUrl } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/messages";

type HealthCheck = { ok: boolean; detail?: string };
type HealthPayload = { checks?: Record<string, HealthCheck> };

const INTEGRATIONS: {
  name: string;
  checkIds: string[];
  hintKey: MessageKey;
  pendingKey: MessageKey;
}[] = [
  {
    name: "Stripe",
    checkIds: ["stripe", "webhook"],
    hintKey: "settingsInt.stripeHint",
    pendingKey: "settingsInt.stripePending",
  },
  {
    name: "Google OAuth",
    checkIds: ["googleOAuth"],
    hintKey: "settingsInt.googleHint",
    pendingKey: "settingsInt.googlePending",
  },
  {
    name: "OpenAI",
    checkIds: ["openai"],
    hintKey: "settingsInt.openaiHint",
    pendingKey: "settingsInt.openaiPending",
  },
  {
    name: "Resend",
    checkIds: ["resend"],
    hintKey: "settingsInt.resendHint",
    pendingKey: "settingsInt.resendPending",
  },
];

export function IntegrationStatusCards() {
  const { t } = useI18n();
  const [checks, setChecks] = useState<Record<string, HealthCheck>>({});

  useEffect(() => {
    void fetch(apiUrl("/api/health?detail=1"), { credentials: "include" })
      .then((r) => r.json())
      .then((data: HealthPayload) => setChecks(data.checks ?? {}))
      .catch(() => setChecks({}));
  }, []);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {INTEGRATIONS.map((item) => {
        const ok = item.checkIds.every((id) => checks[id]?.ok);
        const detail = item.checkIds.map((id) => checks[id]?.detail).find(Boolean);
        return (
          <div key={item.name} className="rounded-lg border border-border p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">{item.name}</p>
              <StatusBadge status={ok ? "connected" : "pending"} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{t(item.hintKey)}</p>
            {!ok ? (
              <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">
                {detail ?? t(item.pendingKey)}
              </p>
            ) : (
              <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">
                {t("settingsInt.activeProd")}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
