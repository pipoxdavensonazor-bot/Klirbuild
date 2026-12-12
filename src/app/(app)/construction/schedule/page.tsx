import { Suspense } from "react";
import { SchedulePageClient } from "@/components/construction/schedule-page-client";

export default function ConstructionSchedulePage() {
  return (
    <Suspense fallback={<p className="p-8 text-muted-foreground">Chargement…</p>}>
      <SchedulePageClient />
    </Suspense>
  );
}
