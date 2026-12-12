import { Suspense } from "react";
import { PunchListPageClient } from "@/components/construction/punch-list-page-client";

export default function ConstructionPunchListPage() {
  return (
    <Suspense fallback={<p className="p-8 text-muted-foreground">Chargement…</p>}>
      <PunchListPageClient />
    </Suspense>
  );
}
