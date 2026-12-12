import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  linkFindUnique,
  linkFindFirst,
  linkFindMany,
  linkCreate,
  linkUpdateMany,
  portalPhotoFindMany,
  portalPhotoFindFirst,
  portalPhotoDeleteMany,
  portalPhotoCreateMany,
  dailyPhotoFindMany,
  signatureFindFirst,
  signatureFindMany,
  signatureCreate,
  estimateFindFirst,
  estimateFindMany,
  estimateUpdateMany,
  changeFindMany,
  invoiceFindMany,
  jobFindFirst,
  companyFindFirst,
  userFindFirst,
  poFindMany,
  expenseFindMany,
  vendorFindMany,
  readPhoto,
  prismaClient,
} = vi.hoisted(() => {
  const linkFindUnique = vi.fn();
  const linkFindFirst = vi.fn();
  const linkFindMany = vi.fn();
  const linkCreate = vi.fn();
  const linkUpdateMany = vi.fn();
  const portalPhotoFindMany = vi.fn();
  const portalPhotoFindFirst = vi.fn();
  const portalPhotoDeleteMany = vi.fn();
  const portalPhotoCreateMany = vi.fn();
  const dailyPhotoFindMany = vi.fn();
  const signatureFindFirst = vi.fn();
  const signatureFindMany = vi.fn();
  const signatureCreate = vi.fn();
  const estimateFindFirst = vi.fn();
  const estimateFindMany = vi.fn();
  const estimateUpdateMany = vi.fn();
  const changeFindFirst = vi.fn();
  const changeFindMany = vi.fn();
  const changeUpdateMany = vi.fn();
  const invoiceFindMany = vi.fn();
  const jobFindFirst = vi.fn();
  const companyFindFirst = vi.fn();
  const userFindFirst = vi.fn();
  const poFindMany = vi.fn();
  const expenseFindMany = vi.fn();
  const vendorFindMany = vi.fn();
  const readPhoto = vi.fn();
  const prismaClient = {
    constructionClientPortalLink: {
      findUnique: (...args: unknown[]) => linkFindUnique(...args),
      findFirst: (...args: unknown[]) => linkFindFirst(...args),
      findMany: (...args: unknown[]) => linkFindMany(...args),
      create: (...args: unknown[]) => linkCreate(...args),
      updateMany: (...args: unknown[]) => linkUpdateMany(...args),
    },
    constructionClientPortalPhoto: {
      findMany: (...args: unknown[]) => portalPhotoFindMany(...args),
      findFirst: (...args: unknown[]) => portalPhotoFindFirst(...args),
      deleteMany: (...args: unknown[]) => portalPhotoDeleteMany(...args),
      createMany: (...args: unknown[]) => portalPhotoCreateMany(...args),
    },
    constructionDailyLogPhoto: {
      findMany: (...args: unknown[]) => dailyPhotoFindMany(...args),
    },
    constructionClientSignature: {
      findFirst: (...args: unknown[]) => signatureFindFirst(...args),
      findMany: (...args: unknown[]) => signatureFindMany(...args),
      create: (...args: unknown[]) => signatureCreate(...args),
    },
    constructionEstimate: {
      findFirst: (...args: unknown[]) => estimateFindFirst(...args),
      findMany: (...args: unknown[]) => estimateFindMany(...args),
      updateMany: (...args: unknown[]) => estimateUpdateMany(...args),
    },
    constructionChangeOrder: {
      findFirst: (...args: unknown[]) => changeFindFirst(...args),
      findMany: (...args: unknown[]) => changeFindMany(...args),
      updateMany: (...args: unknown[]) => changeUpdateMany(...args),
    },
    constructionProgressInvoice: {
      findMany: (...args: unknown[]) => invoiceFindMany(...args),
    },
    constructionJob: {
      findFirst: (...args: unknown[]) => jobFindFirst(...args),
    },
    constructionPurchaseOrder: {
      findMany: (...args: unknown[]) => poFindMany(...args),
    },
    constructionJobExpense: {
      findMany: (...args: unknown[]) => expenseFindMany(...args),
    },
    constructionVendor: {
      findMany: (...args: unknown[]) => vendorFindMany(...args),
    },
    company: {
      findFirst: (...args: unknown[]) => companyFindFirst(...args),
    },
    user: {
      findFirst: (...args: unknown[]) => userFindFirst(...args),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(prismaClient),
  };
  return {
    linkFindUnique,
    linkFindFirst,
    linkFindMany,
    linkCreate,
    linkUpdateMany,
    portalPhotoFindMany,
    portalPhotoFindFirst,
    portalPhotoDeleteMany,
    portalPhotoCreateMany,
    dailyPhotoFindMany,
    signatureFindFirst,
    signatureFindMany,
    signatureCreate,
    estimateFindFirst,
    estimateFindMany,
    estimateUpdateMany,
    changeFindMany,
    invoiceFindMany,
    jobFindFirst,
    companyFindFirst,
    userFindFirst,
    poFindMany,
    expenseFindMany,
    vendorFindMany,
    readPhoto,
    prismaClient,
  };
});

vi.mock("@/lib/db", () => ({ prisma: prismaClient }));
vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
vi.mock("@/lib/construction/daily-log-service", () => ({
  readDailyLogPhoto: (...args: unknown[]) => readPhoto(...args),
}));

import {
  documentSnapshotHash,
  estimateSnapshotSummary,
  hashPortalToken,
  portalPhotoAccessWhere,
} from "@/lib/construction/client-portal";
import {
  publicPortalPhotoResponse,
  publicPortalResponse,
} from "@/lib/construction/client-portal-http";
import { generatePortalToken } from "@/lib/construction/client-portal";
import {
  createPortalLink,
  getPublicPortal,
  listPortalLinks,
  readPublicPortalPhoto,
  signPortalDocument,
  updatePortalLink,
} from "@/lib/construction/client-portal-service";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const LINK = "clink00000000000000000001";
const PHOTO = "photoaaaa11111111";
const OTHER_PHOTO = "photobbbb22222222";

function graph(overrides: Record<string, unknown> = {}) {
  return {
    id: LINK,
    companyId: "company_a",
    jobId: "job_1",
    tokenHint: "…abcd",
    label: "Portail client",
    clientEmail: null,
    expiresAt: null,
    revokedAt: null,
    showPhotos: true,
    showInvoices: true,
    allowSigning: true,
    lastViewedAt: null,
    createdAt: NOW,
    job: { number: "CH-1", name: "Rénovation", companyId: "company_a" },
    photos: [],
    signatures: [],
    ...overrides,
  };
}

function openRow(token: string, overrides: Record<string, unknown> = {}) {
  return {
    id: LINK,
    companyId: "company_a",
    jobId: "job_1",
    tokenHash: hashPortalToken(token),
    showPhotos: true,
    showInvoices: true,
    allowSigning: true,
    revokedAt: null,
    expiresAt: null,
    ...overrides,
  };
}

const estimateHash = documentSnapshotHash({
  documentType: "estimate",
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
});

const signRequest = {
  documentType: "estimate" as const,
  documentId: "est_1",
  signerName: "Marie Tremblay",
  signerEmail: "marie@example.com",
  signatureText: "Marie Tremblay",
  expectedSnapshotHash: estimateHash,
};

describe("portail client — persistance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    linkFindMany.mockResolvedValue([]);
    estimateFindMany.mockResolvedValue([]);
    changeFindMany.mockResolvedValue([]);
    signatureFindMany.mockResolvedValue([]);
    invoiceFindMany.mockResolvedValue([]);
    portalPhotoFindMany.mockResolvedValue([]);
    linkUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("enregistre le hash du jeton, pas le jeton, et reste dans l'entreprise", async () => {
    jobFindFirst.mockResolvedValue({ id: "job_1", companyId: "company_a" });
    userFindFirst.mockResolvedValue({ id: "user_1", companyId: "company_a" });
    linkCreate.mockResolvedValue({ id: LINK, companyId: "company_a" });
    linkFindFirst.mockResolvedValue(graph());

    const result = await createPortalLink(
      "company_a",
      "sam@example.com",
      {
        jobId: "job_1",
        label: "Portail client",
        clientEmail: "client@example.com",
        expiresAt: null,
        showPhotos: true,
        showInvoices: true,
        allowSigning: true,
      },
      NOW
    );
    expect("token" in result).toBe(true);
    if (!("token" in result)) return;
    const stored = linkCreate.mock.calls[0]?.[0].data;
    expect(stored.companyId).toBe("company_a");
    expect(stored.jobId).toBe("job_1");
    expect(stored.token).toBeUndefined();
    expect(stored.tokenHash).toBe(hashPortalToken(result.token));
    expect(stored.tokenHash).not.toBe(result.token);
    expect(jobFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "job_1", companyId: "company_a" } })
    );
    expect(userFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "sam@example.com", companyId: "company_a" },
      })
    );
  });

  it("liste uniquement les liens de l'entreprise et du chantier", async () => {
    await listPortalLinks("company_a", "job_1", NOW);
    expect(linkFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: "company_a", jobId: "job_1" } })
    );
  });

  it("refuse la mise à jour d'un lien d'une autre entreprise", async () => {
    linkFindFirst.mockResolvedValue(null);
    const result = await updatePortalLink("company_a", LINK, { label: "Autre" }, NOW);
    expect(result).toMatchObject({ code: "NOT_FOUND" });
    expect(linkFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: LINK, companyId: "company_a" } })
    );
    expect(linkUpdateMany).not.toHaveBeenCalled();
  });

  it("n'attache pas une photo hors du chantier", async () => {
    linkFindFirst.mockResolvedValue({ id: LINK, companyId: "company_a", jobId: "job_1" });
    dailyPhotoFindMany.mockResolvedValue([
      { id: PHOTO, companyId: "company_a", jobId: "job_1" },
    ]);
    const result = await updatePortalLink(
      "company_a",
      LINK,
      { photoIds: [PHOTO, OTHER_PHOTO] },
      NOW
    );
    expect(result).toMatchObject({ code: "VALIDATION" });
    expect(dailyPhotoFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: "company_a", jobId: "job_1", id: { in: [PHOTO, OTHER_PHOTO] } },
      })
    );
    expect(portalPhotoDeleteMany).not.toHaveBeenCalled();
    expect(portalPhotoCreateMany).not.toHaveBeenCalled();
  });
});

