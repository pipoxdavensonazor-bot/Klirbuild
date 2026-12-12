import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  jobFindFirst: vi.fn(),
  subFindFirst: vi.fn(),
  userFindFirst: vi.fn(),
  itemFindMany: vi.fn(),
  itemFindFirst: vi.fn(),
  itemCreate: vi.fn(),
  itemUpdateMany: vi.fn(),
  itemDeleteMany: vi.fn(),
  safetyFindMany: vi.fn(),
  safetyFindFirst: vi.fn(),
  safetyCreate: vi.fn(),
  safetyUpdateMany: vi.fn(),
  safetyDeleteMany: vi.fn(),
  putUpload: vi.fn(),
  getUpload: vi.fn(),
}));

vi.mock("@/lib/auth/auth-service", () => ({
  hasDatabase: () => true,
}));

vi.mock("@/lib/storage/blobs", () => ({
  putUpload: (...args: unknown[]) => mocks.putUpload(...args),
  getUpload: (...args: unknown[]) => mocks.getUpload(...args),
  uploadsEnabled: () => true,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    constructionJob: {
      findFirst: (...args: unknown[]) => mocks.jobFindFirst(...args),
    },
    constructionSubcontractor: {
      findFirst: (...args: unknown[]) => mocks.subFindFirst(...args),
    },
    user: {
      findFirst: (...args: unknown[]) => mocks.userFindFirst(...args),
    },
    constructionPunchItem: {
      findMany: (...args: unknown[]) => mocks.itemFindMany(...args),
      findFirst: (...args: unknown[]) => mocks.itemFindFirst(...args),
      create: (...args: unknown[]) => mocks.itemCreate(...args),
      updateMany: (...args: unknown[]) => mocks.itemUpdateMany(...args),
      deleteMany: (...args: unknown[]) => mocks.itemDeleteMany(...args),
    },
    constructionSafetyRecord: {
      findMany: (...args: unknown[]) => mocks.safetyFindMany(...args),
      findFirst: (...args: unknown[]) => mocks.safetyFindFirst(...args),
      create: (...args: unknown[]) => mocks.safetyCreate(...args),
      updateMany: (...args: unknown[]) => mocks.safetyUpdateMany(...args),
      deleteMany: (...args: unknown[]) => mocks.safetyDeleteMany(...args),
    },
  },
}));

import {
  attachPunchPhoto,
  createPunchItem,
  createSafetyRecord,
  deletePunchItem,
  listPunchItems,
  readPunchPhoto,
  updatePunchItem,
  updateSafetyRecord,
  type PunchActor,
} from "@/lib/construction/punch-safety-service";

const punchId = "cm5punch0000000000000001";
const safetyId = "cm5safety000000000000001";
const actor: PunchActor = { userId: "user_1", email: "sam@example.com" };
const now = new Date("2026-06-02T15:00:00.000Z");

function jpegBytes() {
  const bytes = new Uint8Array(16);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  return bytes;
}

function punchRow(overrides: Record<string, unknown> = {}) {
  return {
    id: punchId,
    companyId: "co_a",
    jobId: "job_1",
    subcontractorId: null,
    assignedUserId: null,
    title: "Prise manquante",
    description: "",
    location: "Cuisine",
    priority: "medium",
    status: "open",
    dueDate: null,
    resolvedAt: null,
    verifiedAt: null,
    verifiedById: null,
    photoKey: null,
    photoMimeType: null,
    photoFileName: null,
    createdById: "user_1",
    createdAt: new Date("2026-06-01T12:00:00.000Z"),
    updatedAt: new Date("2026-06-01T12:00:00.000Z"),
    job: { number: "CH-1", name: "Plateau", companyId: "co_a" },
    subcontractor: null,
    ...overrides,
  };
}

