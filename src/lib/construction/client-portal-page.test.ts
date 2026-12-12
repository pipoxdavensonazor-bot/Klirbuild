import { beforeEach, describe, expect, it, vi } from "vitest";

const getPublicPortal = vi.hoisted(() => vi.fn());

vi.mock("@/lib/construction/client-portal-service", () => ({
  getPublicPortal: (...args: unknown[]) => getPublicPortal(...args),
}));

import ConstructionClientPortalPage from "@/app/portal/construction/[token]/page";

const TOKEN = "a".repeat(43);

function isNotFound(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "digest" in error &&
    String((error as { digest?: unknown }).digest).includes("404")
  );
}

describe("page portail construction", () => {
  beforeEach(() => {
    getPublicPortal.mockReset();
  });

  it("renvoie HTTP 404 pour un jeton mal formé sans interroger le portail", async () => {
    await expect(
      ConstructionClientPortalPage({ params: Promise.resolve({ token: "invalid-token-test" }) })
    ).rejects.toSatisfy(isNotFound);
    expect(getPublicPortal).not.toHaveBeenCalled();
  });

  it("renvoie HTTP 404 quand le jeton est inconnu, expiré ou révoqué", async () => {
    getPublicPortal.mockResolvedValue({ error: "Lien introuvable.", code: "NOT_FOUND" });
    await expect(
      ConstructionClientPortalPage({ params: Promise.resolve({ token: TOKEN }) })
    ).rejects.toSatisfy(isNotFound);
    expect(getPublicPortal).toHaveBeenCalledWith(TOKEN);
  });

  it("n'utilise pas notFound quand la base est indisponible", async () => {
    getPublicPortal.mockResolvedValue({
      error: "Portail temporairement indisponible.",
      code: "UNAVAILABLE",
    });
    const page = await ConstructionClientPortalPage({
      params: Promise.resolve({ token: TOKEN }),
    });
    expect(page).toBeTruthy();
  });
});
