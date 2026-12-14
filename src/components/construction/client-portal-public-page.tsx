"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PortalPhotoImage } from "@/components/construction/portal-photo";
import { apiUrl, networkErrorMessage, parseApiResponse } from "@/lib/api-client";
import { PHOTO_TAG_LABELS, type PhotoTag } from "@/lib/construction/daily-log-validation";
import { portalApiPath, portalSignPath } from "@/lib/construction/client-portal-paths";

type PublicLine = { description: string; qty: string; unit: string; total: string };

type PublicEstimate = {
  id: string;
  number: string;
  title: string;
  status: string;
  subtotal: string;
  tps: string;
  tvq: string;
  total: string;
  validUntil: string;
  lines: PublicLine[];
  documentSnapshotHash: string;
  signed: boolean;
  canSign: boolean;
};

type PublicChangeOrder = {
  id: string;
  number: string;
  title: string;
  reason: string;
  amount: string;
  status: string;
  submittedAt: string | null;
  approvedAt: string | null;
  documentSnapshotHash: string;
  signed: boolean;
  canSign: boolean;
};

type PublicInvoice = {
  id: string;
  number: string;
  periodLabel: string;
  completionPct: number;
  amount: string;
  holdback: string;
  netDue: string;
  status: string;
  dueDate: string;
};

type PublicSignature = {
  documentType: string;
  documentId: string;
  signerName: string;
  signerEmail: string;
  signedAt: string;
  documentSnapshotHash: string;
};

type PortalPayload = {
  company: { name: string };
  job: {
    number: string;
    name: string;
    clientName: string;
    address: string;
    city: string;
    province: string;
    status: string;
    progressPct: number;
    startDate: string;
    endDate: string | null;
    contractValue: string | null;
  };
  milestones: { label: string; detail: string; done: boolean }[];
  photos: { id: string; tag: string; caption: string; capturedAt: string | null }[] | null;
  estimates: PublicEstimate[];
  changeOrders: PublicChangeOrder[];
  invoices: PublicInvoice[] | null;
  howToPay?: {
    methods: { id: string; title: string; lines: { label: string; value: string }[]; note?: string }[];
  } | null;
  signingAllowed: boolean;
  signatures: PublicSignature[];
};

type SignTarget = {
  documentType: "estimate" | "change_order";
  documentId: string;
  number: string;
  title: string;
  total: string;
  documentSnapshotHash: string;
};

type Receipt = {
  signerName: string;
  signerEmail: string;
  signedAt: string;
  documentSnapshotHash: string;
  status: string;
};

const JOB_STATUS: Record<string, string> = {
  estimating: "Estimation",
  sold: "Vendu",
  in_progress: "En cours",
  on_hold: "En pause",
  completed: "Terminé",
  warranty: "Garantie",
};

const ESTIMATE_STATUS: Record<string, string> = {
  sent: "Envoyé",
  accepted: "Accepté",
  rejected: "Refusé",
  expired: "Expiré",
};

const CHANGE_STATUS: Record<string, string> = {
  submitted: "Soumis",
  approved: "Approuvé",
  rejected: "Refusé",
  invoiced: "Facturé",
};

const INVOICE_STATUS: Record<string, string> = {
  sent: "Envoyée",
  partial: "Partielle",
  paid: "Payée",
};

function labelOf(map: Record<string, string>, code: string) {
  return map[code] ?? "Statut";
}

