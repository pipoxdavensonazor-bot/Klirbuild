"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { apiUrl } from "@/lib/api-client";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { Client } from "@/types";
import { useTranslations } from "@/lib/i18n/client";

export function ClientsPageClient() {
  const t = useTranslations();
  const [clients, setClients] = useState<Client[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [industry, setIndustry] = useState("");
  const [city, setCity] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/api/clients"), { credentials: "include" });
      const data = await res.json();
      if (!res.ok) {
        setClients([]);
        setError(data.error ?? t("clients.loadError"));
        return;
      }
      setClients(data.clients ?? []);
      setError("");
    } catch {
      setClients([]);
      setError(t("common.networkError"));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function createClient(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    if (!name.trim()) {
      setError(t("clients.namePlaceholder"));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(apiUrl("/api/clients"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name, email, phone, industry, city }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("clients.createFailed"));
        return;
      }
      setName("");
      setEmail("");
      setPhone("");
      setIndustry("");
      setCity("");
      setShowForm(false);
      setMessage(t("clients.created"));
      await load();
    } catch {
      setError(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <PageHeader
        title={t("clients.title")}
        description={t("clients.description")}
        actions={
          <Button onClick={() => setShowForm((v) => !v)}>
            {showForm ? "Fermer" : "New client"}
          </Button>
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

      {showForm ? (
        <Card className="mb-6">
          <CardContent className="pt-6">
            <form onSubmit={createClient} className="grid gap-3 sm:grid-cols-2">
              <Input
                placeholder={t("clients.namePlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Input
                placeholder={t("clients.emailPlaceholder")}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Input
                placeholder={t("clients.phonePlaceholder")}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <Input
                placeholder={t("clients.industryPlaceholder")}
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
              <Input
                placeholder={t("clients.cityPlaceholder")}
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={loading}>
                  {loading ? t("clients.adding") : t("clients.addBtn")}
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                  Annuler
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground dark:bg-slate-900/50">
              <tr>
                <th className="px-4 py-3 font-medium">{t("clients.col.client")}</th>
                <th className="px-4 py-3 font-medium">{t("clients.col.status")}</th>
                <th className="px-4 py-3 font-medium">{t("clients.col.industry")}</th>
                <th className="px-4 py-3 font-medium">{t("clients.col.owner")}</th>
                <th className="px-4 py-3 font-medium">{t("clients.col.ltv")}</th>
                <th className="px-4 py-3 font-medium">{t("clients.col.created")}</th>
              </tr>
            </thead>
            <tbody>
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    {t("clients.empty")}
                  </td>
                </tr>
              ) : (
                clients.map((client) => (
                  <tr
                    key={client.id}
                    className="border-t border-border hover:bg-slate-50/70 dark:hover:bg-slate-900/30"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/clients/${client.id}`}
                        className="font-medium text-brand-600 hover:underline"
                      >
                        {client.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">{client.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={client.status} />
                    </td>
                    <td className="px-4 py-3">{client.industry}</td>
                    <td className="px-4 py-3">{client.owner}</td>
                    <td className="px-4 py-3">{formatCurrency(client.lifetimeValue)}</td>
                    <td className="px-4 py-3">{formatDate(client.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
