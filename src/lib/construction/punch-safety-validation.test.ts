import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildConstructionPunchPhotoKey,
  buildPunchReceptionReport,
  buildSafetyReport,
  isConstructionPunchStorageKey,
  isPunchItemId,
  MAX_PUNCH_PHOTO_BYTES,
  punchListJobHref,
  punchListWhere,
  punchPhotoBytesAllowed,
  punchPhotoSrc,
  quebecMonthKey,
  resolvePunchStatusChange,
  safetyListWhere,
  sanitizePhotoFileName,
  summarizePunchItems,
  summarizeSafetyRecords,
  validatePunchCreate,
  validatePunchPhoto,
  validateSafetyCreate,
  validateSafetyUpdate,
} from "@/lib/construction/punch-safety-validation";

const punchId = "cm5punch0000000000000001";

function jpegBytes() {
  const bytes = new Uint8Array(16);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  return bytes;
}

function pngBytes() {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
}

function gifBytes() {
  const bytes = new Uint8Array(16);
  bytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  return bytes;
}

function webpBytes() {
  const bytes = new Uint8Array(12);
  bytes.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  return bytes;
}

function pdfBytes() {
  const bytes = new Uint8Array(16);
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34], 0);
  return bytes;
}

describe("punch list workflow", () => {
  it("n'avance que d'une étape : ouverte → en cours → résolue → vérifiée", () => {
    expect(isPunchItemId(punchId)).toBe(true);
    const started = resolvePunchStatusChange("open", { advance: true });
    expect(started).toEqual({ ok: true, value: { status: "in_progress", moved: true } });
    const resolved = resolvePunchStatusChange("in_progress", { status: "resolved" });
    expect(resolved).toEqual({ ok: true, value: { status: "resolved", moved: true } });
    const verified = resolvePunchStatusChange("resolved", { advance: true });
    expect(verified).toEqual({ ok: true, value: { status: "verified", moved: true } });
    expect(resolvePunchStatusChange("verified", { advance: true })).toEqual({
      ok: false,
      error: "Cette déficience est déjà vérifiée.",
    });
  });

  it("refuse de sauter une étape ou de revenir en arrière", () => {
    expect(resolvePunchStatusChange("open", { status: "resolved" }).ok).toBe(false);
    expect(resolvePunchStatusChange("open", { status: "verified" }).ok).toBe(false);
    expect(resolvePunchStatusChange("resolved", { status: "in_progress" }).ok).toBe(false);
    expect(resolvePunchStatusChange("in_progress", { status: "open" }).ok).toBe(false);
    expect(resolvePunchStatusChange("open", { advance: true, status: "in_progress" })).toEqual({
      ok: false,
      error: "Transition de statut invalide.",
    });
    expect(resolvePunchStatusChange("open", {}).ok).toBe(true);
  });

  it("crée une déficience seulement au statut ouverte et ignore l'entreprise du corps", () => {
    const ok = validatePunchCreate({
      jobId: "job_1",
      title: "Prise manquante",
      location: "Cuisine",
      priority: "critical",
      companyId: "co_b",
      photoKey: "construction-punch/co_b/evil.jpg",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value).toEqual({
        jobId: "job_1",
        subcontractorId: null,
        assignedUserId: null,
        title: "Prise manquante",
        description: "",
        location: "Cuisine",
        priority: "critical",
        dueDate: null,
      });
      expect(ok.value).not.toHaveProperty("companyId");
      expect(ok.value).not.toHaveProperty("photoKey");
    }
    expect(validatePunchCreate({ jobId: "job_1", title: "X", status: "verified" })).toEqual({
      ok: false,
      error: "Une déficience commence au statut ouverte.",
    });
  });
});

