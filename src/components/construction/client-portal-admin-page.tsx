"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Link2, Mail, RefreshCw, ShieldOff } from "lucide-react";
import { ShareLinkMenu } from "@/components/shared/share-link-menu";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DailyLogPhotoImage } from "@/components/construction/daily-log-photo";
import { useConstructionWorkspace } from "@/components/construction/use-construction-workspace";
import { apiUrl, networkErrorMessage, parseApiResponse } from "@/lib/api-client";
import { portalPagePath } from "@/lib/construction/client-portal-paths";
import {
  isDailyLogPhotoId,
  isJobId,
  PHOTO_TAG_LABELS,
  type PhotoTag,
} from "@/lib/construction/daily-log-validation";
type JobPhoto = { id: string; tag: string; caption: string };

type SignatureRow = {
  id: string;
  documentType: string;
  documentId: string;
  documentNumber: string;
  documentTitle: string;
  signerName: string;
  signerEmail: string;
  signatureText: string;
  attestation: string | null;
  documentSnapshotHash: string;
  ipAddress: string;
  userAgent: string;
  signedAt: string;
};

type PortalLink = {
  id: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  label: string;
  clientEmail: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  showPhotos: boolean;
  showInvoices: boolean;
  allowSigning: boolean;
  lastViewedAt: string | null;
  createdAt: string;
  tokenHint: string;
  status: "active" | "expired" | "revoked";
  photoIds: string[];
  signatures: SignatureRow[];
  token?: string;
  portalPath?: string;
};

const STATUS_LABEL = {
  active: "Actif",
  expired: "Expiré",
  revoked: "Révoqué",
} as const;

const fieldClass =
  "mt-1 h-11 w-full rounded-md border border-border bg-background px-3 text-sm";

