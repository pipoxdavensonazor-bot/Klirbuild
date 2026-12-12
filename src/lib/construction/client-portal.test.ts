import { describe, expect, it } from "vitest";
import { hashOpaqueToken } from "@/lib/auth/token-hash";
import {
  changeOrderSnapshotSummary,
  documentSnapshotHash,
  estimateSnapshotSummary,
  generatePortalToken,
  hashPortalToken,
  hashPortalTokenWeb,
  isEstimatePastValidity,
  isInetAddress,
  isPortalLinkOpen,
  parsePortalLinkPatch,
  parseSignRequest,
  portalLinkStatus,
  portalPhotoAccessWhere,
  portalTokenHint,
  publicEstimateLines,
  requestClientIp,
  safeAttestation,
  toPublicJob,
  typedConsentAttestation,
} from "@/lib/construction/client-portal";
import {
  clientPortalAdminHref,
  isPortalToken,
  portalPagePath,
  portalPhotoSrc,
} from "@/lib/construction/client-portal-paths";

const NOW = new Date("2026-06-15T12:00:00.000Z");

describe("jeton du portail client", () => {
  it("génère un jeton base64url de 32 octets et n'en conserve que le hash", async () => {
    const token = generatePortalToken();
    expect(isPortalToken(token)).toBe(true);
    expect(token).toHaveLength(43);
    expect(token).not.toMatch(/[+/=]/);
    const hash = hashPortalToken(token);
    expect(hash).toBe(hashOpaqueToken(token));
    expect(await hashPortalTokenWeb(token)).toBe(hash);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(token);
    expect(portalTokenHint(token)).toBe(`…${token.slice(-4)}`);
    expect(portalPagePath(token)).toBe(`/portal/construction/${token}`);
    expect(generatePortalToken()).not.toBe(token);
  });

  it("rejette un jeton tronqué, expiré au format, ou contenant un séparateur d'URL", () => {
    expect(isPortalToken("")).toBe(false);
    expect(isPortalToken("a".repeat(42))).toBe(false);
    expect(isPortalToken("a".repeat(44))).toBe(false);
    expect(isPortalToken(`${"a".repeat(42)}/`)).toBe(false);
    expect(isPortalToken(`${"a".repeat(42)}+`)).toBe(false);
    expect(portalPagePath("javascript:alert(1)")).toBeNull();
    expect(portalPhotoSrc("javascript:alert(1)", "photoaaaa11111111")).toBeNull();
  });
});

describe("état du lien", () => {
  it("ferme un lien révoqué ou expiré, y compris à l'instant d'expiration", () => {
    expect(portalLinkStatus({ revokedAt: null, expiresAt: null }, NOW)).toBe("active");
    expect(
      portalLinkStatus({ revokedAt: null, expiresAt: new Date("2026-06-16T00:00:00.000Z") }, NOW)
    ).toBe("active");
    expect(isPortalLinkOpen({ revokedAt: null, expiresAt: NOW }, NOW)).toBe(false);
    expect(
      portalLinkStatus({ revokedAt: null, expiresAt: new Date("2026-06-14T00:00:00.000Z") }, NOW)
    ).toBe("expired");
    expect(
      portalLinkStatus(
        { revokedAt: NOW, expiresAt: new Date("2026-06-14T00:00:00.000Z") },
        NOW
      )
    ).toBe("revoked");
  });
});

