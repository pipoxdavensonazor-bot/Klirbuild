import { describe, expect, it } from "vitest";
import {
  buildConstructionPhotoKey,
  buildDailyLogReportText,
  constructionPhotoSrc,
  dailyLogWhere,
  dailyLogsJobHref,
  isConstructionDailyStorageKey,
  MAX_DAILY_LOG_PHOTO_BYTES,
  photoWhere,
  validateDailyLogCreate,
  validatePhotoUpload,
} from "@/lib/construction/daily-log-validation";

function jpegBytes() {
  const bytes = new Uint8Array(16);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  return bytes;
}

const validLog = {
  jobId: "job_1",
  logDate: "2026-06-02",
  weather: "sunny",
  temperatureC: 21.2,
  crewCount: 3,
  workersPresent: ["Sam Chen", "Alex Rivera"],
  workCompleted: "Coffrage du mur est",
  deliveries: "Livraison de béton",
  delays: "",
  safetyNotes: "Harnais vérifiés",
  status: "submitted",
};

describe("daily log validation", () => {
  it("accepte un journal complet et ignore un companyId injecté", () => {
    const parsed = validateDailyLogCreate({ ...validLog, companyId: "co_b" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.weather).toBe("sunny");
    expect(parsed.value.temperatureC).toBe(21.2);
    expect(parsed.value.workersPresent).toEqual(["Sam Chen", "Alex Rivera"]);
    expect(parsed.value).not.toHaveProperty("companyId");
  });

  it("refuse une météo, une date ou un statut inconnu", () => {
    expect(validateDailyLogCreate({ ...validLog, weather: "tornado" }).ok).toBe(false);
    expect(validateDailyLogCreate({ ...validLog, logDate: "02-06-2026" }).ok).toBe(false);
    expect(validateDailyLogCreate({ ...validLog, status: "approved" }).ok).toBe(false);
    expect(validateDailyLogCreate({ ...validLog, status: "submitted", workCompleted: "  " }).ok).toBe(
      false
    );
  });

  it("filtre par chantier, plage de dates et statut dans l'entreprise demandée", () => {
    const scoped = dailyLogWhere("co_a", {
      jobId: "job_1",
      status: "draft",
      from: "2026-04-01",
      to: "2026-04-30",
    });
    expect(scoped).toEqual({
      ok: true,
      value: {
        companyId: "co_a",
        jobId: "job_1",
        status: "draft",
        logDate: { gte: "2026-04-01", lte: "2026-04-30" },
      },
    });
    expect(dailyLogWhere("co_b", { jobId: "job_1" })).toEqual({
      ok: true,
      value: { companyId: "co_b", jobId: "job_1" },
    });
    expect(dailyLogWhere("co_a", { status: "leaked" }).ok).toBe(false);
    expect(dailyLogWhere("co_a", { from: "2026-05-02", to: "2026-05-01" }).ok).toBe(false);
    expect(dailyLogWhere("", {}).ok).toBe(false);
  });

  it("valide les métadonnées photo : étiquette, GPS et type réel", () => {
    const ok = validatePhotoUpload({
      declaredType: "text/html",
      bytes: jpegBytes(),
      tag: "before",
      caption: "Façade avant démolition",
      latitude: "45.5017",
      longitude: "-73.5673",
      capturedAt: "2026-06-02T14:30:00.000Z",
      nowMs: Date.parse("2026-06-02T15:00:00.000Z"),
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.value).toMatchObject({
      tag: "before",
      caption: "Façade avant démolition",
      latitude: 45.5017,
      longitude: -73.5673,
      contentType: "image/jpeg",
      extension: "jpg",
    });
    expect(ok.value.capturedAt?.toISOString()).toBe("2026-06-02T14:30:00.000Z");

    expect(
      validatePhotoUpload({
        bytes: jpegBytes(),
        tag: "javascript:alert(1)",
      }).ok
    ).toBe(false);
    expect(
      validatePhotoUpload({
        bytes: new TextEncoder().encode("<html><script>alert(1)</script></html>"),
        tag: "after",
        declaredType: "image/jpeg",
      }).ok
    ).toBe(false);
    expect(
      validatePhotoUpload({
        bytes: jpegBytes(),
        tag: "progress",
        latitude: 91,
        longitude: -73,
      }).ok
    ).toBe(false);
    expect(
      validatePhotoUpload({
        bytes: jpegBytes(),
        tag: "issue",
        latitude: 45,
      }).ok
    ).toBe(false);
    expect(
      validatePhotoUpload({
        bytes: new Uint8Array(MAX_DAILY_LOG_PHOTO_BYTES + 1),
        tag: "after",
      }).ok
    ).toBe(false);
  });

  it("n'accepte qu'une clé de stockage interne au chantier", () => {
    expect(isConstructionDailyStorageKey("construction-daily/co_a/abc123.jpg", "co_a")).toBe(true);
    expect(isConstructionDailyStorageKey("construction-daily/co_b/abc123.jpg", "co_a")).toBe(false);
    expect(isConstructionDailyStorageKey("https://evil.example/a.jpg", "co_a")).toBe(false);
    expect(isConstructionDailyStorageKey("construction-daily/co_a/../co_b/a.jpg", "co_a")).toBe(
      false
    );
    const key = buildConstructionPhotoKey("co_a", "png", 1_700_000_000_000);
    expect(key?.startsWith("construction-daily/co_a/")).toBe(true);
    expect(key?.endsWith(".png")).toBe(true);
  });

  it("reconstruit une URL photo relative et refuse les schémas dangereux", () => {
    expect(constructionPhotoSrc("abcd1234efgh5678")).toBe(
      "/api/construction/daily-logs/photos/abcd1234efgh5678"
    );
    expect(constructionPhotoSrc("javascript:alert(1)")).toBeNull();
    expect(constructionPhotoSrc("//evil.example/a.jpg")).toBeNull();
    expect(constructionPhotoSrc("../etc/passwd")).toBeNull();
    expect(constructionPhotoSrc("https://evil.example/a.jpg")).toBeNull();
    expect(dailyLogsJobHref("job_1")).toBe("/construction/daily-logs?jobId=job_1");
    expect(dailyLogsJobHref("javascript:alert(1)")).toBe("/construction/daily-logs");
  });

  it("isole les filtres photo par entreprise", () => {
    expect(
      photoWhere("co_a", { jobId: "job_1", tag: "after", dailyLogId: "cm5log000000000000000001" })
    ).toEqual({
      ok: true,
      value: {
        companyId: "co_a",
        jobId: "job_1",
        tag: "after",
        dailyLogId: "cm5log000000000000000001",
      },
    });
    expect(photoWhere("co_a", { tag: "http://evil" }).ok).toBe(false);
  });

  it("rédige un résumé texte sans clé de fichier", () => {
    const text = buildDailyLogReportText({
      jobNumber: "CH-2026-014",
      jobName: "Rénovation condo",
      logDate: "2026-06-02",
      authorName: "Sam Chen",
      weather: "rain",
      temperatureC: 12,
      crewCount: 2,
      workersPresent: ["Sam Chen"],
      workCompleted: "Pose du pare-vapeur",
      deliveries: "Membrane",
      delays: "Pluie en après-midi",
      safetyNotes: "Zone glissante",
      status: "submitted",
      photos: [{ tag: "before", caption: "Mur ouest", capturedAt: "2026-06-02T12:00:00.000Z" }],
    });
    expect(text).toContain("Rapport journalier de chantier");
    expect(text).toContain("Pluie");
    expect(text).toContain("Pose du pare-vapeur");
    expect(text).toContain("Avant");
    expect(text).not.toContain("storageKey");
    expect(text).not.toContain("http");
  });
});
