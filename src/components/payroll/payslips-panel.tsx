"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiUrl } from "@/lib/api-client";
import { formatMoney } from "@/lib/markets/currency";
import type { CurrencyCode } from "@/lib/markets/regions";
import type { Payslip, PayslipLine } from "@/lib/workforce/types";
import { formatDate } from "@/lib/utils";

type PayslipRow = Payslip & {
  employeeName: string;
  employeeEmail?: string;
  currency?: string;
  paidAt?: string | null;
  emailSentAt?: string | null;
  emailError?: string | null;
};

const CURRENCIES = new Set<string>(["CAD", "USD", "HTG", "DOP", "JMD", "TTD", "BBD", "XCD"]);

const STATUS_LABEL: Record<string, string> = {
  draft: "Brouillon",
  approved: "Approuvée",
  paid: "Payée",
};

function money(amount: number, currency: string) {
  const code = (CURRENCIES.has(currency) ? currency : "CAD") as CurrencyCode;
  return formatMoney(amount, code, "fr-CA");
}

function isoDay(offsetDays: number) {
  return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
}

function emailLabel(row: PayslipRow) {
  if (row.emailSentAt) return `Envoyé · ${formatDate(row.emailSentAt)}`;
  if (row.emailError) return "Échec";
  if (row.status === "paid") return "Non envoyé";
  return "—";
}

