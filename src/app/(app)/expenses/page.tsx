"use client";

import { RequirePermission } from "@/components/auth/require-permission";
import { RequirePlan } from "@/components/auth/require-plan";
import { ExpensesPageClient } from "@/components/expenses/expenses-page-client";
import { useSessionStore } from "@/lib/workforce/session";
import { canApp } from "@/lib/workforce/types";

export default function ExpensesPage() {
  const role = useSessionStore((s) => s.role);
  return (
    <RequirePermission permission={["accounting:read", "accounting:manage"]}>
      <RequirePlan feature="accounting" title="Dépenses & Achats — plan Growth+">
        <ExpensesPageClient canManage={canApp(role, "accounting:manage")} />
      </RequirePlan>
    </RequirePermission>
  );
}