function dateInputValue(iso: string | null) {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function formatWhen(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

async function requestJson(path: string, init?: RequestInit) {
  const res = await fetch(apiUrl(path), {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const body = await parseApiResponse(res);
  if (!res.ok) {
    const failure = new Error(
      typeof body.error === "string" ? body.error : "Demande impossible."
    ) as Error & { body?: Record<string, unknown> };
    failure.body = body;
    throw failure;
  }
  return body;
}

export function ClientPortalAdminPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data, loading: jobsLoading, error: jobsError } = useConstructionWorkspace();
  const jobs = useMemo(() => data?.jobs ?? [], [data?.jobs]);
  const requested = searchParams.get("jobId") ?? "";
  const [jobId, setJobId] = useState("");
  const [links, setLinks] = useState<PortalLink[]>([]);
  const [photos, setPhotos] = useState<JobPhoto[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [freshTokens, setFreshTokens] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState("Portail client");
  const [clientEmail, setClientEmail] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [showPhotos, setShowPhotos] = useState(true);
  const [showInvoices, setShowInvoices] = useState(true);
  const [allowSigning, setAllowSigning] = useState(true);
  const [createLabel, setCreateLabel] = useState("Portail client");
  const [createEmail, setCreateEmail] = useState("");
  const [createExpiry, setCreateExpiry] = useState("");
  const [createPhotos, setCreatePhotos] = useState(true);
  const [createInvoices, setCreateInvoices] = useState(true);
  const [createSigning, setCreateSigning] = useState(true);
  const [photoSelection, setPhotoSelection] = useState<string[]>([]);
  const [origin, setOrigin] = useState("");
  const [emailOpen, setEmailOpen] = useState(false);
  const [sendTo, setSendTo] = useState("");
  const [sendMessage, setSendMessage] = useState("");
  const [sendRegenerate, setSendRegenerate] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!data) return;
    if (requested && isJobId(requested) && jobs.some((job) => job.id === requested)) {
      setJobId(requested);
      return;
    }
    if (requested && isJobId(requested)) {
      setJobId("");
      setError("Ce chantier n'est pas accessible.");
      return;
    }
    setJobId((current) => current || jobs[0]?.id || "");
  }, [data, jobs, requested]);

  const load = useCallback(async (nextJobId: string) => {
    if (!isJobId(nextJobId)) {
      setLinks([]);
      setPhotos([]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [portalBody, photoBody] = await Promise.all([
        requestJson(`/api/construction/client-portal?jobId=${encodeURIComponent(nextJobId)}`),
        requestJson(`/api/construction/daily-logs/photos?jobId=${encodeURIComponent(nextJobId)}`),
      ]);
      const nextLinks = Array.isArray(portalBody.links) ? (portalBody.links as PortalLink[]) : [];
      const nextPhotos = Array.isArray(photoBody.photos)
        ? (photoBody.photos as JobPhoto[]).filter(
            (photo) => photo && isDailyLogPhotoId(photo.id)
          )
        : [];
      setLinks(nextLinks);
      setPhotos(nextPhotos);
      setSelectedId((current) =>
        nextLinks.some((link) => link.id === current) ? current : nextLinks[0]?.id ?? ""
      );
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (jobId) void load(jobId);
  }, [jobId, load]);

  const selected = useMemo(
    () => links.find((link) => link.id === selectedId) ?? null,
    [links, selectedId]
  );

  useEffect(() => {
    if (!selected) return;
    setLabel(selected.label);
    setClientEmail(selected.clientEmail ?? "");
    setExpiresAt(dateInputValue(selected.expiresAt));
    setShowPhotos(selected.showPhotos);
    setShowInvoices(selected.showInvoices);
    setAllowSigning(selected.allowSigning);
    setPhotoSelection(selected.photoIds);
  }, [selected]);

  useEffect(() => {
    setEmailOpen(false);
    setSendRegenerate(false);
    setSendMessage("");
    setSendTo(selected?.clientEmail ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  function chooseJob(next: string) {
    setJobId(next);
    setNotice("");
    if (isJobId(next)) router.replace(`/construction/client-portal?jobId=${next}`);
  }

  function rememberToken(link: PortalLink) {
    if (!link.token || !portalPagePath(link.token)) return;
    setFreshTokens((current) => ({ ...current, [link.id]: link.token as string }));
  }

  async function createLink(event: FormEvent) {
    event.preventDefault();
    if (!isJobId(jobId)) return;
    setError("");
    setNotice("");
    try {
      const body = await requestJson("/api/construction/client-portal", {
        method: "POST",
        body: JSON.stringify({
          jobId,
          label: createLabel,
          clientEmail: createEmail || null,
          expiresAt: createExpiry || null,
          showPhotos: createPhotos,
          showInvoices: createInvoices,
          allowSigning: createSigning,
        }),
      });
      const link = body as PortalLink;
      rememberToken(link);
      setNotice("Lien créé. Copiez-le maintenant : il ne sera plus affiché.");
      await load(jobId);
      if (link.id) setSelectedId(link.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Création impossible.");
    }
  }

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setError("");
    try {
      await requestJson(`/api/construction/client-portal/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          label,
          clientEmail: clientEmail || null,
          expiresAt: expiresAt || null,
          showPhotos,
          showInvoices,
          allowSigning,
        }),
      });
      setNotice("Lien mis à jour.");
      await load(jobId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mise à jour impossible.");
    }
  }

  async function savePhotos() {
    if (!selected) return;
    setError("");
    try {
      await requestJson(`/api/construction/client-portal/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify({ photoIds: photoSelection }),
      });
      setNotice("Photos partagées mises à jour.");
      await load(jobId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enregistrement impossible.");
    }
  }

  async function revokeLink() {
    if (!selected) return;
    if (!window.confirm("Révoquer ce lien ? Le client ne pourra plus l'ouvrir.")) return;
    setError("");
    try {
      await requestJson(`/api/construction/client-portal/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify({ revoke: true }),
      });
      setFreshTokens((current) => {
        const next = { ...current };
        delete next[selected.id];
        return next;
      });
      setNotice("Lien révoqué.");
      await load(jobId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Révocation impossible.");
    }
  }

  async function regenerateLink() {
    if (!selected) return;
    const warning =
      selected.status === "revoked"
        ? "Régénérer réactive le lien et invalide l'ancienne adresse. Continuer ?"
        : "Régénérer le lien ? L'ancienne adresse cessera de fonctionner.";
    if (!window.confirm(warning)) return;
    setError("");
    try {
      const body = await requestJson(`/api/construction/client-portal/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify({ regenerate: true }),
      });
      rememberToken(body as PortalLink);
      setNotice("Nouveau lien généré. Copiez-le maintenant.");
      await load(jobId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Régénération impossible.");
    }
  }

  async function copyLink(linkId: string) {
    const token = freshTokens[linkId];
    const path = token ? portalPagePath(token) : null;
    if (!path) {
      setNotice("Régénérez le lien pour obtenir une nouvelle adresse à copier.");
      return;
    }
    const url = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Lien copié.");
    } catch {
      setNotice(url);
    }
  }


  async function sendByEmail(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setError("");
    setNotice("");
    const token = freshTokens[selected.id];
    if (!token && !sendRegenerate) {
      setError("Confirmez la régénération du lien pour pouvoir l'envoyer.");
      return;
    }
    setSending(true);
    try {
      const body = (await requestJson(
        `/api/construction/client-portal/${encodeURIComponent(selected.id)}/send`,
        {
          method: "POST",
          body: JSON.stringify({
            to: sendTo.trim(),
            message: sendMessage.trim() || null,
            token: token ?? null,
            regenerateIfNeeded: !token && sendRegenerate,
          }),
        }
      )) as {
        delivered?: boolean;
        simulated?: boolean;
        mailto?: string;
        regenerated?: boolean;
        token?: string;
        to?: string;
      };
      if (body.regenerated && body.token) {
        rememberToken({ id: selected.id, token: body.token } as PortalLink);
      }
      if (body.simulated && typeof body.mailto === "string" && body.mailto.startsWith("mailto:")) {
        window.open(body.mailto, "_blank", "noopener,noreferrer");
        setNotice(
          "Envoi simulé (aucun service courriel configuré) : votre logiciel de courriel s'ouvre avec le message."
        );
      } else {
        setNotice(
          `Lien du portail envoyé à ${body.to ?? sendTo.trim()}.${
            body.regenerated ? " Un nouveau lien a été généré : l'ancien ne fonctionne plus." : ""
          }`
        );
      }
      setEmailOpen(false);
      setSendRegenerate(false);
      if (body.regenerated) await load(jobId);
    } catch (err) {
      const failureBody =
        err instanceof Error ? (err as Error & { body?: Record<string, unknown> }).body : undefined;
      if (
        failureBody?.regenerated === true &&
        typeof failureBody.token === "string" &&
        selected
      ) {
        rememberToken({ id: selected.id, token: failureBody.token } as PortalLink);
        setSendRegenerate(false);
        await load(jobId);
      }
      setError(err instanceof Error ? err.message : "Envoi impossible.");
    } finally {
      setSending(false);
    }
  }

  function togglePhoto(id: string) {
    setPhotoSelection((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  }

  const fresh = selected ? freshTokens[selected.id] : undefined;
  const freshPath = fresh ? portalPagePath(fresh) : null;
  const signatures = links.flatMap((link) =>
    link.signatures.map((signature) => ({ ...signature, linkLabel: link.label }))
  );

  if (jobsLoading) return <p className="p-8 text-muted-foreground">Chargement…</p>;
  if (jobsError) return <p className="p-8 text-red-700">{jobsError}</p>;

  return (
    <div>
      <PageHeader
        title="Portail client"
        description="Partagez l'avancement, les photos choisies et les documents à signer. Le jeton n'est affiché qu'une fois."
      />
      {error ? <p className="mb-4 text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="mb-4 text-sm text-emerald-800">{notice}</p> : null}

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Chantier</CardTitle>
        </CardHeader>
        <CardContent>
          <label className="block text-sm">
            Chantier
            <select
              className={fieldClass}
              value={jobId}
              onChange={(event) => chooseJob(event.target.value)}
            >
              <option value="">Choisir un chantier</option>
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.number} · {job.name}
                </option>
              ))}
            </select>
          </label>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Nouveau lien</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void createLink(event)}>
            <LinkFields
              label={createLabel}
              clientEmail={createEmail}
              expiresAt={createExpiry}
              showPhotos={createPhotos}
              showInvoices={createInvoices}
              allowSigning={createSigning}
              onLabel={setCreateLabel}
              onEmail={setCreateEmail}
              onExpiry={setCreateExpiry}
              onPhotos={setCreatePhotos}
              onInvoices={setCreateInvoices}
              onSigning={setCreateSigning}
            />
            <div className="sm:col-span-2">
              <Button type="submit" disabled={!jobId || loading}>
                <Link2 className="h-4 w-4" />
                Générer le lien
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="mb-4 grid gap-3">
        {links.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun lien pour ce chantier.</p>
        ) : (
          links.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => setSelectedId(link.id)}
              className={`rounded-xl border p-3 text-left ${
                link.id === selectedId ? "border-brand-500 bg-brand-50/40" : "border-border bg-card"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {link.label} <span className="text-muted-foreground">{link.tokenHint}</span>
                </p>
                <span className="text-xs uppercase tracking-wide text-muted-foreground">
                  {STATUS_LABEL[link.status] ?? link.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {link.clientEmail || "Sans courriel"} · Vu {formatWhen(link.lastViewedAt)} ·{" "}
                {link.photoIds.length} photo(s) · {link.signatures.length} signature(s)
              </p>
            </button>
          ))
        )}
      </div>

      {selected ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Lien sélectionné</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {freshPath ? (
                <label className="block text-sm">
                  Adresse à copier
                  <Input readOnly value={origin ? `${origin}${freshPath}` : freshPath} />
                </label>
              ) : (
                <p className="text-sm text-muted-foreground">
                  L&apos;adresse complète n&apos;est plus disponible. Régénérez le lien pour la copier.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => void copyLink(selected.id)}>
                  Copier
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={selected.status !== "active"}
                  aria-expanded={emailOpen}
                  onClick={() => setEmailOpen((v) => !v)}
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  Envoyer par email
                </Button>
                {freshPath ? (
                  <ShareLinkMenu
                    url={freshPath}
                    title={`Portail client — ${selected.jobName}`}
                    text={`Voici votre portail client pour le chantier ${selected.jobName} :`}
                  />
                ) : null}
                <Button type="button" variant="outline" onClick={() => void regenerateLink()}>
                  <RefreshCw className="h-4 w-4" />
                  Régénérer
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => void revokeLink()}
                  disabled={selected.status === "revoked"}
                >
                  <ShieldOff className="h-4 w-4" />
                  Révoquer
                </Button>
              </div>
              {emailOpen ? (
                <form
                  className="space-y-3 rounded-lg border border-border bg-muted/30 p-4"
                  onSubmit={(event) => void sendByEmail(event)}
                  aria-label="Envoyer le lien du portail par courriel"
                >
                  <label className="block text-sm">
                    Destinataire
                    <Input
                      type="email"
                      required
                      maxLength={180}
                      autoComplete="email"
                      value={sendTo}
                      onChange={(event) => setSendTo(event.target.value)}
                      placeholder="client@exemple.com"
                    />
                  </label>
                  <label className="block text-sm">
                    Message (optionnel)
                    <textarea
                      className="mt-1 min-h-[88px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                      maxLength={2000}
                      value={sendMessage}
                      onChange={(event) => setSendMessage(event.target.value)}
                      placeholder="Bonjour, voici le lien de votre portail client…"
                    />
                  </label>
                  {!fresh ? (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                      <p>
                        L&apos;adresse complète de ce lien n&apos;est plus disponible (elle n&apos;est
                        affichée qu&apos;à la création). Pour l&apos;envoyer, un nouveau lien sera
                        généré : <strong>l&apos;ancien lien cessera de fonctionner</strong>.
                      </p>
                      <label className="mt-2 flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={sendRegenerate}
                          onChange={(event) => setSendRegenerate(event.target.checked)}
                        />
                        Je confirme : générer un nouveau lien et l&apos;envoyer
                      </label>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={sending || (!fresh && !sendRegenerate)}>
                      <Mail className="h-4 w-4" aria-hidden="true" />
                      {sending ? "Envoi…" : fresh ? "Envoyer" : "Régénérer et envoyer"}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setEmailOpen(false)}>
                      Annuler
                    </Button>
                  </div>
                </form>
              ) : null}
              <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void saveSettings(event)}>
                <LinkFields
                  label={label}
                  clientEmail={clientEmail}
                  expiresAt={expiresAt}
                  showPhotos={showPhotos}
                  showInvoices={showInvoices}
                  allowSigning={allowSigning}
                  onLabel={setLabel}
                  onEmail={setClientEmail}
                  onExpiry={setExpiresAt}
                  onPhotos={setShowPhotos}
                  onInvoices={setShowInvoices}
                  onSigning={setAllowSigning}
                />
                <div className="sm:col-span-2">
                  <Button type="submit" variant="secondary">
                    Enregistrer
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Photos visibles par le client</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-3 text-sm text-muted-foreground">
                Seules les photos cochées sont partagées. Le journal interne n&apos;est pas modifié.
                {showPhotos ? "" : " L'affichage des photos est désactivé sur ce lien."}
              </p>
              {photos.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune photo de journal pour ce chantier.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {photos.map((photo) => {
                    const checked = photoSelection.includes(photo.id);
                    return (
                      <li key={photo.id} className="overflow-hidden rounded-lg border border-border">
                        <label className="block cursor-pointer">
                          <div className="aspect-square bg-slate-100">
                            <DailyLogPhotoImage id={photo.id} caption={photo.caption} fallback="Photo" />
                          </div>
                          <span className="flex items-center gap-2 px-2 py-2 text-xs">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePhoto(photo.id)}
                            />
                            {PHOTO_TAG_LABELS[photo.tag as PhotoTag] ?? "Photo"}
                            {photo.caption ? ` — ${photo.caption}` : ""}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Button type="button" className="mt-3" variant="secondary" onClick={() => void savePhotos()}>
                Enregistrer la sélection
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Journal des signatures</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {signatures.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune signature pour ce chantier.</p>
          ) : (
            signatures.map((signature) => (
              <article key={signature.id} className="rounded-lg border border-border p-3 text-sm">
                <p className="font-medium">
                  {signature.documentNumber || signature.documentType} · {signature.documentTitle}
                </p>
                <p>
                  {signature.signerName} · {signature.signerEmail}
                </p>
                <p className="text-muted-foreground">
                  {formatWhen(signature.signedAt)} · {signature.ipAddress} · {signature.linkLabel}
                </p>
                <p className="text-muted-foreground">Signature tapée : {signature.signatureText}</p>
                {signature.attestation ? (
                  <p className="text-muted-foreground">Attestation : {signature.attestation}</p>
                ) : null}
                <p className="break-all font-mono text-xs">{signature.documentSnapshotHash}</p>
                <p className="text-xs text-muted-foreground">{signature.userAgent}</p>
              </article>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function LinkFields({
  label,
  clientEmail,
  expiresAt,
  showPhotos,
  showInvoices,
  allowSigning,
  onLabel,
  onEmail,
  onExpiry,
  onPhotos,
  onInvoices,
  onSigning,
}: {
  label: string;
  clientEmail: string;
  expiresAt: string;
  showPhotos: boolean;
  showInvoices: boolean;
  allowSigning: boolean;
  onLabel: (value: string) => void;
  onEmail: (value: string) => void;
  onExpiry: (value: string) => void;
  onPhotos: (value: boolean) => void;
  onInvoices: (value: boolean) => void;
  onSigning: (value: boolean) => void;
}) {
  return (
    <>
      <label className="block text-sm">
        Libellé
        <input className={fieldClass} value={label} onChange={(event) => onLabel(event.target.value)} />
      </label>
      <label className="block text-sm">
        Courriel du client
        <input
          type="email"
          className={fieldClass}
          value={clientEmail}
          onChange={(event) => onEmail(event.target.value)}
        />
      </label>
      <label className="block text-sm">
        Expiration (UTC, inclus)
        <input
          type="date"
          className={fieldClass}
          value={expiresAt}
          onChange={(event) => onExpiry(event.target.value)}
        />
      </label>
      <div className="flex flex-col justify-end gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showPhotos} onChange={(event) => onPhotos(event.target.checked)} />
          Montrer les photos
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={showInvoices}
            onChange={(event) => onInvoices(event.target.checked)}
          />
          Montrer les factures
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={allowSigning}
            onChange={(event) => onSigning(event.target.checked)}
          />
          Autoriser la signature
        </label>
      </div>
    </>
  );
}
