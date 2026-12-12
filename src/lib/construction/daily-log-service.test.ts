import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  jobFindFirst: vi.fn(),
  userFindFirst: vi.fn(),
  logFindMany: vi.fn(),
  logFindFirst: vi.fn(),
  logCreate: vi.fn(),
  logUpdateMany: vi.fn(),
  logDeleteMany: vi.fn(),
  photoFindMany: vi.fn(),
  photoFindFirst: vi.fn(),
  photoCreate: vi.fn(),
  photoUpdateMany: vi.fn(),
  photoDeleteMany: vi.fn(),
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
    user: {
      findFirst: (...args: unknown[]) => mocks.userFindFirst(...args),
    },
    constructionDailyLog: {
      findMany: (...args: unknown[]) => mocks.logFindMany(...args),
      findFirst: (...args: unknown[]) => mocks.logFindFirst(...args),
      create: (...args: unknown[]) => mocks.logCreate(...args),
      updateMany: (...args: unknown[]) => mocks.logUpdateMany(...args),
      deleteMany: (...args: unknown[]) => mocks.logDeleteMany(...args),
    },
    constructionDailyLogPhoto: {
      findMany: (...args: unknown[]) => mocks.photoFindMany(...args),
      findFirst: (...args: unknown[]) => mocks.photoFindFirst(...args),
      create: (...args: unknown[]) => mocks.photoCreate(...args),
      updateMany: (...args: unknown[]) => mocks.photoUpdateMany(...args),
      deleteMany: (...args: unknown[]) => mocks.photoDeleteMany(...args),
    },
  },
}));

import {
  attachDailyLogPhoto,
  createDailyLog,
  deleteDailyLog,
  deleteDailyLogPhoto,
  listDailyLogs,
  readDailyLogPhoto,
  updateDailyLog,
} from "@/lib/construction/daily-log-service";

const author = {
  userId: "user_1",
  name: "Sam Chen",
  email: "sam@example.com",
};

const logId = "cm5log000000000000000001";
const photoId = "cm5photo0000000000000001";

function jpegBytes() {
  const bytes = new Uint8Array(16);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  return bytes;
}

