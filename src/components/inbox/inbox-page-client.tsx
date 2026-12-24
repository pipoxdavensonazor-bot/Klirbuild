"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Inbox, Mail, MailOpen, Reply, Send } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import { sanitizeEmailHtml } from "@/lib/security/sanitize-html";
import { formatDate } from "@/lib/utils";
import type { EmailRecord } from "@/lib/email/email-service";
import { threadOf } from "@/lib/email/reply";
import type { Client } from "@/types";

export function InboxPageClient() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const filterClientId = searchParams.get("clientId") ?? "";

  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [selected, setSelected] = useState<EmailRecord | null>(null);
  const [inboxAddress, setInboxAddress] = useState("");
  const [senderName, setSenderName] = useState("");
  const [hasResend, setHasResend] = useState(false);
  const [hasResendInbound, setHasResendInbound] = useState(false);
  const [inboundWebhookUrl, setInboundWebhookUrl] = useState("");
  const [clients, setClients] = useState<Client[]>([]);
  const [composeClientId, setComposeClientId] = useState(filterClientId);
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyLoading, setReplyLoading] = useState(false);
  const [replySending, setReplySending] = useState(false);
  const [replyTo, setReplyTo] = useState("");
  const [replySubject, setReplySubject] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replyError, setReplyError] = useState("");

  const load = useCallback(async () => {
    const q = filterClientId ? `?clientId=${encodeURIComponent(filterClientId)}` : "";
    const res = await fetch(apiUrl(`/api/inbox${q}`), { credentials: "include" });
    const data = await res.json();
    setEmails(data.emails ?? []);
    setInboxAddress(data.inboxAddress ?? "");
    setSenderName(data.senderName ?? data.companyName ?? "");
    setHasResend(Boolean(data.hasResend));
    setHasResendInbound(Boolean(data.hasResendInbound));
    setInboundWebhookUrl(data.inboundWebhookUrl ?? "");
    setSelected((prev) => prev ?? data.emails?.[0] ?? null);
  }, [filterClientId]);

  useEffect(() => {
    load();
    fetch(apiUrl("/api/clients"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setClients(d.clients ?? []))
      .catch(() => setClients([]));
  }, [load]);

  useEffect(() => {
    if (filterClientId) setComposeClientId(filterClientId);
  }, [filterClientId]);

  async function sendCompose() {
    const res = await fetch(apiUrl("/api/inbox"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        clientId: composeClientId,
        subject: composeSubject,
        body: composeBody,
      }),
    });
    const data = await parseApiResponse(res);
    if (!res.ok) {
      setMessage(typeof data.error === "string" ? data.error : t("clients.sendFailed"));
      return;
    }
    setComposeOpen(false);
    setComposeSubject("");
    setComposeBody("");
    setMessage(t("clients.emailSent", { to: String(data.to ?? "") }));
    await load();
  }

  function closeReply() {
    setReplyOpen(false);
    setReplyError("");
  }

  async function openReply(email: EmailRecord) {
    setReplyOpen(true);
    setReplyLoading(true);
    setReplyError("");
    setReplyTo("");
    setReplySubject("");
    setReplyBody("");
    try {
      const res = await fetch(apiUrl(`/api/inbox/${encodeURIComponent(email.id)}/reply`), {
        credentials: "include",
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setReplyError(typeof data.error === "string" ? data.error : t("inbox.prepareReplyFailed"));
        return;
      }
      setReplyTo(String(data.to ?? ""));
      setReplySubject(String(data.subject ?? ""));
      setReplyBody(String(data.body ?? ""));
    } catch {
      setReplyError(t("inbox.prepareReplyFailed"));
    } finally {
      setReplyLoading(false);
    }
  }

  async function sendReply(email: EmailRecord) {
    setReplySending(true);
    setReplyError("");
    try {
      const res = await fetch(apiUrl(`/api/inbox/${encodeURIComponent(email.id)}/reply`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ subject: replySubject, body: replyBody }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setReplyError(typeof data.error === "string" ? data.error : t("clients.sendFailed"));
        return;
      }
      setReplyOpen(false);
      setMessage(t("inbox.replySent", { to: String(data.to ?? "") }));
      await load();
    } finally {
      setReplySending(false);
    }
  }

  const thread = selected ? threadOf(emails, selected) : [];
  const inbound = emails.filter((e) => e.direction === "inbound").length;
  const outbound = emails.filter((e) => e.direction === "outbound").length;

  return (
    <div>
      <PageHeader
        title={t("inbox.title")}
        description={t("inbox.description")}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setComposeOpen((v) => !v)}>
              <Send className="h-4 w-4" />
              Nouveau message
            </Button>
            <Button variant="outline" onClick={load}>
              <Inbox className="h-4 w-4" />
              Actualiser
            </Button>
          </div>
        }
      />

      {!hasResend ? (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
          L&apos;envoi automatique n&apos;est pas encore activé sur la plateforme.
          Contactez l&apos;administrateur système pour configurer Resend.
        </div>
      ) : !hasResendInbound && inboundWebhookUrl ? (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="font-medium">Réception entrante incomplète</p>
          <p className="mt-1 text-xs">
            Configurez <code className="rounded bg-muted px-1">RESEND_WEBHOOK_SECRET</code> sur
            Netlify pour sécuriser{" "}
            <code className="break-all rounded bg-muted px-1">{inboundWebhookUrl}</code>.
          </p>
        </div>
      ) : null}

      {message ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      ) : null}

      {composeOpen ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="text-sm">{t("inbox.newEmail")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <select
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
              value={composeClientId}
              onChange={(e) => setComposeClientId(e.target.value)}
            >
              <option value="">{t("inbox.chooseClient")}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.email ? `(${c.email})` : ""}
                </option>
              ))}
            </select>
            <Input
              placeholder={t("inbox.subjectPlaceholder")}
              value={composeSubject}
              onChange={(e) => setComposeSubject(e.target.value)}
            />
            <textarea
              className="min-h-[100px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              placeholder={t("inbox.messagePlaceholder")}
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
            />
            <Button
              disabled={!composeClientId || !composeSubject.trim() || !composeBody.trim()}
              onClick={() => void sendCompose()}
            >
              Envoyer
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <div className="mb-4 rounded-lg border border-border bg-slate-50/70 px-4 py-3 text-sm dark:bg-slate-900/40">
        <p>
          <strong>{t("inbox.companyBox")}</strong> {inboxAddress || "—"}
        </p>
        <p className="mt-1 text-muted-foreground">
          Courriels envoyés au nom de <strong>{senderName || "votre entreprise"}</strong>
          {" · "}{inbound} reçus · {outbound} envoyés
        </p>
        {hasResendInbound && inboxAddress ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Les messages envoyés à cette adresse (ou transférés depuis votre courriel
            professionnel) apparaissent ici.
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm">{t("inbox.messages")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {emails.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("inbox.empty")}</p>
            ) : (
              emails.map((email) => (
                <button
                  key={email.id}
                  onClick={() => {
                    setSelected(email);
                    closeReply();
                  }}
                  className={`w-full rounded-lg border p-3 text-left text-sm transition ${
                    selected?.id === email.id
                      ? "border-brand-400 bg-brand-50/60 dark:bg-brand-900/20"
                      : "border-border hover:bg-slate-50 dark:hover:bg-slate-900"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium line-clamp-1">{email.subject}</span>
                    {email.direction === "inbound" ? (
                      <Mail className="h-3.5 w-3.5 shrink-0 text-brand-600" />
                    ) : (
                      <MailOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground line-clamp-1">
                    {email.direction === "inbound" ? email.fromEmail : email.toEmail}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(email.createdAt)}
                  </p>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm">
                {selected ? selected.subject : t("inbox.selectMessage")}
              </CardTitle>
              {selected && selected.direction === "inbound" ? (
                <Button
                  size="sm"
                  onClick={() => void openReply(selected)}
                  disabled={replyOpen}
                  data-testid="inbox-reply-button"
                >
                  <Reply className="h-4 w-4" />
                  Répondre
                </Button>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {selected ? (
              <div className="space-y-3 text-sm">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("inbox.from")}</p>
                    <p>{selected.fromEmail}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("inbox.to")}</p>
                    <p>{selected.toEmail}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("inbox.direction")}</p>
                    <p>{selected.direction === "inbound" ? t("inbox.inbound") : t("inbox.outbound")}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("inbox.date")}</p>
                    <p>{formatDate(selected.createdAt)}</p>
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-slate-50/70 p-4 dark:bg-slate-900/40">
                  {selected.bodyHtml ? (
                    <div
                      className="prose prose-sm max-w-none dark:prose-invert"
                      dangerouslySetInnerHTML={{
                        __html: sanitizeEmailHtml(selected.bodyHtml),
                      }}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap">
                      {selected.bodyText || "(aucun contenu)"}
                    </p>
                  )}
                </div>

                {thread.length > 1 ? (
                  <div className="space-y-2" data-testid="inbox-thread">
                    <p className="text-xs font-medium text-muted-foreground">
                      Conversation ({thread.length} messages)
                    </p>
                    {thread.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelected(m);
                          closeReply();
                        }}
                        className={`w-full rounded-md border px-3 py-2 text-left text-xs ${
                          m.id === selected.id ? "border-brand-400 bg-brand-50/60 dark:bg-brand-900/20" : "border-border"
                        }`}
                      >
                        <span className="font-medium">
                          {m.direction === "inbound" ? t("inbox.inbound") : t("inbox.outbound")}
                        </span>
                        {" · "}
                        {formatDate(m.createdAt)}
                        <span className="mt-0.5 block line-clamp-1 text-muted-foreground">
                          {(m.bodyText || "").slice(0, 120)}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {replyOpen && selected.direction === "inbound" ? (
                  <div className="space-y-3 rounded-lg border border-brand-300 p-3" data-testid="inbox-reply-composer">
                    <p className="text-sm font-medium">{t("inbox.reply")}</p>
                    {replyLoading ? (
                      <p className="text-xs text-muted-foreground">{t("inbox.preparingReply")}</p>
                    ) : (
                      <>
                        <div>
                          <label className="text-xs text-muted-foreground" htmlFor="reply-to">À</label>
                          <Input id="reply-to" value={replyTo} readOnly aria-readonly="true" />
                        </div>
                        <div>
                          <label className="text-xs text-muted-foreground" htmlFor="reply-subject">Objet</label>
                          <Input
                            id="reply-subject"
                            value={replySubject}
                            onChange={(e) => setReplySubject(e.target.value)}
                          />
                        </div>
                        <Textarea
                          aria-label="Message"
                          className="min-h-[180px]"
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                        />
                        <p className="text-xs text-muted-foreground">
                          Envoyé au nom de {senderName || "votre entreprise"} ; le client répond directement dans cette boîte.
                        </p>
                      </>
                    )}
                    {replyError ? (
                      <p className="text-sm text-red-600" role="alert">{replyError}</p>
                    ) : null}
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        className="w-full sm:w-auto"
                        disabled={replyLoading || replySending || !replyTo || !replyBody.trim()}
                        onClick={() => void sendReply(selected)}
                      >
                        <Send className="h-4 w-4" />
                        {replySending ? t("inbox.sending") : t("inbox.sendReply")}
                      </Button>
                      <Button className="w-full sm:w-auto" variant="outline" onClick={closeReply}>
                        Annuler
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("inbox.emptyDetail")}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
