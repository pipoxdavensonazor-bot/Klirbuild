"use client";

import { useEffect, useState } from "react";
import { RequirePermission } from "@/components/auth/require-permission";
import { RequirePlan } from "@/components/auth/require-plan";
import { PayrollWorkersPanel } from "@/components/payroll/employee-dossier-form";
import { PayrollTaxEditor } from "@/components/payroll/payroll-tax-editor";
import { PayslipsPanel } from "@/components/payroll/payslips-panel";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/api-client";
import { DEFAULT_QC_TAX_CONFIG, type PayrollTaxConfig } from "@/lib/payroll/tax-config";
import { useSessionStore } from "@/lib/workforce/session";
import { canApp } from "@/lib/workforce/types";

type Tab = "bulletins" | "ouvriers" | "taxes";

export default function PayrollPage() {
  return (
    <RequirePermission permission={["payroll:read", "payroll:manage"]}>
      <RequirePlan feature="payroll" title="Paie — plan Growth+">
        <PayrollInner />
      </RequirePlan>
    </RequirePermission>
  );
}

function PayrollInner() {
  const role = useSessionStore((s) => s.role);
  const currency = useSessionStore((s) => s.currency);
  const canManage = canApp(role, "payroll:manage") || canApp(role, "accounting:manage");
  const [tab, setTab] = useState<Tab>("bulletins");
  const [payrollDefaults, setPayrollDefaults] = useState<PayrollTaxConfig>(DEFAULT_QC_TAX_CONFIG);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [taxSaving, setTaxSaving] = useState(false);

  async function loadTaxDefaults() {
    const res = await fetch(apiUrl("/api/employees"), { credentials: "include" });
    const data = await res.json();
    if (res.ok && data.payrollDefaults) setPayrollDefaults(data.payrollDefaults);
  }

  useEffect(() => {
    if (canManage) void loadTaxDefaults();
  }, [canManage]);

  async function saveCompanyTaxes() {
    setTaxSaving(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/employees"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "company_taxes", payrollDefaults }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Enregistrement des taxes échoué.");
        return;
      }
      if (data.payrollDefaults) setPayrollDefaults(data.payrollDefaults);
      setMessage("Taux par défaut entreprise enregistrés.");
    } catch {
      setError("Erreur réseau.");
    } finally {
      setTaxSaving(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Paie & personnel"
        description="Bulletins, paiement, envoi PDF, dossiers employés et taxes employeur."
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <Button
          variant={tab === "bulletins" ? "default" : "outline"}
          onClick={() => setTab("bulletins")}
        >
          Bulletins
        </Button>
        {canManage ? (
          <>
            <Button
              variant={tab === "ouvriers" ? "default" : "outline"}
              onClick={() => setTab("ouvriers")}
            >
              Ouvriers & dossiers
            </Button>
            <Button
              variant={tab === "taxes" ? "default" : "outline"}
              onClick={() => setTab("taxes")}
            >
              Taxes entreprise
            </Button>
          </>
        ) : null}
      </div>

      {message ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {message}
        </div>
      ) : null}

      {error ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {tab === "bulletins" ? (
        <PayslipsPanel endpoint="/api/payroll" canManage={canManage} currency={currency} />
      ) : null}

      {tab === "ouvriers" && canManage ? <PayrollWorkersPanel canEdit /> : null}

      {tab === "taxes" && canManage ? (
        <PayrollTaxEditor
          value={payrollDefaults}
          onChange={setPayrollDefaults}
          onSave={saveCompanyTaxes}
          saving={taxSaving}
          title="Taxes par défaut — entreprise"
          description="RPC, RRQ, AE, impôts, CNESST/FSS et charges personnalisées appliquées à tous les ouvriers sans override."
        />
      ) : null}
    </div>
  );
}
