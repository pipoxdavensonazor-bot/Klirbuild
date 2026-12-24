import type { Metadata } from "next";
import { Suspense } from "react";
import { PricingContent } from "@/components/marketing/pricing-content";
import { OG_IMAGE } from "@/lib/marketing/metadata";


const TITLE = "Tarifs KlirBuild — à partir de 79 $ CAD / mois";
const DESCRIPTION =
  "Tarifs KlirBuild en dollars canadiens : Starter 79 $ / mois, Growth 149 $ / mois, Business 299 $ / mois, Enterprise sur devis. Essai gratuit de 14 jours. Taxes applicables en sus.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/pricing" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "https://klirline.app/pricing",
    siteName: "KlirBuild",
    locale: "fr_CA",
    type: "website",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

export default function PricingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F4F6F8] text-sm text-[#0A1C31]">
          Chargement…
        </div>
      }
    >
      <PricingContent />
    </Suspense>
  );
}
