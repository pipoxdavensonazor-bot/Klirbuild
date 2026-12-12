import { Suspense } from "react";
import { DailyLogsPageClient } from "@/components/construction/daily-logs-page-client";

export default function ConstructionDailyLogsPage() {
  return (
    <Suspense fallback={<p className="p-8 text-muted-foreground">Chargement…</p>}>
      <DailyLogsPageClient />
    </Suspense>
  );
}