describe("SST validation", () => {
  it("exige un résumé pour un incident et borne la liste de vérification", () => {
    expect(
      validateSafetyCreate({
        jobId: "job_1",
        type: "incident",
        recordDate: "2026-06-02",
        title: "Chute",
        summary: "",
      })
    ).toEqual({ ok: false, error: "Le résumé de l'incident est requis." });

    const ok = validateSafetyCreate({
      jobId: "job_1",
      type: "inspection",
      recordDate: "2026-06-02",
      title: "Tournée matin",
      summary: "Rien à signaler",
      severity: "info",
      participantsCount: "6",
      checklistJson: JSON.stringify([{ label: "Casques", done: true }]),
      companyId: "co_b",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.participantsCount).toBe(6);
      expect(ok.value.checklist).toEqual([{ label: "Casques", done: true }]);
      expect(ok.value.severity).toBe("info");
      expect(ok.value).not.toHaveProperty("companyId");
    }

    expect(
      validateSafetyCreate({
        jobId: "job_1",
        type: "toolbox_talk",
        recordDate: "2026-06-02",
        title: "Causerie",
        participantsCount: 501,
      }).ok
    ).toBe(false);
    expect(
      validateSafetyCreate({
        jobId: "job_1",
        type: "not_a_type",
        recordDate: "2026-06-02",
        title: "Causerie",
      }).ok
    ).toBe(false);
    const tooMany = Array.from({ length: 41 }, (_, index) => ({ label: `Point ${index}`, done: false }));
    expect(
      validateSafetyUpdate({
        checklist: tooMany,
      })
    ).toEqual({ ok: false, error: "Trop de points (40 max)." });
    expect(validateSafetyUpdate({ checklistJson: "{", status: "closed" }).ok).toBe(false);
  });

  it("compte les incidents ouverts et les inspections du mois, hors autre entreprise", () => {
    expect(quebecMonthKey(new Date("2026-01-01T03:00:00.000Z"))).toBe("2025-12");
    const summary = summarizeSafetyRecords(
      [
        { companyId: "co_b", type: "incident", status: "open", recordDate: "2026-07-02" },
        { companyId: "co_a", type: "incident", status: "open", recordDate: "2026-07-03" },
        { companyId: "co_a", type: "incident", status: "closed", recordDate: "2026-07-04" },
        { companyId: "co_a", type: "inspection", status: "closed", recordDate: "2026-07-08" },
        { companyId: "co_a", type: "inspection", status: "open", recordDate: "2026-06-30" },
        { companyId: "co_a", type: "toolbox_talk", status: "open", recordDate: "2026-07-08" },
      ],
      "co_a",
      new Date("2026-07-15T16:00:00.000Z")
    );
    expect(summary).toEqual({ openIncidents: 1, inspectionsThisMonth: 1 });
  });
});

describe("punch photo bytes, keys and allowlist", () => {
  it("n'accepte que JPEG, PNG, WebP et GIF après lecture des octets", () => {
    expect(punchPhotoBytesAllowed(jpegBytes())).toBe(true);
    expect(punchPhotoBytesAllowed(pngBytes())).toBe(true);
    expect(punchPhotoBytesAllowed(gifBytes())).toBe(true);
    expect(punchPhotoBytesAllowed(webpBytes())).toBe(true);
    expect(punchPhotoBytesAllowed(pdfBytes())).toBe(false);
    expect(punchPhotoBytesAllowed(new TextEncoder().encode("<html><script>alert(1)</script></html>"))).toBe(
      false
    );

    expect(validatePunchPhoto({ bytes: jpegBytes(), fileName: "mur.jpg" }).ok).toBe(true);
    expect(validatePunchPhoto({ bytes: pngBytes() }).ok).toBe(true);
    expect(
      validatePunchPhoto({
        bytes: new TextEncoder().encode("<html><script>alert(1)</script></html>"),
        fileName: "photo.jpg",
      })
    ).toEqual({ ok: false, error: "Format accepté : JPEG, PNG, WebP ou GIF." });
    expect(validatePunchPhoto({ bytes: pdfBytes(), fileName: "photo.jpg" }).ok).toBe(false);
    expect(validatePunchPhoto({ bytes: new Uint8Array(MAX_PUNCH_PHOTO_BYTES + 1) }).ok).toBe(false);

    const named = validatePunchPhoto({
      bytes: jpegBytes(),
      fileName: "../../etc/passwd.jpg",
    });
    expect(named.ok).toBe(true);
    if (named.ok) {
      expect(named.value.fileName).toBe("passwd.jpg");
      expect(named.value.fileName).not.toMatch(/[/\\]/);
      expect(named.value.contentType).toBe("image/jpeg");
      expect(named.value.extension).toBe("jpg");
    }
  });

  it("borne la clé KV et l'URL photo à l'entreprise et à un identifiant allowlisté", () => {
    expect(isConstructionPunchStorageKey("construction-punch/co_a/abc123.jpg", "co_a")).toBe(true);
    expect(isConstructionPunchStorageKey("construction-punch/co_b/abc123.jpg", "co_a")).toBe(false);
    expect(isConstructionPunchStorageKey("construction-punch/co_a/../co_b/a.jpg", "co_a")).toBe(false);
    expect(isConstructionPunchStorageKey("https://evil.example/a.jpg", "co_a")).toBe(false);
    expect(isConstructionPunchStorageKey("construction-daily/co_a/abc123.jpg", "co_a")).toBe(false);
    const key = buildConstructionPunchPhotoKey("co_a", "png", 1_700_000_000_000);
    expect(key?.startsWith("construction-punch/co_a/")).toBe(true);
    expect(key?.endsWith(".png")).toBe(true);
    expect(buildConstructionPunchPhotoKey("../co_b", "jpg")).toBeNull();

    expect(punchPhotoSrc(punchId)).toBe(`/api/construction/punch-list/photos/${punchId}`);
    expect(punchPhotoSrc("javascript:alert(1)")).toBeNull();
    expect(punchPhotoSrc("//evil.example/a.jpg")).toBeNull();
    expect(punchPhotoSrc("../etc/passwd")).toBeNull();
    expect(punchPhotoSrc("https://evil.example/a.jpg")).toBeNull();
    expect(punchPhotoSrc(`${punchId}?x=1`)).toBeNull();
    expect(sanitizePhotoFileName("https://evil.example/a.jpg", "jpg")).not.toContain("://");
  });
});

