import { PRICING_DATE_MODIFIED } from "@/lib/marketing/pricing";
import { Suspense } from "react";
import { MarketingLanding } from "@/components/marketing/marketing-landing";

function LandingFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0A1C31] text-sm text-white">
      Chargement…
    </div>
  );
}

/** Static JSON-LD. Escape `<` so a future string cannot close the script tag. */
function jsonLdHtml(data: object) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function MarketingLandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml({
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: "KlirBuild",
            applicationCategory: "BusinessApplication",
            operatingSystem: "Web",
            description:
              "ERP chantier, CRM, estimés, CCQ et paiements pour PME construction en Amérique du Nord et aux Caraïbes.",
            url: "https://www.klirline.app",
            dateModified: PRICING_DATE_MODIFIED,
            offers: {
              "@type": "AggregateOffer",
              priceCurrency: "CAD",
              lowPrice: "79",
              highPrice: "299",
              offerCount: 3,
              description:
                "À partir de 79 $ CAD par mois. Essai gratuit de 14 jours. Taxes applicables en sus.",
              url: "https://klirline.app/pricing",
            },
            provider: {
              "@type": "Organization",
              name: "Klirline Inc.",
              url: "https://www.klirline.ca/",
              email: "Contact@klirline.ca",
              areaServed: ["North America", "Caribbean"],
            },
          }),
        }}
      />
      <Suspense fallback={<LandingFallback />}>
        <MarketingLanding />
      </Suspense>
    </>
  );
}
