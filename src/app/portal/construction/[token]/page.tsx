import { notFound } from "next/navigation";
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
  // Malformed link → real HTTP 404 (renders ./not-found.tsx).
  if (!isPortalToken(token)) notFound();
  return <ClientPortalPublicPage token={token} />;
}