describe("portail public — jeton, expiration, photos et locataire", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    estimateFindMany.mockResolvedValue([]);
    changeFindMany.mockResolvedValue([]);
    signatureFindMany.mockResolvedValue([]);
    invoiceFindMany.mockResolvedValue([]);
    portalPhotoFindMany.mockResolvedValue([]);
    linkUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("ne consulte pas la base pour un jeton mal formé", async () => {
    const result = await getPublicPortal("trop-court", NOW);
    expect(result).toMatchObject({ code: "NOT_FOUND" });
    expect(linkFindUnique).not.toHaveBeenCalled();

    const response = await publicPortalResponse("invalid-token-test");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Lien introuvable.", code: "NOT_FOUND" });
    expect(linkFindUnique).not.toHaveBeenCalled();
  });

  it("répond 404 pour un jeton valide inconnu, sans fuite si la base échoue", async () => {
    const token = "a".repeat(43);
    linkFindUnique.mockResolvedValue(null);
    const missing = await publicPortalResponse(token);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Lien introuvable.", code: "NOT_FOUND" });
    expect(linkFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tokenHash: hashPortalToken(token) },
      })
    );

    const photo = await publicPortalPhotoResponse(token, "clx0abc123def456");
    expect(photo.status).toBe(404);
    expect(await photo.json()).toEqual({ error: "Lien introuvable.", code: "NOT_FOUND" });

    const secret = "postgres://user:secret-pass@db.internal:5432/app";
    linkFindUnique.mockRejectedValue(
      Object.assign(new Error(`connect failed ${secret}`), {
        name: "PrismaClientInitializationError",
      })
    );
    const down = await publicPortalResponse(token);
    expect(down.status).toBe(503);
    const body = await down.json();
    expect(body).toEqual({
      error: "Portail temporairement indisponible.",
      code: "UNAVAILABLE",
    });
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(JSON.stringify(body)).not.toContain("Prisma");
  });

  it("refuse un lien révoqué ou expiré sans charger le chantier", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token, { revokedAt: NOW }));
    const revoked = await getPublicPortal(token, NOW);
    expect(revoked).toEqual({ error: "Lien introuvable.", code: "NOT_FOUND" });

    linkFindUnique.mockResolvedValue(openRow(token, { revokedAt: null, expiresAt: NOW }));
    const expired = await getPublicPortal(token, NOW);
    expect(expired).toEqual({ error: "Lien introuvable.", code: "NOT_FOUND" });
    expect(jobFindFirst).not.toHaveBeenCalled();
    expect(estimateFindMany).not.toHaveBeenCalled();
    expect(poFindMany).not.toHaveBeenCalled();
  });

  it("ne renvoie que le chantier du lien, sans coûts ni photos non choisies", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token, { showPhotos: true, showInvoices: true }));
    companyFindFirst.mockResolvedValue({ id: "company_a", name: "Bâti Nord" });
    jobFindFirst.mockResolvedValue({
      id: "job_1",
      companyId: "company_a",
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
      contractValue: "1000.00",
    });
    estimateFindMany.mockResolvedValue([
      {
        id: "est_1",
        companyId: "company_a",
        jobId: "job_1",
        number: "EST-1",
        title: "Toiture",
        status: "sent",
        subtotal: "100.00",
        tps: "5.00",
        tvq: "9.98",
        total: "114.98",
        validUntil: "2026-07-01",
        linesJson: [{ description: "Bardeaux", qty: 1, unit: "lot", unitCost: 999, total: 100 }],
      },
    ]);
    portalPhotoFindMany.mockResolvedValue([
      {
        photoId: PHOTO,
        companyId: "company_a",
        photo: {
          id: PHOTO,
          companyId: "company_a",
          jobId: "job_1",
          tag: "progress",
          caption: "Façade",
          capturedAt: NOW,
        },
      },
      {
        photoId: OTHER_PHOTO,
        companyId: "company_b",
        photo: {
          id: OTHER_PHOTO,
          companyId: "company_b",
          jobId: "job_9",
          tag: "progress",
          caption: "Secret",
          capturedAt: NOW,
        },
      },
    ]);

    const result = await getPublicPortal(token, NOW);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.company.name).toBe("Bâti Nord");
    expect(result.job.name).toBe("Rénovation");
    expect(result.estimates[0]?.lines[0]).toEqual({
      description: "Bardeaux",
      qty: "1.00",
      unit: "lot",
      total: "100.00",
    });
    expect(result.estimates[0]?.canSign).toBe(true);
    expect(result.estimates[0]?.documentSnapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.changeOrders).toEqual([]);
    expect(result.photos?.map((photo) => photo.id)).toEqual([PHOTO]);
    expect(JSON.stringify(result)).not.toContain("999");
    expect(JSON.stringify(result)).not.toContain("Secret");
    expect(JSON.stringify(result)).not.toContain("company_b");

    const jobSelect = jobFindFirst.mock.calls[0]?.[0].select;
    expect(jobSelect.budgetCost).toBeUndefined();
    expect(jobSelect.actualCost).toBeUndefined();
    expect(jobSelect.holdbackPct).toBeUndefined();
    expect(jobFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "job_1", companyId: "company_a" } })
    );
    expect(estimateFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: "company_a",
          jobId: "job_1",
          status: { in: ["sent", "accepted", "rejected", "expired"] },
        },
      })
    );
    expect(poFindMany).not.toHaveBeenCalled();
    expect(expenseFindMany).not.toHaveBeenCalled();
    expect(vendorFindMany).not.toHaveBeenCalled();
    expect(linkUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: "company_a", id: LINK }),
        data: { lastViewedAt: NOW },
      })
    );
  });

  it("ne charge pas les photos quand le lien les masque", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token, { showPhotos: false, showInvoices: false }));
    companyFindFirst.mockResolvedValue({ id: "company_a", name: "Bâti Nord" });
    jobFindFirst.mockResolvedValue({
      id: "job_1",
      companyId: "company_a",
      number: "CH-1",
      name: "Rénovation",
      clientName: "Tremblay",
      address: "1 rue",
      city: "Montréal",
      province: "QC",
      status: "in_progress",
      progressPct: 10,
      startDate: "2026-04-01",
      endDate: null,
      contractValue: "1000.00",
    });
    const result = await getPublicPortal(token, NOW);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.photos).toBeNull();
    expect(result.invoices).toBeNull();

    estimateFindMany.mockResolvedValue([
      {
        id: "est_old",
        companyId: "company_a",
        jobId: "job_1",
        number: "EST-OLD",
        title: "Expiré",
        status: "sent",
        subtotal: "10.00",
        tps: "0.50",
        tvq: "1.00",
        total: "11.50",
        validUntil: "2026-06-01",
        linesJson: [],
      },
    ]);
    const expiredView = await getPublicPortal(token, NOW);
    expect("error" in expiredView).toBe(false);
    if ("error" in expiredView) return;
    expect(expiredView.estimates[0]?.canSign).toBe(false);
    expect(expiredView.estimates[0]?.validUntil).toBe("2026-06-01");
    expect(expiredView.estimates[0]?.documentSnapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(portalPhotoFindMany).not.toHaveBeenCalled();
    expect(invoiceFindMany).not.toHaveBeenCalled();
  });

  it("sert une photo seulement si elle est reliée à ce lien", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token, { showPhotos: false }));
    const hidden = await readPublicPortalPhoto(token, PHOTO, NOW);
    expect(hidden).toMatchObject({ code: "NOT_FOUND" });
    expect(portalPhotoFindFirst).not.toHaveBeenCalled();
    expect(readPhoto).not.toHaveBeenCalled();

    linkFindUnique.mockResolvedValue(openRow(token));
    portalPhotoFindFirst.mockResolvedValue(null);
    const missing = await readPublicPortalPhoto(token, PHOTO, NOW);
    expect(missing).toMatchObject({ code: "NOT_FOUND" });
    expect(portalPhotoFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: portalPhotoAccessWhere(
          { id: LINK, companyId: "company_a", jobId: "job_1" },
          PHOTO
        ),
      })
    );
    expect(readPhoto).not.toHaveBeenCalled();

    portalPhotoFindFirst.mockResolvedValue({
      id: "share_1",
      companyId: "company_a",
      photoId: PHOTO,
    });
    readPhoto.mockResolvedValue({
      data: new ArrayBuffer(16),
      storageKey: "construction/company_a/photo.png",
      contentType: "image/png",
    });
    const found = await readPublicPortalPhoto(token, PHOTO, NOW);
    expect("data" in found).toBe(true);
    expect(readPhoto).toHaveBeenCalledWith("company_a", PHOTO);
  });
});

