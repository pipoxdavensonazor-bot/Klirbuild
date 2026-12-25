"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CreditCard, Landmark, Pencil, Plus, Repeat, Send } from "lucide-react";
import { DocumentFormCard } from "@/components/billing/document-form-card";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import { buildHowToPay, type PaymentSettingsDto } from "@/lib/payments/payment-details";
import type { LineItemInput } from "@/lib/tax/document-tax";
import { useSessionStore } from "@/lib/workforce/session";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { Client, Invoice } from "@/types";

type RecurringInvoice = {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  status: string;
  interval: "weekly" | "monthly" | "quarterly" | "yearly";
  nextRunAt: string;
  lastRunAt: string | null;
};

function HowToPayPanel({
  invoiceNumber,
  settings,
}: {
  invoiceNumber: string;
  settings: PaymentSettingsDto | null;
}) {
  const t = useTranslations();
  const info = buildHowToPay(settings, invoiceNumber);
  if (!info) {
    return (
      <p className="mt-3 text-xs text-muted-foreground">
        {t("invoices.noPayConfig")}{" "}
        <Link href="/settings" className="text-brand-600 hover:underline">
          {t("invoices.settingsCompany")}
        </Link>
        .
      </p>
    );
  }
  return (
    <div className="mt-3 max-w-md rounded-lg border border-border bg-slate-50 p-3 text-xs dark:bg-slate-900/50">
      <p className="text-sm font-semibold">{t("invoices.howToPay")}</p>
      {info.methods.map((method) => (
        <div key={method.id} className="mt-2">
          <p className="font-medium">{method.title}</p>
          {method.lines.map((line, index) =>
            line.label ? (
              <p key={index}>
                <span className="text-muted-foreground">{line.label} : </span>
                <span className="font-medium">{line.value}</span>
              </p>
            ) : (
              <p key={index} className="whitespace-pre-line">
                {line.value}
              </p>
            )
          )}
          {method.note ? <p className="text-muted-foreground">{method.note}</p> : null}
        </div>
      ))}
      <p className="mt-3 font-semibold">
        Indiquez le numéro de facture {info.reference} comme référence de votre paiement.
      </p>
    </div>
  );
}