describe("punch and SST tenant filters", () => {
  it("scope toujours la requête par companyId", () => {
    expect(
      punchListWhere("co_a", {
        jobId: "job_1",
        status: "open",
        priority: "high",
        subcontractorId: "sub_1",
      })
    ).toEqual({
      ok: true,
      value: {
        companyId: "co_a",
        jobId: "job_1",
        status: "open",
        priority: "high",
        subcontractorId: "sub_1",
      },
    });
    expect(punchListWhere("co_a", { jobId: "javascript:alert(1)" }).ok).toBe(false);
    expect(punchListWhere("co_a/../co_b", {}).ok).toBe(false);
    expect(safetyListWhere("co_a", { type: "incident", status: "open", jobId: "job_1" })).toEqual({
      ok: true,
      value: { companyId: "co_a", jobId: "job_1", type: "incident", status: "open" },
    });
    expect(
      summarizePunchItems(
        [
          { companyId: "co_b", status: "open", priority: "critical" },
          { companyId: "co_a", status: "open", priority: "critical" },
          { companyId: "co_a", status: "resolved", priority: "low" },
          { companyId: "co_a", status: "verified", priority: "critical" },
        ],
        "co_a"
      )
    ).toEqual({ openCount: 1, criticalCount: 1, readyToVerifyCount: 1 });
    expect(punchListJobHref("job_1")).toBe("/construction/punch-list?jobId=job_1");
    expect(punchListJobHref("javascript:alert(1)")).toBe("/construction/punch-list");
  });

  it("rédige les rapports sans clé de fichier ni URL", () => {
    const punch = buildPunchReceptionReport({
      jobLabel: "CH-1 · Plateau",
      generatedOn: "2026-06-02",
      items: [
        {
          title: "Prise manquante",
          location: "Cuisine",
          priority: "critical",
          status: "resolved",
          dueDate: "2026-06-10",
          subcontractorName: "Électricité Nord",
          description: "Couvrir la boîte",
        },
      ],
    });
    expect(punch).toContain("Rapport de réception");
    expect(punch).toContain("Critique");
    expect(punch).toContain("Résolue");
    expect(punch).not.toContain("photoKey");
    expect(punch).not.toContain("http");

    const safety = buildSafetyReport({
      jobLabel: "CH-1 · Plateau",
      generatedOn: "2026-06-02",
      records: [
        {
          type: "toolbox_talk",
          recordDate: "2026-06-02",
          title: "Travail en hauteur",
          summary: "Harnais obligatoire",
          severity: "major",
          participantsCount: 4,
          checklist: [{ label: "Harnais", done: true }],
          correctiveActions: "Rappel au contremaître",
          status: "open",
        },
      ],
    });
    expect(safety).toContain("Rapport SST / CNESST");
    expect(safety).toContain("Causerie sécurité");
    expect(safety).toContain("[x] Harnais");
    expect(safety).not.toContain("checklistJson");
  });

  it("garde la migration SQL ré-applicable", () => {
    const sql = readFileSync(
      join(process.cwd(), "prisma/migrations/20261212200000_construction_punch_safety/migration.sql"),
      "utf8"
    );
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "ConstructionPunchItem"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "ConstructionSafetyRecord"');
    expect(sql).toContain("CREATE INDEX IF NOT EXISTS");
    expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS");
    expect(sql).toContain("pg_constraint");
    expect(sql).toContain("ConstructionPunchItem_companyId_fkey");
    expect(sql).toContain("ConstructionSafetyRecord_jobId_fkey");
    expect(sql).not.toMatch(/DROP TABLE/i);
  });
});