describe("signature électronique", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("signe une fois, enregistre l'audit et empêche un second signe", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token));
    linkFindFirst.mockResolvedValue({
      id: LINK,
      companyId: "company_a",
      jobId: "job_1",
      allowSigning: true,
      revokedAt: null,
      expiresAt: null,
    });
    signatureFindFirst.mockResolvedValueOnce(null);
    estimateFindFirst.mockResolvedValue({
      id: "est_1",
      companyId: "company_a",
      jobId: "job_1",
      number: "EST-1",
      title: "Toiture",
      status: "sent",
      subtotal: new Prisma.Decimal("100.00"),
      tps: new Prisma.Decimal("5.00"),
      tvq: new Prisma.Decimal("9.98"),
      total: new Prisma.Decimal("114.98"),
      linesJson: [],
    });
    estimateUpdateMany.mockResolvedValue({ count: 1 });
    signatureCreate.mockImplementation(async (args: { data: { documentSnapshotHash: string; signedAt: Date } }) => ({
      documentSnapshotHash: args.data.documentSnapshotHash,
      signedAt: args.data.signedAt,
    }));

    const first = await signPortalDocument(
      token,
      signRequest,
      { ipAddress: "203.0.113.10", userAgent: "Client/1" },
      NOW
    );
    expect("documentSnapshotHash" in first).toBe(true);
    if (!("documentSnapshotHash" in first)) return;
    const expected = documentSnapshotHash({
      documentType: "estimate",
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
    });
    expect(first.documentSnapshotHash).toBe(expected);
    expect(first.status).toBe("accepted");
    expect(estimateUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "est_1",
          companyId: "company_a",
          jobId: "job_1",
          status: "sent",
        }),
        data: { status: "accepted" },
      })
    );
    const stored = signatureCreate.mock.calls[0]?.[0].data;
    expect(stored.signatureData).toBe("v1|typed|consent|2026-06-15T12:00:00.000Z");
    expect(stored.ipAddress).toBe("203.0.113.10");
    expect(stored.signerEmail).toBe("marie@example.com");

    signatureFindFirst.mockResolvedValue({ id: "sig_existing" });
    estimateUpdateMany.mockClear();
    signatureCreate.mockClear();
    const second = await signPortalDocument(
      token,
      signRequest,
      { ipAddress: "203.0.113.10", userAgent: "Client/1" },
      NOW
    );
    expect(second).toEqual({ error: "Ce document est déjà signé.", code: "CONFLICT" });
    expect(estimateUpdateMany).not.toHaveBeenCalled();
    expect(signatureCreate).not.toHaveBeenCalled();
  });

  it("n'écrit pas la signature si le statut a déjà changé", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token));
    linkFindFirst.mockResolvedValue({
      id: LINK,
      companyId: "company_a",
      jobId: "job_1",
      allowSigning: true,
      revokedAt: null,
      expiresAt: null,
    });
    signatureFindFirst.mockResolvedValue(null);
    estimateFindFirst.mockResolvedValue({
      id: "est_1",
      companyId: "company_a",
      jobId: "job_1",
      number: "EST-1",
      title: "Toiture",
      status: "sent",
      subtotal: "100.00",
      tps: "5.00",
      tvq: "9.98",
      total: "114.98",
      linesJson: [],
    });
    estimateUpdateMany.mockResolvedValue({ count: 0 });
    const result = await signPortalDocument(
      token,
      signRequest,
      { ipAddress: "not-an-ip", userAgent: "Client/1" },
      NOW
    );
    expect(result).toEqual({ error: "Ce document est déjà signé.", code: "CONFLICT" });
    expect(signatureCreate).not.toHaveBeenCalled();
  });

  it("refuse de signer quand le lien n'autorise pas la signature", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token, { allowSigning: false }));
    const result = await signPortalDocument(
      token,
      signRequest,
      { ipAddress: "203.0.113.10", userAgent: "Client/1" },
      NOW
    );
    expect(result).toMatchObject({ code: "FORBIDDEN" });
    expect(estimateFindFirst).not.toHaveBeenCalled();
    expect(signatureCreate).not.toHaveBeenCalled();
  });

  it("refuse un estimé dont la date de validité est passée", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token));
    linkFindFirst.mockResolvedValue({
      id: LINK,
      companyId: "company_a",
      jobId: "job_1",
      allowSigning: true,
      revokedAt: null,
      expiresAt: null,
    });
    signatureFindFirst.mockResolvedValue(null);
    estimateFindFirst.mockResolvedValue({
      id: "est_1",
      companyId: "company_a",
      jobId: "job_1",
      number: "EST-1",
      title: "Toiture",
      status: "sent",
      subtotal: "100.00",
      tps: "5.00",
      tvq: "9.98",
      total: "114.98",
      validUntil: "2026-06-14",
      linesJson: [],
    });
    const result = await signPortalDocument(
      token,
      signRequest,
      { ipAddress: "203.0.113.10", userAgent: "Client/1" },
      NOW
    );
    expect(result).toEqual({
      error: "Cet estimé est expiré et ne peut plus être signé.",
      code: "CONFLICT",
    });
    expect(estimateUpdateMany).not.toHaveBeenCalled();
    expect(signatureCreate).not.toHaveBeenCalled();
  });

  it("refuse la signature si l'empreinte ne correspond plus au document", async () => {
    const token = generatePortalToken();
    linkFindUnique.mockResolvedValue(openRow(token));
    linkFindFirst.mockResolvedValue({
      id: LINK,
      companyId: "company_a",
      jobId: "job_1",
      allowSigning: true,
      revokedAt: null,
      expiresAt: null,
    });
    signatureFindFirst.mockResolvedValue(null);
    estimateFindFirst.mockResolvedValue({
      id: "est_1",
      companyId: "company_a",
      jobId: "job_1",
      number: "EST-1",
      title: "Toiture révisée",
      status: "sent",
      subtotal: "100.00",
      tps: "5.00",
      tvq: "9.98",
      total: "200.00",
      validUntil: "2026-07-01",
      linesJson: [],
    });
    const result = await signPortalDocument(
      token,
      signRequest,
      { ipAddress: "203.0.113.10", userAgent: "Client/1" },
      NOW
    );
    expect(result).toEqual({
      error: "Ce document a été modifié. Actualisez le portail avant de signer.",
      code: "CONFLICT",
    });
    expect(estimateUpdateMany).not.toHaveBeenCalled();
    expect(signatureCreate).not.toHaveBeenCalled();
  });
});