describe("signature et empreinte", () => {
  const valid = {
    documentType: "estimate",
    documentId: "est_1",
    signerName: "Marie Tremblay",
    signerEmail: "Marie@Example.com",
    signatureText: "Marie Tremblay",
    consent: true,
    expectedSnapshotHash: "ab".repeat(32),
  };

  it("exige le consentement, un courriel et une signature identique au nom", () => {
    expect(parseSignRequest({ ...valid, consent: false }).ok).toBe(false);
    expect(parseSignRequest({ ...valid, consent: "true" }).ok).toBe(false);
    expect(parseSignRequest({ ...valid, signerEmail: "pas-un-courriel" }).ok).toBe(false);
    expect(parseSignRequest({ ...valid, signatureText: "Autre Nom" }).ok).toBe(false);
    expect(parseSignRequest({ ...valid, documentType: "invoice" }).ok).toBe(false);
    expect(parseSignRequest({ ...valid, expectedSnapshotHash: "court" }).ok).toBe(false);
    expect(isEstimatePastValidity("2026-06-14", NOW)).toBe(true);
    expect(isEstimatePastValidity("2026-06-15", NOW)).toBe(false);
    expect(isEstimatePastValidity("2026-06-16", NOW)).toBe(false);
    const parsed = parseSignRequest(valid);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.signerEmail).toBe("marie@example.com");
  });

  it("produit une empreinte SHA-256 stable du total et change si le total change", () => {
    const base = {
      documentType: "estimate" as const,
      documentId: "est_1",
      number: "EST-1",
      title: "Toiture",
      total: "114.98",
      status: "sent",
      summary: estimateSnapshotSummary({
        subtotal: "100.00",
        tps: "5.00",
        tvq: "9.98",
        lines: [],
      }),
    };
    const first = documentSnapshotHash(base);
    const second = documentSnapshotHash(base);
    expect(first).toBe(second);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(documentSnapshotHash({ ...base, total: "115.00" })).not.toBe(first);
    expect(changeOrderSnapshotSummary("Ajout\nligne")).toBe("reason=Ajoutligne");
  });

  it("n'accepte qu'une attestation typée générée par le serveur", () => {
    const at = typedConsentAttestation(NOW);
    expect(at).toBe("v1|typed|consent|2026-06-15T12:00:00.000Z");
    expect(safeAttestation(at)).toBe(at);
    expect(safeAttestation("<img src=x onerror=alert(1)>")).toBeNull();
    expect(safeAttestation("javascript:alert(1)")).toBeNull();
  });

  it("refuse de révoquer et régénérer dans la même requête", () => {
    expect(parsePortalLinkPatch({ revoke: true, regenerate: true }).ok).toBe(false);
    const photos = parsePortalLinkPatch({ photoIds: ["photoaaaa11111111", "../secret"] });
    expect(photos.ok).toBe(false);
  });
});

describe("isolation des données client", () => {
  it("retire les coûts internes et le coût unitaire des lignes", () => {
    const job = toPublicJob({
      number: "CH-1",
      name: "Rénovation",
      clientName: "Tremblay",
      address: "1 rue",
      city: "Montréal",
      province: "QC",
      status: "in_progress",
      progressPct: 40,
      startDate: "2026-04-01",
      endDate: "2026-09-01",
      contractValue: 186000,
      budgetCost: 142000,
      actualCost: 97800,
      holdbackPct: 10,
    });
    expect(job.contractValue).toBe("186000.00");
    expect(job).not.toHaveProperty("budgetCost");
    expect(job).not.toHaveProperty("actualCost");
    expect(job).not.toHaveProperty("holdbackPct");
    expect(JSON.stringify(job)).not.toContain("142000");
    expect(JSON.stringify(job)).not.toContain("97800");

    const lines = publicEstimateLines([
      { description: "Bardeaux", qty: 2, unit: "lot", unitCost: 999, total: 100 },
    ]);
    expect(lines).toEqual([
      { description: "Bardeaux", qty: "2.00", unit: "lot", total: "100.00" },
    ]);
    expect(JSON.stringify(lines)).not.toContain("unitCost");
    expect(JSON.stringify(lines)).not.toContain("999");
  });

  it("construit l'accès photo uniquement pour le lien, le chantier et l'entreprise", () => {
    expect(
      portalPhotoAccessWhere(
        { id: "link_1", companyId: "company_a", jobId: "job_1" },
        "photoaaaa11111111"
      )
    ).toEqual({
      portalLinkId: "link_1",
      photoId: "photoaaaa11111111",
      companyId: "company_a",
      photo: { companyId: "company_a", jobId: "job_1" },
    });
  });

  it("n'accepte comme src qu'un chemin relatif du portail", () => {
    const token = generatePortalToken();
    const src = portalPhotoSrc(token, "photoaaaa11111111");
    expect(src).toBe(`/api/public/construction-portal/${token}/photos/photoaaaa11111111`);
    expect(portalPhotoSrc(token, "../etc/passwd")).toBeNull();
    expect(portalPhotoSrc(token, "https://evil.test/a.png")).toBeNull();
    expect(clientPortalAdminHref("job_1")).toBe("/construction/client-portal?jobId=job_1");
    expect(clientPortalAdminHref("javascript:alert(1)")).toBe("/construction/client-portal");
  });
});

describe("adresse IP d'audit", () => {
  it("garde la première adresse valide et rejette le reste", () => {
    expect(isInetAddress("203.0.113.10")).toBe(true);
    expect(isInetAddress("2001:db8::1")).toBe(true);
    expect(isInetAddress("999.1.1.1")).toBe(false);
    expect(isInetAddress("not an ip")).toBe(false);
    const request = new Request("https://klirline.invalid/sign", {
      headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1", "user-agent": "ok" },
    });
    expect(requestClientIp(request)).toBe("203.0.113.10");
    const junk = new Request("https://klirline.invalid/sign", {
      headers: { "x-forwarded-for": "<script>" },
    });
    expect(requestClientIp(junk)).toBe("unknown");
  });
});