describe("daily log service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("crée un journal seulement pour un chantier de la même entreprise", async () => {
    mocks.jobFindFirst.mockResolvedValue({
      id: "job_1",
      companyId: "co_a",
      name: "Plateau",
      number: "CH-1",
    });
    mocks.userFindFirst.mockResolvedValue({ id: "user_1" });
    mocks.logCreate.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
      ...args.data,
      id: logId,
      createdAt: new Date("2026-06-01T12:00:00.000Z"),
      updatedAt: new Date("2026-06-01T12:00:00.000Z"),
      job: { number: "CH-1", name: "Plateau", companyId: "co_a" },
      photos: [],
    }));

    const result = await createDailyLog("co_a", author, {
      jobId: "job_1",
      logDate: "2026-06-01",
      weather: "rain",
      crewCount: 2,
      workCompleted: "Toiture",
      status: "submitted",
      companyId: "co_b",
      authorEmail: "evil@example.com",
    });

    expect(mocks.jobFindFirst).toHaveBeenCalledWith({
      where: { id: "job_1", companyId: "co_a" },
      select: { id: true, companyId: true, name: true, number: true },
    });
    expect(mocks.userFindFirst).toHaveBeenCalledWith({
      where: { id: "user_1", companyId: "co_a" },
      select: { id: true },
    });
    expect(mocks.logCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companyId: "co_a",
          jobId: "job_1",
          authorEmail: "sam@example.com",
          authorUserId: "user_1",
          status: "submitted",
        }),
      })
    );
    expect(result).toMatchObject({
      log: { id: logId, jobName: "Plateau", workCompleted: "Toiture" },
    });
  });

  it("refuse un chantier d'une autre entreprise", async () => {
    mocks.jobFindFirst.mockResolvedValue({
      id: "job_other",
      companyId: "co_b",
      name: "Autre",
      number: "CH-9",
    });
    const result = await createDailyLog("co_a", author, {
      jobId: "job_other",
      logDate: "2026-06-01",
      weather: "cloudy",
      workCompleted: "Rien",
    });
    expect(result).toEqual({ error: "Chantier introuvable." });
    expect(mocks.logCreate).not.toHaveBeenCalled();
  });

  it("applique les filtres et écarte une ligne hors tenant", async () => {
    mocks.logFindMany.mockResolvedValueOnce([]);
    const filtered = await listDailyLogs("co_a", {
      jobId: "job_1",
      status: "submitted",
      from: "2026-04-01",
      to: "2026-04-30",
    });
    expect(filtered).toEqual({ logs: [] });
    expect(mocks.logFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: "co_a",
          jobId: "job_1",
          status: "submitted",
          logDate: { gte: "2026-04-01", lte: "2026-04-30" },
        },
      })
    );

    mocks.logFindMany.mockResolvedValueOnce([
      {
        id: logId,
        companyId: "co_b",
        jobId: "job_1",
        logDate: "2026-04-02",
        authorName: "Autre",
        authorEmail: "autre@example.com",
        weather: "sunny",
        temperatureC: null,
        crewCount: 1,
        workersPresent: [],
        workCompleted: "Secret",
        deliveries: "",
        delays: "",
        safetyNotes: "",
        status: "draft",
        createdAt: new Date("2026-04-02T12:00:00.000Z"),
        updatedAt: new Date("2026-04-02T12:00:00.000Z"),
        job: { number: "CH-9", name: "Autre", companyId: "co_b" },
        photos: [],
      },
    ]);
    const leaked = await listDailyLogs("co_a", {});
    expect(leaked).toEqual({ logs: [] });
  });

  it("ne met pas à jour un journal hors tenant", async () => {
    mocks.logFindFirst.mockResolvedValue(null);
    const missing = await updateDailyLog("co_a", logId, { safetyNotes: "x" });
    expect(missing).toEqual({ error: "Journal introuvable." });
    expect(mocks.logFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: logId, companyId: "co_a" } })
    );
    expect(mocks.logUpdateMany).not.toHaveBeenCalled();

    mocks.logFindFirst.mockResolvedValue({
      id: logId,
      companyId: "co_b",
      jobId: "job_1",
      logDate: "2026-06-01",
      authorName: "Autre",
      authorEmail: "autre@example.com",
      weather: "sunny",
      temperatureC: null,
      crewCount: 1,
      workersPresent: [],
      workCompleted: "Secret",
      deliveries: "",
      delays: "",
      safetyNotes: "",
      status: "draft",
      createdAt: new Date(),
      updatedAt: new Date(),
      job: { number: "CH-9", name: "Autre", companyId: "co_b" },
      photos: [],
    });
    const foreign = await updateDailyLog("co_a", logId, { safetyNotes: "x" });
    expect(foreign).toEqual({ error: "Journal introuvable." });
    expect(mocks.logUpdateMany).not.toHaveBeenCalled();
  });

  it("supprime un journal uniquement dans l'entreprise", async () => {
    mocks.logDeleteMany.mockResolvedValue({ count: 0 });
    const result = await deleteDailyLog("co_a", logId);
    expect(result).toEqual({ error: "Journal introuvable." });
    expect(mocks.logDeleteMany).toHaveBeenCalledWith({
      where: { id: logId, companyId: "co_a" },
    });
  });

  it("n'attache pas une photo à un journal d'une autre entreprise", async () => {
    mocks.jobFindFirst.mockResolvedValue({
      id: "job_1",
      companyId: "co_a",
      name: "Plateau",
      number: "CH-1",
    });
    mocks.logFindFirst.mockResolvedValue(null);
    const result = await attachDailyLogPhoto("co_a", {
      jobId: "job_1",
      dailyLogId: "cm5log000000000000000099",
      bytes: jpegBytes(),
      tag: "before",
      declaredType: "image/jpeg",
    });
    expect(result).toEqual({ error: "Journal introuvable." });
    expect(mocks.logFindFirst).toHaveBeenCalledWith({
      where: { id: "cm5log000000000000000099", companyId: "co_a" },
      select: { id: true, jobId: true, companyId: true },
    });
    expect(mocks.putUpload).not.toHaveBeenCalled();
    expect(mocks.photoCreate).not.toHaveBeenCalled();
  });

  it("supprime une photo avec le companyId de la session", async () => {
    mocks.photoDeleteMany.mockResolvedValue({ count: 0 });
    const result = await deleteDailyLogPhoto("co_a", photoId);
    expect(result).toEqual({ error: "Photo introuvable." });
    expect(mocks.photoDeleteMany).toHaveBeenCalledWith({
      where: { id: photoId, companyId: "co_a" },
    });
  });

  it("ne lit pas une photo dont la clé sort du préfixe interne", async () => {
    mocks.photoFindFirst.mockResolvedValue({
      storageKey: "https://evil.example/secret.jpg",
      contentType: "image/jpeg",
      companyId: "co_a",
    });
    const result = await readDailyLogPhoto("co_a", photoId);
    expect(result).toEqual({ error: "Photo introuvable." });
    expect(mocks.photoFindFirst).toHaveBeenCalledWith({
      where: { id: photoId, companyId: "co_a" },
      select: { storageKey: true, contentType: true, companyId: true },
    });
    expect(mocks.getUpload).not.toHaveBeenCalled();
  });
});