function formatMoney(value: string | null | undefined) {
  if (!value) return "—";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(amount);
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("fr-CA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function isPayload(value: unknown): value is PortalPayload {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<PortalPayload>;
  return Boolean(
    row.company &&
      row.job &&
      Array.isArray(row.estimates) &&
      Array.isArray(row.changeOrders) &&
      Array.isArray(row.milestones) &&
      Array.isArray(row.signatures)
  );
}

export function ClientPortalPublicPage({ token }: { token: string }) {
  const [portal, setPortal] = useState<PortalPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<SignTarget | null>(null);
  const [signerName, setSignerName] = useState("");
  const [signerEmail, setSignerEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState("");
  const [receipts, setReceipts] = useState<Record<string, Receipt>>({});

  const load = useCallback(async () => {
    const path = portalApiPath(token);
    if (!path) {
      setError("Ce lien de portail est invalide, expiré ou révoqué.");
      setPortal(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(apiUrl(path), { cache: "no-store" });
      const body = await parseApiResponse(res);
      if (!res.ok || !isPayload(body)) {
        setPortal(null);
        setError(
          typeof body.error === "string"
            ? body.error
            : "Ce lien de portail est invalide, expiré ou révoqué."
        );
        return;
      }
      setPortal(body);
      setError("");
    } catch (err) {
      setPortal(null);
      setError(networkErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitSignature(event: FormEvent) {
    event.preventDefault();
    if (!target || signing) return;
    const path = portalSignPath(token);
    if (!path) {
      setSignError("Lien introuvable.");
      return;
    }
    setSigning(true);
    setSignError("");
    try {
      const res = await fetch(apiUrl(path), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType: target.documentType,
          documentId: target.documentId,
          signerName,
          signerEmail,
          signatureText: signerName,
          consent,
          expectedSnapshotHash: target.documentSnapshotHash,
        }),
      });
      const body = await parseApiResponse(res);
      if (!res.ok) {
        setSignError(typeof body.error === "string" ? body.error : "Signature impossible.");
        return;
      }
      const receipt = body.receipt;
      if (
        receipt &&
        typeof receipt === "object" &&
        typeof (receipt as Receipt).documentSnapshotHash === "string"
      ) {
        const row = receipt as Receipt;
        setReceipts((current) => ({
          ...current,
          [`${target.documentType}:${target.documentId}`]: row,
        }));
      }
      setTarget(null);
      setConsent(false);
      await load();
    } catch (err) {
      setSignError(networkErrorMessage(err));
    } finally {
      setSigning(false);
    }
  }

  if (loading) {
    return <p className="px-4 py-16 text-center text-sm text-slate-600">Chargement du portail…</p>;
  }
  if (!portal) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center text-slate-800">
        <h1 className="text-xl font-semibold">Lien introuvable</h1>
        <p className="mt-2 text-sm text-slate-600">{error}</p>
      </main>
    );
  }

  const pct = Math.max(0, Math.min(100, Math.round(Number(portal.job.progressPct) || 0)));
  const signatureFor = (documentType: string, documentId: string) =>
    receipts[`${documentType}:${documentId}`] ??
    portal.signatures.find(
      (row) => row.documentType === documentType && row.documentId === documentId
    );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-[#1A365D] px-4 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs uppercase tracking-wide text-white/70">Portail client</p>
          <h1 className="mt-1 text-2xl font-semibold">{portal.company.name}</h1>
          <p className="mt-1 text-sm text-white/80">
            {portal.job.number} · {portal.job.name}
          </p>
          <p className="mt-2 text-sm text-white/80">
            {portal.job.clientName}
            {portal.job.city ? ` · ${portal.job.city}` : ""}
            {portal.job.province ? ` (${portal.job.province})` : ""}
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-5">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Avancement</h2>
              <p className="text-sm text-slate-600">{labelOf(JOB_STATUS, portal.job.status)}</p>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{pct}%</p>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <div className="h-full rounded-full bg-[#1A365D]" style={{ width: `${pct}%` }} />
          </div>
          <div
            className="sr-only"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            {pct}%
          </div>
          {portal.job.contractValue ? (
            <p className="mt-3 text-sm text-slate-600">
              Montant du contrat : {formatMoney(portal.job.contractValue)}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-slate-600">
            {portal.job.address}
            {portal.job.startDate ? ` · Début ${portal.job.startDate}` : ""}
            {portal.job.endDate ? ` · Fin ${portal.job.endDate}` : ""}
          </p>
          <ol className="mt-4 space-y-2">
            {portal.milestones.map((step) => (
              <li key={step.label} className="flex items-center justify-between gap-3 text-sm">
                <span className={step.done ? "font-medium" : "text-slate-500"}>
                  {step.done ? "●" : "○"} {step.label}
                </span>
                <span className="text-slate-600">{step.detail}</span>
              </li>
            ))}
          </ol>
        </section>

        {portal.photos ? (
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-base font-semibold">Photos du chantier</h2>
            {portal.photos.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">Aucune photo partagée pour le moment.</p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {portal.photos.map((photo) => (
                  <li key={photo.id} className="overflow-hidden rounded-lg border border-slate-200">
                    <div className="aspect-square bg-slate-100">
                      <PortalPhotoImage token={token} id={photo.id} caption={photo.caption} />
                    </div>
                    <p className="px-2 py-1 text-xs text-slate-600">
                      {PHOTO_TAG_LABELS[photo.tag as PhotoTag] ?? "Photo"}
                      {photo.caption ? ` — ${photo.caption}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <section className="space-y-3">
          <h2 className="text-base font-semibold">Estimés</h2>
          {portal.estimates.length === 0 ? (
            <p className="text-sm text-slate-600">Aucun estimé à consulter.</p>
          ) : (
            portal.estimates.map((estimate) => (
              <article key={estimate.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-medium">
                      {estimate.number} · {estimate.title}
                    </h3>
                    <p className="text-sm text-slate-600">
                      {labelOf(ESTIMATE_STATUS, estimate.status)}
                      {estimate.validUntil ? ` · Valide jusqu'au ${estimate.validUntil}` : ""}
                    </p>
                  </div>
                  <p className="text-lg font-semibold">{formatMoney(estimate.total)}</p>
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  Sous-total {formatMoney(estimate.subtotal)} · TPS {formatMoney(estimate.tps)} · TVQ{" "}
                  {formatMoney(estimate.tvq)}
                </p>
                {estimate.lines.length > 0 ? (
                  <ul className="mt-3 space-y-1 text-sm">
                    {estimate.lines.map((line, index) => (
                      <li key={`${estimate.id}-${index}`} className="flex justify-between gap-3">
                        <span>
                          {line.description || "Ligne"} · {line.qty} {line.unit}
                        </span>
                        <span className="shrink-0">{formatMoney(line.total)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <SignatureBlock
                  signature={signatureFor("estimate", estimate.id)}
                  canSign={estimate.canSign}
                  onSign={() =>
                    setTarget({
                      documentType: "estimate",
                      documentId: estimate.id,
                      number: estimate.number,
                      title: estimate.title,
                      total: estimate.total,
                      documentSnapshotHash: estimate.documentSnapshotHash,
                    })
                  }
                />
              </article>
            ))
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold">Ordres de changement</h2>
          {portal.changeOrders.length === 0 ? (
            <p className="text-sm text-slate-600">Aucun ordre de changement à consulter.</p>
          ) : (
            portal.changeOrders.map((order) => (
              <article key={order.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-medium">
                      {order.number} · {order.title}
                    </h3>
                    <p className="text-sm text-slate-600">{labelOf(CHANGE_STATUS, order.status)}</p>
                  </div>
                  <p className="text-lg font-semibold">{formatMoney(order.amount)}</p>
                </div>
                {order.reason ? <p className="mt-2 text-sm text-slate-700">{order.reason}</p> : null}
                <SignatureBlock
                  signature={signatureFor("change_order", order.id)}
                  canSign={order.canSign}
                  onSign={() =>
                    setTarget({
                      documentType: "change_order",
                      documentId: order.id,
                      number: order.number,
                      title: order.title,
                      total: order.amount,
                      documentSnapshotHash: order.documentSnapshotHash,
                    })
                  }
                />
              </article>
            ))
          )}
        </section>

        {portal.invoices ? (
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-base font-semibold">Factures de progression</h2>
            {portal.invoices.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">Aucune facture publiée.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {portal.invoices.map((invoice) => (
                  <li key={invoice.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">
                          {invoice.number} · {invoice.periodLabel}
                        </p>
                        <p className="text-slate-600">
                          {labelOf(INVOICE_STATUS, invoice.status)} · {invoice.completionPct}% achevé
                          {invoice.dueDate ? ` · Échéance ${invoice.dueDate}` : ""}
                        </p>
                      </div>
                      <p className="font-semibold">{formatMoney(invoice.netDue)}</p>
                    </div>
                    <p className="mt-1 text-slate-600">
                      Montant {formatMoney(invoice.amount)} · Retenue {formatMoney(invoice.holdback)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {portal.howToPay && portal.howToPay.methods.length > 0 ? (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                <h3 className="font-semibold">Comment payer</h3>
                {portal.howToPay.methods.map((method) => (
                  <div key={method.id} className="mt-2">
                    <p className="font-medium">{method.title}</p>
                    <dl className="mt-1 space-y-0.5">
                      {method.lines.map((line, index) =>
                        line.label ? (
                          <div key={index} className="flex flex-wrap gap-2">
                            <dt className="text-slate-600">{line.label}</dt>
                            <dd className="font-medium">{line.value}</dd>
                          </div>
                        ) : (
                          <p key={index} className="whitespace-pre-line">
                            {line.value}
                          </p>
                        )
                      )}
                    </dl>
                    {method.note ? <p className="mt-1 text-xs text-slate-600">{method.note}</p> : null}
                  </div>
                ))}
                <p className="mt-3 font-medium">
                  Indiquez le numéro de la facture concernée comme référence de votre paiement.
                </p>
              </div>
            ) : null}
          </section>
        ) : null}

        {!portal.signingAllowed ? (
          <p className="text-sm text-slate-600">La signature en ligne n&apos;est pas activée pour ce lien.</p>
        ) : null}
      </main>

      {target ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sign-title"
            className="w-full max-w-md rounded-xl bg-white p-4 text-slate-900 shadow-xl"
          >
            <h2 id="sign-title" className="text-lg font-semibold">
              Signer {target.number}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {target.title} · {formatMoney(target.total)}
            </p>
            <form className="mt-4 space-y-3" onSubmit={(event) => void submitSignature(event)}>
              <label className="block text-sm">
                Nom complet
                <input
                  required
                  autoComplete="name"
                  value={signerName}
                  onChange={(event) => setSignerName(event.target.value)}
                  className="mt-1 h-11 w-full rounded-md border border-slate-300 px-3"
                />
              </label>
              <label className="block text-sm">
                Courriel
                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={signerEmail}
                  onChange={(event) => setSignerEmail(event.target.value)}
                  className="mt-1 h-11 w-full rounded-md border border-slate-300 px-3"
                />
              </label>
              <p className="text-sm text-slate-600">
                Votre signature électronique est votre nom complet, horodaté avec votre consentement.
              </p>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                  className="mt-1"
                />
                <span>J&apos;ai lu ce document et j&apos;accepte de le signer électroniquement.</span>
              </label>
              {signError ? <p className="text-sm text-red-700">{signError}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={signing || !consent}
                  className="h-11 rounded-md bg-[#1A365D] px-4 text-sm font-medium text-white disabled:opacity-50"
                >
                  {signing ? "Signature…" : "Confirmer la signature"}
                </button>
                <button
                  type="button"
                  className="h-11 rounded-md border border-slate-300 px-4 text-sm"
                  onClick={() => {
                    setTarget(null);
                    setSignError("");
                  }}
                >
                  Annuler
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SignatureBlock({
  signature,
  canSign,
  onSign,
}: {
  signature: PublicSignature | Receipt | undefined;
  canSign: boolean;
  onSign: () => void;
}) {
  if (signature && "documentSnapshotHash" in signature && signature.documentSnapshotHash) {
    return (
      <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
        <p className="font-medium">Signature enregistrée</p>
        <p>
          {signature.signerName} · {signature.signerEmail}
        </p>
        <p>{formatWhen(signature.signedAt)}</p>
        <p className="mt-1 break-all font-mono text-xs">Reçu {signature.documentSnapshotHash}</p>
      </div>
    );
  }
  if (!canSign) return null;
  return (
    <button
      type="button"
      onClick={onSign}
      className="mt-3 h-11 rounded-md bg-[#1A365D] px-4 text-sm font-medium text-white"
    >
      Signer
    </button>
  );
}
