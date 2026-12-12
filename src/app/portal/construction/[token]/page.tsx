import { notFound } from "next/navigation";
import { ClientPortalPublicPage } from "@/components/construction/client-portal-public-page";
import { isPortalToken } from "@/lib/construction/client-portal-paths";
import { getPublicPortal } from "@/lib/construction/client-portal-service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Portail client — KlirBuild",
  robots: { index: false, follow: false },
};

export default async function ConstructionClientPortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!isPortalToken(token)) notFound();

  const portal = await getPublicPortal(token);
  if ("error" in portal) {
    if (portal.code === "NOT_FOUND") notFound();
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center text-slate-800">
        <h1 className="text-xl font-semibold">Portail indisponible</h1>
        <p className="mt-2 text-sm text-slate-600">
          Le portail client est temporairement indisponible. Réessayez dans un moment.
        </p>
      </main>
    );
  }

  return <ClientPortalPublicPage token={token} />;
}
