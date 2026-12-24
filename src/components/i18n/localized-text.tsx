"use client";

import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/messages";

/** Petit texte traduit, utilisable dans les fallbacks Suspense de pages serveur. */
export function LocalizedText({ k }: { k: MessageKey }) {
  const { t } = useI18n();
  return <>{t(k)}</>;
}
