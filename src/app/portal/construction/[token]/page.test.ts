import { beforeEach, describe, expect, it, vi } from "vitest";

class NotFoundSignal extends Error {}

const { notFound } = vi.hoisted(() => ({ notFound: vi.fn() }));

vi.mock("next/navigation", () => ({ notFound }));
vi.mock("@/components/construction/client-portal-public-page", () => ({
  ClientPortalPublicPage: function ClientPortalPublicPage() {
    return null;
  },
}));

import ConstructionClientPortalPage from "./page";

const params = (token: string) => ({ params: Promise.resolve({ token }) });

describe("/portal/construction/[token] page", () => {
  beforeEach(() => {
    notFound.mockReset();
    notFound.mockImplementation(() => {
      throw new NotFoundSignal("NEXT_NOT_FOUND");
    });
  });

  it("calls notFound() (real HTTP 404) for a malformed token", async () => {
    await expect(ConstructionClientPortalPage(params("invalid-token-test"))).rejects.toBeInstanceOf(
      NotFoundSignal
    );
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("calls notFound() for a token with the wrong length or characters", async () => {
    await expect(ConstructionClientPortalPage(params("A".repeat(42)))).rejects.toBeInstanceOf(
      NotFoundSignal
    );
    await expect(ConstructionClientPortalPage(params("A".repeat(42) + "!"))).rejects.toBeInstanceOf(
      NotFoundSignal
    );
    expect(notFound).toHaveBeenCalledTimes(2);
  });

  it("renders the portal for a well-formed token", async () => {
    const element = await ConstructionClientPortalPage(params("A".repeat(43)));
    expect(notFound).not.toHaveBeenCalled();
    expect(element).toBeTruthy();
  });
});
