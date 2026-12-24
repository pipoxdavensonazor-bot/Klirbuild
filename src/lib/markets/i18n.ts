import type { LocaleCode } from "@/lib/markets/regions";

const dict = {
  en: {
    markets: "Markets",
    autoPilot: "Auto-Pilot",
    compliance: "Compliance",
    dashboard: "Dashboard",
    billing: "Subscription",
    settings: "Settings",
    clients: "Clients",
    quotes: "Quotes",
    invoices: "Invoices",
    projects: "Projects",
    timeclock: "Time clock",
    meetings: "Meetings",
    help: "Help",
    accounting: "Accounting",
    construction: "Construction OS",
    uniquePitch:
      "The only Construction OS built for Canada, the United States, and the Caribbean — taxes, compliance, currency, and weather automation in one cockpit.",
  },
  fr: {
    markets: "Marchés",
    autoPilot: "Auto-Pilot",
    compliance: "Conformité",
    dashboard: "Tableau de bord",
    billing: "Abonnement",
    settings: "Paramètres",
    clients: "Clients",
    quotes: "Soumissions",
    invoices: "Factures",
    projects: "Projets",
    timeclock: "Pointage",
    meetings: "Réunions",
    help: "Aide",
    accounting: "Comptabilité",
    construction: "Construction OS",
    uniquePitch:
      "Le seul OS construction conçu pour le Canada, les États-Unis et les Caraïbes — taxes, conformité, devises et automatisation météo dans un seul cockpit.",
  },
  es: {
    markets: "Mercados",
    autoPilot: "Auto-Pilot",
    compliance: "Cumplimiento",
    dashboard: "Panel",
    billing: "Suscripción",
    settings: "Ajustes",
    clients: "Clientes",
    quotes: "Cotizaciones",
    invoices: "Facturas",
    projects: "Proyectos",
    timeclock: "Fichaje",
    meetings: "Reuniones",
    help: "Ayuda",
    accounting: "Contabilidad",
    construction: "Construction OS",
    uniquePitch:
      "El único OS de construcción para Canadá, EE.UU. y el Caribe — impuestos, cumplimiento, divisas y automatización climática en un solo cockpit.",
  },
  ht: {
    markets: "Mache",
    autoPilot: "Auto-Pilot",
    compliance: "Konfòmite",
    dashboard: "Tablo bò",
    billing: "Abònman",
    settings: "Paramèt",
    clients: "Kliyan",
    quotes: "Deviz",
    invoices: "Fakti",
    projects: "Pwojè",
    timeclock: "Pwente",
    meetings: "Reyinyon",
    help: "Èd",
    accounting: "Kontablite",
    construction: "Construction OS",
    uniquePitch:
      "Sèl OS konstriksyon ki fèt pou Kanada, Etazini ak Karayib — taks, konfòmite, lajan ak otomatizasyon meteyo nan yon sèl kokpit.",
  },
} as const;

export type UiKey = keyof (typeof dict)["en"];

export function t(locale: LocaleCode, key: UiKey) {
  const table: Partial<Record<UiKey, string>> | undefined = (dict as Record<string, Partial<Record<UiKey, string>>>)[locale];
  return table?.[key] || dict.fr[key] || "";
}

export { localeLabels } from "@/lib/i18n/locales";
