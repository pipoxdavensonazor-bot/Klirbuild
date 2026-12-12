import { beforeEach, describe, expect, it, vi } from "vitest";

const { linkFindUnique, readPhoto } = vi.hoisted(() => ({
  linkFindUnique: vi.fn(),
  readPhoto: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    constructionClientPortalLink: {
      findUnique: (...args: unknown[]) => linkFindUnique(...args),
    },
  },
}));
vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
vi.mock("@/lib/construction/require-construction", () => ({
  requireConstructionAccess: vi.fn(),
}));
vi.mock("@/lib/construction/daily-log-service", () => ({
  readDailyLogPhoto: (...args: unknown[]) => readPhoto(...args),
}));

import {
  publicPortalPhotoResponse,
  publicPortalResponse,
  publicPortalSignResponse,
} from "@/lib/construction/client-portal-http";

const UNKNOWN_TOKEN = "A".repeat(43);
const PHOTO_ID = "clx0abc123def456";
const NOT_FOUND = { error: "Lien introuvable.", code: "NOT_FOUND" };

function signRequest() {
  return new Request("https://klirline.app/api/public/construction-portal/x/sign", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      documentType: "estimate",
      documentId: "clx0abc123def456",
      signerName: "Client Test",
      signerEmail: "client@example.com",
      signatureText: "Client Test",
      consent: true,
      expectedSnapshotHash: "a".repeat(64),
    }),
  });
}

describe("public client portal HTTP handlers", () => {
  beforeEach(() => {
    linkFindUnique.mockReset();
    readPhoto.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("returns 404 for a malformed token without touching the database", async () => {
    const res = await publicPortalResponse("invalid-token-test");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(NOT_FOUND);
    expect(linkFindUnique).not.toHaveBeenCalled();
  });

  it("returns 404 for a well-formed but unknown token", async () => {
    linkFindUnique.mockResolvedValue(null);
    const res = await publicPortalResponse(UNKNOWN_TOKEN);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(NOT_FOUND);
    expect(linkFindUnique).toHaveBeenCalledTimes(1);
  });

  it("returns 404 for a well-formed but revoked or expired link", async () => {
    linkFindUnique.mockResolvedValue({
      id: "clx0link0000000001",
      companyId: "clx0company00000001",
      jobId: "clx0job0000000001",
      tokenHash: "h",
      showPhotos: true,
      showInvoices: true,
      allowSigning: true,
      revokedAt: new Date("2026-01-01T00:00:00Z"),
      expiresAt: null,
    });
    const res = await publicPortalResponse(UNKNOWN_TOKEN);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(NOT_FOUND);
  });

  it("returns 404 on the photo route for a malformed token", async () => {
    const res = await publicPortalPhotoResponse("invalid-token-test", PHOTO_ID);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(NOT_FOUND);
    expect(linkFindUnique).not.toHaveBeenCalled();
  });

  it("returns 404 on the photo route for an unknown token", async () => {
    linkFindUnique.mockResolvedValue(null);
    const res = await publicPortalPhotoResponse(UNKNOWN_TOKEN, PHOTO_ID);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(NOT_FOUND);
    expect(readPhoto).not.toHaveBeenCalled();
  });

  it("returns 404 on the photo route for an invalid photo id", async () => {
    const res = await publicPortalPhotoResponse(UNKNOWN_TOKEN, "../etc/passwd");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Photo introuvable.", code: "NOT_FOUND" });
    expect(linkFindUnique).not.toHaveBeenCalled();
  });

  it("returns 404 on the sign route for malformed and unknown tokens", async () => {
    const malformed = await publicPortalSignResponse("invalid-token-test", signRequest());
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toEqual(NOT_FOUND);

    linkFindUnique.mockResolvedValue(null);
    const unknown = await publicPortalSignResponse(UNKNOWN_TOKEN, signRequest());
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual(NOT_FOUND);
  });

  it("turns an unexpected database failure into structured JSON, never an empty 500", async () => {
    const secret = "postgres://user:pw@db.internal/secret";
    const failure = Object.assign(new Error(`connect failed ${secret}`), {
      name: "PrismaClientKnownRequestError",
      code: "P2021",
    });
    linkFindUnique.mockRejectedValue(failure);

    for (const res of [
      await publicPortalResponse(UNKNOWN_TOKEN),
      await publicPortalPhotoResponse(UNKNOWN_TOKEN, PHOTO_ID),
      await publicPortalSignResponse(UNKNOWN_TOKEN, signRequest()),
    ]) {
      expect(res.status).toBe(503);
      const text = await res.text();
      expect(text).not.toBe("");
      expect(JSON.parse(text)).toEqual({
        error: "Service momentanément indisponible. Réessayez dans un instant.",
        code: "UNAVAILABLE",
      });
      expect(text).not.toContain(secret);
      expect(text).not.toContain("P2021");
    }
    const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(logged).toContain("PrismaClientKnownRequestError");
    expect(logged).toContain("P2021");
    expect(logged).not.toContain(secret);
  });
});