export function InvoicesPageClient() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const marketRegion = useSessionStore((s) => s.marketRegion);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editClientId, setEditClientId] = useState("");
  const [editItems, setEditItems] = useState<LineItemInput[]>([]);
  const [recurringInvoices, setRecurringInvoices] = useState<RecurringInvoice[]>([]);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [recurringClientId, setRecurringClientId] = useState("");
  const [recurringName, setRecurringName] = useState("");
  const [recurringInterval, setRecurringInterval] =
    useState<RecurringInvoice["interval"]>("monthly");
  const [recurringDescription, setRecurringDescription] = useState("Services mensuels");
  const [recurringAmount, setRecurringAmount] = useState("0");
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettingsDto | null>(null);
  // Bouton « {t("invoices.payOnline")} » : masqué tant que le serveur ne l'autorise pas pour l'entreprise.
  const [stripeInvoiceCheckout, setStripeInvoiceCheckout] = useState(false);
  const [howToPayId, setHowToPayId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(apiUrl("/api/invoices"), { credentials: "include" });
    const data = await res.json();
    setInvoices(data.invoices ?? []);
  }, []);

  useEffect(() => {
    load();
    fetch(apiUrl("/api/clients"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setClients(d.clients ?? []))
      .catch(() => setClients([]));
    fetch(apiUrl("/api/company/payment-settings"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        setPaymentSettings((d.settings as PaymentSettingsDto) ?? null);
        setStripeInvoiceCheckout(d.stripeInvoiceCheckout === true);
      })
      .catch(() => {
        setPaymentSettings(null);
        setStripeInvoiceCheckout(false);
      });
    fetch(apiUrl("/api/recurring-invoices"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setRecurringInvoices(d.recurringInvoices ?? []))
      .catch(() => setRecurringInvoices([]));
  }, [load]);

  useEffect(() => {
    const paid = searchParams.get("paid");
    const sessionId = searchParams.get("session_id");
    if (paid === "cancel") {
      setMessage(t("invoices.stripeCanceled"));
      return;
    }
    if (paid === "success" && sessionId) {
      void fetch(
        apiUrl(`/api/stripe/checkout-session?session_id=${encodeURIComponent(sessionId)}`),
        { credentials: "include" }
      )
        .then(async (res) => {
          const data = await parseApiResponse(res);
          if (!res.ok) {
            setError(typeof data.error === "string" ? data.error : t("invoices.stripeSyncFailed"));
            return;
          }
          setMessage(t("invoices.stripePaid"));
          await load();
        })
        .catch(() => setError(t("invoices.stripeConfirmFailed")));
    }
  }, [searchParams, load]);

  const overdue = invoices.filter((i) => i.status === "overdue").length;
  const pending = invoices.filter((i) => ["pending", "sent"].includes(i.status)).length;
  const paid = invoices.filter((i) => i.status === "paid").length;

  function openCreate() {
    setEditingId(null);
    setEditClientId("");
    setEditItems([]);
    setFormOpen(true);
    setError("");
  }

  async function openEdit(invoice: Invoice) {
    if (invoice.status !== "draft") {
      setError(t("invoices.draftOnlyError"));
      return;
    }
    setError("");
    setLoadingId(invoice.id);
    try {
      const res = await fetch(apiUrl(`/api/invoices/${invoice.id}`), { credentials: "include" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("quotes.loadFailed"));
        return;
      }
      setEditingId(invoice.id);
      setEditClientId(data.invoice?.clientId ?? invoice.clientId);
      setEditItems(data.items ?? []);
      setFormOpen(true);
    } catch {
      setError("Erreur réseau");
    } finally {
      setLoadingId(null);
    }
  }

  async function sendInvoice(id: string) {
    setError("");
    setMessage("");
    setLoadingId(id);
    try {
      const res = await fetch(apiUrl(`/api/invoices/${id}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "send" }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("clients.sendFailed"));
        return;
      }
      if (data.simulated && data.mailto) {
        window.open(String(data.mailto), "_blank");
        setMessage(
          data.paymentUrl
            ? `Courriel préparé pour ${data.to} — lien Stripe inclus.`
            : `Courriel préparé pour ${data.to}.`
        );
      } else {
        setMessage(
          data.paymentUrl
            ? `Facture envoyée à ${data.to} avec lien de paiement Stripe.`
            : `Facture envoyée à ${data.to}`
        );
      }
      await load();
    } catch {
      setError("Erreur réseau");
    } finally {
      setLoadingId(null);
    }
  }

  async function openStripeCheckout(id: string) {
    setError("");
    setMessage("");
    setLoadingId(id);
    try {
      const res = await fetch(apiUrl(`/api/invoices/${id}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "stripe_checkout" }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("invoices.stripeCheckoutFailed"));
        return;
      }
      if (typeof data.url === "string") {
        window.location.href = data.url;
        return;
      }
      setError(t("invoices.stripeUrlMissing"));
    } catch {
      setError("Erreur réseau");
    } finally {
      setLoadingId(null);
    }
  }

  async function createRecurringInvoice() {
    setError("");
    setMessage("");
    setLoadingId("recurring");
    try {
      const res = await fetch(apiUrl("/api/recurring-invoices"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          clientId: recurringClientId,
          name: recurringName || "Facture récurrente",
          interval: recurringInterval,
          marketRegion,
          items: [
            {
              description: recurringDescription,
              quantity: 1,
              unitPrice: Number(recurringAmount),
            },
          ],
        }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("clients.createFailedGeneric"));
        return;
      }
      setMessage(t("invoices.recurringCreated"));
      setRecurringOpen(false);
      setRecurringName("");
      setRecurringAmount("0");
      const list = await fetch(apiUrl("/api/recurring-invoices"), { credentials: "include" });
      const next = await list.json();
      setRecurringInvoices(next.recurringInvoices ?? []);
    } catch {
      setError("Erreur réseau");
    } finally {
      setLoadingId(null);
    }
  }

  async function setRecurringStatus(id: string, action: "pause" | "activate") {
    setError("");
    setLoadingId(id);
    try {
      const res = await fetch(apiUrl("/api/recurring-invoices"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action, id }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("clients.updateFailed"));
        return;
      }
      const list = await fetch(apiUrl("/api/recurring-invoices"), { credentials: "include" });
      const next = await list.json();
      setRecurringInvoices(next.recurringInvoices ?? []);
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <div>
      <PageHeader
        title={t("invoices.title")}
        description={t("invoices.description")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setRecurringOpen((v) => !v)}>
              <Repeat className="h-4 w-4" />
              Récurrente
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              {t("invoices.newBtn")}
            </Button>
          </div>
        }
      />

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

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("invoices.paidCount")} value={String(paid)} />
        <StatCard label={t("invoices.openCount")} value={String(pending)} />
        <StatCard label={t("invoices.overdueCount")} value={String(overdue)} hint={t("invoices.overdueHint")} />
      </div>

      {recurringOpen ? (
        <div className="mb-6 rounded-xl border border-border bg-card p-4 shadow-soft">
          <div className="mb-3 flex items-center gap-2">
            <Repeat className="h-4 w-4 text-brand-600" />
            <h2 className="font-semibold">{t("invoices.newRecurringTitle")}</h2>
          </div>
          <div className="grid gap-3 md:grid-cols-5">
            <select
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              value={recurringClientId}
              onChange={(e) => setRecurringClientId(e.target.value)}
            >
              <option value="">Client</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
            <input
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              placeholder={t("invoices.namePlaceholder")}
              value={recurringName}
              onChange={(e) => setRecurringName(e.target.value)}
            />
            <select
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              value={recurringInterval}
              onChange={(e) => setRecurringInterval(e.target.value as RecurringInvoice["interval"])}
            >
              <option value="weekly">{t("invoices.interval.weekly")}</option>
              <option value="monthly">{t("invoices.interval.monthly")}</option>
              <option value="quarterly">{t("invoices.interval.quarterly")}</option>
              <option value="yearly">{t("invoices.interval.yearly")}</option>
            </select>
            <input
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              placeholder={t("invoices.descPlaceholder")}
              value={recurringDescription}
              onChange={(e) => setRecurringDescription(e.target.value)}
            />
            <input
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              type="number"
              min="0"
              step="0.01"
              placeholder={t("invoices.amountPlaceholder")}
              value={recurringAmount}
              onChange={(e) => setRecurringAmount(e.target.value)}
            />
          </div>
          <div className="mt-3 flex gap-2">
            <Button disabled={loadingId === "recurring"} onClick={() => void createRecurringInvoice()}>
              {t("invoices.createRecurring")}
            </Button>
            <Button variant="ghost" onClick={() => setRecurringOpen(false)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : null}

      {recurringInvoices.length > 0 ? (
        <div className="mb-6 rounded-xl border border-border bg-card p-4 shadow-soft">
          <h2 className="mb-3 font-semibold">{t("invoices.recurringListTitle")}</h2>
          <div className="grid gap-2">
            {recurringInvoices.map((recurring) => (
              <div
                key={recurring.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"
              >
                <div>
                  <p className="font-medium">{recurring.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {recurring.clientName} · {recurring.interval} · prochaine{" "}
                    {formatDate(recurring.nextRunAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={recurring.status} />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={loadingId === recurring.id}
                    onClick={() =>
                      void setRecurringStatus(
                        recurring.id,
                        recurring.status === "active" ? "pause" : "activate"
                      )
                    }
                  >
                    {recurring.status === "active" ? t("invoices.pause") : t("invoices.activate")}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {formOpen ? (
        <DocumentFormCard
          type="invoice"
          clients={clients}
          marketRegion={marketRegion}
          editingId={editingId}
          initialClientId={editClientId}
          initialItems={editItems}
          onSaved={async () => {
            setFormOpen(false);
            setMessage(editingId ? t("invoices.updated") : t("invoices.created"));
            await load();
          }}
          onCancel={() => setFormOpen(false)}
        />
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-soft">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground dark:bg-slate-900/50">
            <tr>
              <th className="px-4 py-3">{t("invoices.col.invoice")}</th>
              <th className="px-4 py-3">{t("invoices.col.client")}</th>
              <th className="px-4 py-3">{t("invoices.col.status")}</th>
              <th className="px-4 py-3">{t("invoices.col.total")}</th>
              <th className="px-4 py-3">{t("invoices.col.due")}</th>
              <th className="px-4 py-3">{t("invoices.col.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {invoices.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                  {t("invoices.empty")}
                </td>
              </tr>
            ) : (
              invoices.map((invoice) => (
                <tr key={invoice.id} className="border-t border-border">
                  <td className="px-4 py-3 font-medium">{invoice.number}</td>
                  <td className="px-4 py-3">{invoice.clientName}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={invoice.status} />
                  </td>
                  <td className="px-4 py-3">
                    {formatCurrency(invoice.total, invoice.currency)}
                  </td>
                  <td className="px-4 py-3">{formatDate(invoice.dueDate)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      {invoice.status === "draft" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={loadingId === invoice.id}
                          onClick={() => void openEdit(invoice)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Modifier
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={loadingId === invoice.id || invoice.status === "paid"}
                        onClick={() => sendInvoice(invoice.id)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        Envoyer
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setHowToPayId(howToPayId === invoice.id ? null : invoice.id)
                        }
                      >
                        <Landmark className="h-3.5 w-3.5" />
                        Comment payer
                      </Button>
                      {stripeInvoiceCheckout &&
                      invoice.status !== "paid" &&
                      invoice.status !== "cancelled" ? (
                        <Button
                          size="sm"
                          disabled={loadingId === invoice.id}
                          onClick={() => void openStripeCheckout(invoice.id)}
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Payer en ligne
                        </Button>
                      ) : null}
                    </div>
                    {howToPayId === invoice.id ? (
                      <HowToPayPanel
                        invoiceNumber={invoice.number}
                        settings={paymentSettings}
                      />
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        {t("invoices.historyPrefix")}{" "}
        <Link href="/inbox" className="text-brand-600 hover:underline">
          {t("nav.inbox")}
        </Link>
        .
      </p>
    </div>
  );
}
