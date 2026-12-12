import { Suspense } from "react";
import { ClientPortalAdminPage } from "@/components/construction/client-portal-admin-page";

export default function ConstructionClientPortalAdminPage() {
  return (
    <Suspense fallback={<p className="p-8 text-muted-foreground">Chargement…</p>}>
      <ClientPortalAdminPage />
    </Suspense>
  );
}