describe("punch and safety service isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.userFindFirst.mockImplementation(async (args: { where: { id?: string; companyId: string } }) => {
      if (args.where.companyId !== "co_a") return null;
      if (args.where.id && args.where.id !== "user_1") return null;
      return { id: args.where.id ?? "user_1", companyId: "co_a" };
    });
    mocks.jobFindFirst.mockImplementation(async (args: { where: { id: string; companyId: string } }) => {
      if (args.where.companyId !== "co_a" || args.where.id !== "job_1") return null;
      return { id: "job_1", companyId: "co_a", name: "Plateau", number: "CH-1" };
    });
  });

  it("enregistre une déficience dans l'entreprise de la session", async () => {
    mocks.itemCreate.mockImplementation(async (args: { data: Record<string, unknown> }) =>
      punchRow(args.data)
    );
    const result = await createPunchItem("co_a", actor, {
      jobId: "job_1",
      title: "Prise manquante",
      location: "Cuisine",
      companyId: "co_b",
      photoKey: "construction-punch/co_b/evil.jpg",
      status: "open",
    });
    expect(mocks.jobFindFirst).toHaveBeenCalledWith({
      where: { id: "job_1", companyId: "co_a" },
      select: { id: true, companyId: true, name: true, number: true },
    });
    const data = mocks.itemCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.companyId).toBe("co_a");
    expect(data.status).toBe("open");
    expect(data.createdById).toBe("user_1");
    expect(data).not.toHaveProperty("photoKey");
    expect(result).toMatchObject({ item: { id: punchId, title: "Prise manquante", hasPhoto: false } });
  });

  it("refuse un chantier ou un responsable d'une autre entreprise", async () => {
    mocks.jobFindFirst.mockResolvedValueOnce({
      id: "job_1",
      companyId: "co_b",
      name: "Autre",
      number: "CH-9",
    });
    const foreignJob = await createPunchItem("co_a", actor, {
      jobId: "job_1",
      title: "Secret",
    });
    expect(foreignJob).toEqual({ error: "Chantier introuvable." });
    expect(mocks.itemCreate).not.toHaveBeenCalled();

    mocks.jobFindFirst.mockImplementation(async () => ({
      id: "job_1",
      companyId: "co_a",
      name: "Plateau",
      number: "CH-1",
    }));
    const foreignUser = await createPunchItem("co_a", actor, {
      jobId: "job_1",
      title: "Prise",
      assignedUserId: "user_b",
    });
    expect(foreignUser).toEqual({ error: "Responsable introuvable." });
    expect(mocks.itemCreate).not.toHaveBeenCalled();
  });

  it("applique les transitions et horodate résolution puis vérification", async () => {
    mocks.itemUpdateMany.mockResolvedValue({ count: 1 });

    mocks.itemFindFirst.mockResolvedValueOnce(punchRow({ status: "open" }));
    mocks.itemFindFirst.mockResolvedValueOnce(punchRow({ status: "in_progress" }));
    const started = await updatePunchItem("co_a", punchId, { advance: true }, actor, now);
    expect(started).toMatchObject({ item: { status: "in_progress" } });
    expect(mocks.itemUpdateMany).toHaveBeenLastCalledWith({
      where: { id: punchId, companyId: "co_a", status: "open" },
      data: { status: "in_progress" },
    });

    mocks.itemFindFirst.mockResolvedValueOnce(punchRow({ status: "in_progress" }));
    mocks.itemFindFirst.mockResolvedValueOnce(
      punchRow({ status: "resolved", resolvedAt: now })
    );
    const resolved = await updatePunchItem("co_a", punchId, { status: "resolved" }, actor, now);
    expect(resolved).toMatchObject({ item: { status: "resolved" } });
    expect(mocks.itemUpdateMany).toHaveBeenLastCalledWith({
      where: { id: punchId, companyId: "co_a", status: "in_progress" },
      data: { status: "resolved", resolvedAt: now },
    });

    mocks.itemFindFirst.mockResolvedValueOnce(
      punchRow({ status: "resolved", resolvedAt: now })
    );
    mocks.itemFindFirst.mockResolvedValueOnce(
      punchRow({ status: "verified", resolvedAt: now, verifiedAt: now, verifiedById: "user_1" })
    );
    const verified = await updatePunchItem("co_a", punchId, { advance: true }, actor, now);
    expect(verified).toMatchObject({
      item: { status: "verified", verifiedById: "user_1" },
    });
    expect(mocks.itemUpdateMany).toHaveBeenLastCalledWith({
      where: { id: punchId, companyId: "co_a", status: "resolved" },
      data: { status: "verified", verifiedAt: now, verifiedById: "user_1" },
    });
  });

  it("n'écrase pas une transition concurrente", async () => {
    mocks.itemFindFirst.mockResolvedValueOnce(punchRow({ status: "resolved", resolvedAt: now }));
    mocks.itemUpdateMany.mockResolvedValueOnce({ count: 0 });
    const raced = await updatePunchItem("co_a", punchId, { advance: true }, actor, now);
    expect(raced).toEqual({ error: "Cette déficience a déjà changé de statut." });
    expect(mocks.itemUpdateMany).toHaveBeenCalledWith({
      where: { id: punchId, companyId: "co_a", status: "resolved" },
      data: { status: "verified", verifiedAt: now, verifiedById: "user_1" },
    });
    expect(mocks.itemFindFirst).toHaveBeenCalledTimes(1);
  });

  it("ne saute pas d'étape et n'écrit pas hors tenant", async () => {
    mocks.itemFindFirst.mockResolvedValueOnce(punchRow({ status: "open" }));
    const skipped = await updatePunchItem("co_a", punchId, { status: "verified" }, actor, now);
    expect(skipped).toEqual({ error: "Transition de statut invalide." });
    expect(mocks.itemUpdateMany).not.toHaveBeenCalled();

    mocks.itemFindFirst.mockResolvedValueOnce(punchRow({ companyId: "co_b", job: { number: "CH-9", name: "Autre", companyId: "co_b" } }));
    const foreign = await updatePunchItem("co_a", punchId, { title: "Secret" }, actor, now);
    expect(foreign).toEqual({ error: "Déficience introuvable." });
    expect(mocks.itemUpdateMany).not.toHaveBeenCalled();
    expect(mocks.itemFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: punchId, companyId: "co_a" } })
    );
  });

  it("filtre et écarte les lignes d'une autre entreprise", async () => {
    mocks.itemFindMany.mockResolvedValueOnce([]);
    mocks.itemFindMany.mockResolvedValueOnce([
      { companyId: "co_b", status: "open", priority: "critical" },
      { companyId: "co_a", status: "resolved", priority: "critical" },
    ]);
    const listed = await listPunchItems("co_a", {
      jobId: "job_1",
      status: "open",
      priority: "critical",
      subcontractorId: "sub_1",
    });
    expect(listed).toEqual({
      items: [],
      summary: { openCount: 0, criticalCount: 1, readyToVerifyCount: 1 },
    });
    expect(mocks.itemFindMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          companyId: "co_a",
          jobId: "job_1",
          status: "open",
          priority: "critical",
          subcontractorId: "sub_1",
        },
      })
    );
  });

  it("supprime une déficience uniquement dans l'entreprise", async () => {
    mocks.itemDeleteMany.mockResolvedValue({ count: 0 });
    const result = await deletePunchItem("co_a", punchId);
    expect(result).toEqual({ error: "Déficience introuvable." });
    expect(mocks.itemDeleteMany).toHaveBeenCalledWith({
      where: { id: punchId, companyId: "co_a" },
    });
  });

  it("refuse une photo qui n'est pas une image et une clé hors préfixe", async () => {
    const html = await attachPunchPhoto("co_a", punchId, {
      bytes: new TextEncoder().encode("<html><script>alert(1)</script></html>"),
      fileName: "photo.jpg",
    });
    expect(html).toEqual({ error: "Format accepté : JPEG, PNG, WebP ou GIF." });
    expect(mocks.putUpload).not.toHaveBeenCalled();
    expect(mocks.itemFindFirst).not.toHaveBeenCalled();

    mocks.itemFindFirst.mockResolvedValueOnce({ id: punchId, companyId: "co_b" });
    const foreign = await attachPunchPhoto("co_a", punchId, { bytes: jpegBytes(), fileName: "a.jpg" });
    expect(foreign).toEqual({ error: "Photo introuvable." });
    expect(mocks.putUpload).not.toHaveBeenCalled();

    const key = "construction-punch/co_a/abc123.jpg";
    mocks.itemFindFirst.mockResolvedValueOnce({ id: punchId, companyId: "co_a" });
    mocks.itemUpdateMany.mockResolvedValueOnce({ count: 1 });
    mocks.itemFindFirst.mockResolvedValueOnce(
      punchRow({
        photoKey: key,
        photoMimeType: "image/jpeg",
        photoFileName: "mur.jpg",
      })
    );
    const saved = await attachPunchPhoto("co_a", punchId, { bytes: jpegBytes(), fileName: "mur.jpg" });
    expect(mocks.putUpload.mock.calls[0][0]).toMatch(/^construction-punch\/co_a\/[a-z0-9]+\.jpg$/);
    expect(mocks.itemUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: punchId, companyId: "co_a" },
        data: expect.objectContaining({ photoMimeType: "image/jpeg", photoFileName: "mur.jpg" }),
      })
    );
    expect(saved).toMatchObject({ item: { hasPhoto: true, photoFileName: "mur.jpg" } });
    expect(JSON.stringify(saved)).not.toContain("photoKey");
    expect(JSON.stringify(saved)).not.toContain(key);

    mocks.itemFindFirst.mockResolvedValueOnce({
      photoKey: "https://evil.example/secret.jpg",
      photoMimeType: "image/jpeg",
      companyId: "co_a",
    });
    const leaked = await readPunchPhoto("co_a", punchId);
    expect(leaked).toEqual({ error: "Photo introuvable." });
    expect(mocks.getUpload).not.toHaveBeenCalled();

    mocks.itemFindFirst.mockResolvedValueOnce({
      photoKey: "construction-punch/co_b/abc123.jpg",
      photoMimeType: "image/jpeg",
      companyId: "co_b",
    });
    const other = await readPunchPhoto("co_a", punchId);
    expect(other).toEqual({ error: "Photo introuvable." });
    expect(mocks.getUpload).not.toHaveBeenCalled();
  });

  it("isole les registres SST par chantier de l'entreprise", async () => {
    const missingSummary = await createSafetyRecord("co_a", actor, {
      jobId: "job_1",
      type: "incident",
      recordDate: "2026-06-02",
      title: "Chute",
      summary: "",
    });
    expect(missingSummary).toEqual({ error: "Le résumé de l'incident est requis." });
    expect(mocks.safetyCreate).not.toHaveBeenCalled();

    mocks.jobFindFirst.mockResolvedValueOnce({
      id: "job_9",
      companyId: "co_b",
      name: "Autre",
      number: "CH-9",
    });
    const foreign = await createSafetyRecord("co_a", actor, {
      jobId: "job_9",
      type: "inspection",
      recordDate: "2026-06-02",
      title: "Tournée",
    });
    expect(foreign).toEqual({ error: "Chantier introuvable." });
    expect(mocks.safetyCreate).not.toHaveBeenCalled();

    mocks.safetyFindFirst.mockResolvedValueOnce({
      id: safetyId,
      companyId: "co_a",
      jobId: "job_1",
      type: "inspection",
      recordDate: new Date("2026-06-02T00:00:00.000Z"),
      title: "Tournée",
      summary: "",
      severity: null,
      participantsCount: null,
      checklistJson: null,
      correctiveActions: "",
      status: "open",
      createdById: "user_1",
      createdAt: now,
      updatedAt: now,
      job: { number: "CH-1", name: "Plateau", companyId: "co_a" },
    });
    const becameIncident = await updateSafetyRecord("co_a", safetyId, { type: "incident" });
    expect(becameIncident).toEqual({ error: "Le résumé de l'incident est requis." });
    expect(mocks.safetyUpdateMany).not.toHaveBeenCalled();
  });
});
