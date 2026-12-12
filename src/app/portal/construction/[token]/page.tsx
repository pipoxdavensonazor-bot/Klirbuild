import { ClientPortalPublicPage } from "@/components/construction/client-portal-public-page";
import { isPortalToken } from "@/lib/construction/client-portal-paths";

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
  if (!isPortalToken(token)) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center text-slate-800">
        <h1 className="text-xl font-semibold">Lien introuvable</h1>
        <p className="mt-2 text-sm text-slate-600">
          Ce lien de portail est invalide, expiré ou révoqué.
        </p>
      </main>
    );
  }
  return <ClientPortalPublicPage token={token} />;
}
