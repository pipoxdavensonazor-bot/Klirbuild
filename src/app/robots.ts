import type { MetadataRoute } from "next";

/**
 * robots.txt servi par l'application. Si Cloudflare « Managed robots.txt » est
 * actif, Cloudflare ajoute son propre bloc en tête ; la ligne Sitemap reste utile
 * pour les moteurs de recherche.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/dashboard", "/portal/", "/invite", "/client-live", "/live"],
      },
    ],
    sitemap: "https://klirline.app/sitemap.xml",
    host: "https://klirline.app",
  };
}