export function PayslipsPanel({
  endpoint,
  canManage,
  currency,
}: {
  endpoint: "/api/payroll" | "/api/accounting/payslips";
  canManage: boolean;
  currency: string;
}) {
  const [payslips, setPayslips] = useState<PayslipRow[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [periodStart, setPeriodStart] = useState(() => isoDay(-7));
  const [periodEnd, setPeriodEnd] = useState(() => isoDay(0));
  const t = useTranslations();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(apiUrl(endpoint), { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(typeof data.error === "string" ? data.error : t("payroll.payslip.loadFailed"));
      return;
    }
    const rows: PayslipRow[] = (data.payslips ?? []).map((p: PayslipRow) => ({
      ...p,
      lines: p.lines ?? [],
      regularHours: p.regularHours ?? 0,
      overtimeHours: p.overtimeHours ?? 0,
      status: p.status,
      generatedAt: p.generatedAt ?? new Date().toISOString(),
    }));
    setPayslips(rows);
    setSelectedId((current) => current ?? rows[0]?.id);
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = payslips.find((row) => row.id === selectedId) ?? payslips[0];
  const approvedCount = payslips.filter((row) => row.status === "approved").length;
  const draftCount = payslips.filter((row) => row.status === "draft").length;
  const totals = useMemo(() => {
    const open = payslips.filter((row) => row.status !== "paid");
    return {
      count: payslips.length,
      net: open.reduce((sum, row) => sum + row.netPay, 0),
      gross: open.reduce((sum, row) => sum + row.grossPay, 0),
    };
  }, [payslips]);

  async function post(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch(apiUrl(endpoint), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("payroll.payslip.actionFailed"));
        if (Array.isArray(data.payslips)) await load();
        return;
      }
      await load();
      if (typeof data.count === "number") {
        const skipped = typeof data.skipped === "number" && data.skipped > 0 ? ` (${data.skipped} déjà existante(s))` : "";
        setMessage(`${data.count} fiche(s) générée(s)${skipped}.`);
      } else if (typeof data.updated === "number") {
        setMessage(`${data.updated} fiche(s) approuvée(s).`);
      } else if (typeof data.paid === "number") {
        const simulated =
          typeof data.emailsSimulated === "number" && data.emailsSimulated > 0
            ? ` dont ${data.emailsSimulated} simulé(s) sans clé Resend`
            : "";
        setMessage(
          `${data.paid} fiche(s) payée(s), ${data.alreadyPaid ?? 0} déjà payée(s). Courriels : ${data.emailsSent ?? 0} envoyé(s)${simulated}, ${data.emailsFailed ?? 0} échec(s).`
        );
      } else if (data.ok === true) {
        setMessage(data.simulated ? t("payroll.payslip.emailSimulated") : t("payroll.payslip.emailResent"));
      } else {
        setMessage(t("payroll.payslip.saved"));
      }
    } catch {
      setError(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  }

  async function downloadPdf(row: PayslipRow) {
    setError("");
    try {
      const res = await fetch(apiUrl(`${endpoint}/${row.id}/pdf`), { credentials: "include" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(typeof data.error === "string" ? data.error : t("payroll.payslip.downloadFailed"));
        return;
      }
      const blob = await res.blob();
      const header = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([A-Za-z0-9._-]+)"/.exec(header);
      const filename = match?.[1] ?? "fiche-de-paie.pdf";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(t("payroll.payslip.downloadFailed"));
    }
  }

  return (
    <div className="space-y-4">
      {message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">{t("payroll.payslip.count")}</p>
          <p className="text-lg font-semibold">{totals.count}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">{t("payroll.payslip.openGross")}</p>
          <p className="text-lg font-semibold">{money(totals.gross, currency)}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">{t("payroll.payslip.openNet")}</p>
          <p className="text-lg font-semibold">{money(totals.net, currency)}</p>
        </div>
      </div>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("payroll.payslip.generatePayTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">{t("payroll.payslip.start")}</span>
              <Input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">{t("payroll.payslip.end")}</span>
              <Input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
            </label>
            <Button
              type="button"
              disabled={loading}
              onClick={() => post({ action: "generate", periodStart, periodEnd })}
            >
              {t("payroll.payslip.generateBtn")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={loading || draftCount === 0}
              onClick={() => post({ action: "approve_drafts" })}
            >
              Approuver les brouillons ({draftCount})
            </Button>
            <Button
              type="button"
              variant="accent"
              disabled={loading || approvedCount === 0}
              onClick={() =>
                post(
                  { action: "pay" },
                  t("payroll.payslip.payAllConfirm")
                )
              }
            >
              {t("payroll.payslip.payAllBtn", { count: approvedCount })}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("payroll.payslip.listTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {payslips.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("payroll.payslip.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">{t("payroll.payslip.col.period")}</th>
                  <th className="py-2 pr-3">{t("payroll.payslip.col.employee")}</th>
                  <th className="py-2 pr-3">{t("payroll.payslip.col.hours")}</th>
                  <th className="py-2 pr-3 text-right">{t("payroll.payslip.col.gross")}</th>
                  <th className="py-2 pr-3 text-right">{t("payroll.payslip.col.net")}</th>
                  <th className="py-2 pr-3">{t("payroll.payslip.col.status")}</th>
                  <th className="py-2 pr-3">{t("payroll.payslip.col.payment")}</th>
                  <th className="py-2 pr-3">{t("payroll.payslip.col.email")}</th>
                  <th className="py-2">{t("payroll.payslip.col.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {payslips.map((row) => {
                  const rowCurrency = row.currency || currency;
                  const active = selected?.id === row.id;
                  return (
                    <tr
                      key={row.id}
                      className={`border-t border-border ${active ? "bg-brand-50/60 dark:bg-brand-900/20" : ""}`}
                    >
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <button type="button" className="text-left" onClick={() => setSelectedId(row.id)}>
                          {formatDate(row.periodStart)} – {formatDate(row.periodEnd)}
                        </button>
                      </td>
                      <td className="py-2 pr-3">{row.employeeName}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {row.regularHours} h + {row.overtimeHours} h sup.
                      </td>
                      <td className="py-2 pr-3 text-right">{money(row.grossPay, rowCurrency)}</td>
                      <td className="py-2 pr-3 text-right font-medium">{money(row.netPay, rowCurrency)}</td>
                      <td className="py-2 pr-3">{STATUS_LABEL[row.status] ?? row.status}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {row.paidAt ? formatDate(row.paidAt) : "—"}
                      </td>
                      <td className="py-2 pr-3" title={row.emailError ?? undefined}>
                        {emailLabel(row)}
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-1">
                          <Button type="button" size="sm" variant="outline" onClick={() => downloadPdf(row)}>
                            PDF
                          </Button>
                          {canManage && row.status === "draft" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={loading}
                              onClick={() => post({ action: "approve", payslipId: row.id })}
                            >
                              Approuver
                            </Button>
                          ) : null}
                          {canManage && row.status === "approved" ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={loading}
                              onClick={() =>
                                post(
                                  { action: "pay", payslipId: row.id },
                                  `Payer la fiche de ${row.employeeName} et envoyer le PDF ?`
                                )
                              }
                            >
                              Payer
                            </Button>
                          ) : null}
                          {canManage && row.status === "paid" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={loading}
                              onClick={() => post({ action: "resend", payslipId: row.id })}
                            >
                              Renvoyer
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </CardContent>
      </Card>

      {selected ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {selected.employeeName} · {formatDate(selected.periodStart)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2">{t("payroll.payslip.col.code")}</th>
                  <th className="py-2">{t("payroll.payslip.col.desc")}</th>
                  <th className="py-2 text-right">{t("payroll.payslip.col.amount")}</th>
                </tr>
              </thead>
              <tbody>
                {(selected.lines as PayslipLine[]).map((line) => (
                  <tr key={`${line.code}-${line.label}`} className="border-t border-border">
                    <td className="py-2 font-mono text-xs">{line.code}</td>
                    <td className="py-2">
                      {line.label}
                      <span className="ml-2 text-[10px] uppercase text-muted-foreground">{line.type}</span>
                    </td>
                    <td className="py-2 text-right font-medium">
                      {money(line.amount, selected.currency || currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {selected.emailError ? (
              <p className="mt-3 text-sm text-red-700 dark:text-red-300">{selected.emailError}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
