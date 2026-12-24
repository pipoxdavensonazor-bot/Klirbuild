import { normalizeLocale, type LocaleCode } from "@/lib/i18n/locales";
import { subscriptionPlans, type SubscriptionPlanId } from "@/lib/billing/plans";

/** Date de dernière mise à jour du contenu public des tarifs (JSON-LD dateModified, sitemap). */
export const PRICING_DATE_MODIFIED = "2026-12-19";

export const PRICING_TAX_NOTE = "Taxes applicables en sus";
export const PRICING_TRIAL_NOTE = "Essai gratuit de 14 jours";

export type PricingCard = {
  id: SubscriptionPlanId;
  name: string;
  tagline: string;
  monthly: string;
  yearly: string | null;
  features: string[];
  excluded: string[];
  popular: boolean;
};

const EXTRA: Record<SubscriptionPlanId, { features: string[]; excluded: string[] }> = {
  starter: {
    features: ["CRM, soumissions et factures", "Chantiers, tâches et documents", "Pointage", "Clavardage d'équipe"],
    excluded: ["Carte des sites", "Réunions et lives", "Scanner de dépenses"],
  },
  growth: {
    features: [
      "Tout Starter",
      "Carte des sites",
      "Réunions et lives",
      "Paie et T4",
      "Comptabilité et dépenses",
      "Construction OS et aide CCQ",
      "Assistant IA",
    ],
    excluded: [],
  },
  business: {
    features: ["Tout Growth", "Automatisations", "Publicités sur les réseaux", "Support prioritaire"],
    excluded: [],
  },
  enterprise: {
    features: ["Tout Business", "Accès API et intégrations", "Accompagnement dédié"],
    excluded: [],
  },
};

function cad(amount: number) {
  return new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }).format(amount);
}

/** Cartes de tarifs construites à partir de la source de vérité `subscriptionPlans`. */
export function pricingCards(): PricingCard[] {
  return subscriptionPlans.map((p) => {
    const enterprise = p.id === "enterprise";
    return {
      id: p.id,
      name: p.name,
      tagline: p.tagline,
      monthly: enterprise ? "Sur devis" : `${cad(p.monthlyPrice)} / mois`,
      yearly: enterprise ? null : `ou ${cad(p.yearlyPrice)} / an`,
      features: [
        enterprise
          ? "Utilisateurs et chantiers sur mesure"
          : `Jusqu'à ${p.maxUsers} utilisateurs`,
        ...(enterprise ? [] : [`${p.maxJobs} chantiers actifs`]),
        ...EXTRA[p.id].features,
      ],
      excluded: EXTRA[p.id].excluded,
      popular: Boolean(p.popular),
    };
  });
}

export const PRICING_FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Comment démarrer et mettre KlirBuild en place ?",
    a: "Créez votre compte pour commencer l'essai gratuit de 14 jours, puis renseignez le profil de votre entreprise, vos clients et vos premiers chantiers. Si vous préférez être guidé, réservez une démo de 30 minutes.",
  },
  {
    q: "Puis-je importer mes données depuis Excel ?",
    a: "KlirBuild ne propose pas encore d'import automatique de fichiers Excel ou CSV : les clients, chantiers et documents se saisissent dans l'application. En revanche, plusieurs modules (comptabilité, dépenses, CCQ) permettent d'exporter vos données en CSV pour votre comptable.",
  },
  {
    q: "KlirBuild fonctionne-t-il sur mobile ?",
    a: "Oui. KlirBuild est une application web : sur iPhone et iPad, ouvrez-la dans Safari et ajoutez-la à l'écran d'accueil (application web progressive). Sur Android, un fichier APK est téléchargeable depuis la page Téléchargements. KlirBuild n'est pas encore offert sur Google Play ni sous forme d'application iOS native.",
  },
  {
    q: "Où sont hébergées mes données et comment sont-elles protégées ?",
    a: "L'application est servie par Cloudflare et les données sont stockées dans une base PostgreSQL gérée (Neon). Chaque entreprise ne voit que ses propres données, l'accès exige une connexion et des rôles définissent les permissions de chaque utilisateur. Les connexions passent par HTTPS.",
  },
  {
    q: "Comment fonctionnent l'essai de 14 jours et l'annulation ?",
    a: "L'essai gratuit dure 14 jours. Les prix sont en dollars canadiens, taxes applicables en sus. Pour changer de forfait ou annuler, écrivez-nous à Contact@klirline.ca ; nous confirmons la démarche avec vous.",
  },
  {
    q: "Quel est le rôle de l'assistant IA et que fait le module CCQ ?",
    a: "L'assistant IA aide à rédiger et à résumer (soumissions, suivis, notes), mais ses propositions doivent être vérifiées avant usage. Le module CCQ est une aide à la conformité : il ne remplace ni les outils ni les déclarations officielles de la Commission de la construction du Québec.",
  },
];

// ---------------------------------------------------------------------------
// Tarifs publics localisés (fr, en, es, ht). Les montants restent en CAD.
// ---------------------------------------------------------------------------

export type PricingLocale = LocaleCode;

type PricingStrings = {
  perMonth: string;
  orPerYear: (amount: string) => string;
  onQuote: string;
  upToUsers: (n: number) => string;
  activeJobs: (n: number) => string;
  customUsersJobs: string;
  notIncluded: string;
  taglines: Record<SubscriptionPlanId, string>;
  extra: Record<SubscriptionPlanId, { features: string[]; excluded: string[] }>;
  taxNote: string;
  trialNote: string;
  kicker: string;
  title: string;
  intro: (trial: string, tax: string) => string;
  popular: string;
  requestQuote: string;
  startTrial: string;
  pricesInCad: string;
  faqTitle: string;
  ctaTitle: string;
  ctaBody: (trial: string) => string;
  bookDemo: string;
  navHome: string;
  navPricing: string;
  navContact: string;
  navLogin: string;
  homeAria: string;
  metaTitle: string;
  metaDescription: string;
  faq: Array<{ q: string; a: string }>;
};

const PRICING_I18N: Record<PricingLocale, PricingStrings> = {
  fr: {
    perMonth: "/ mois",
    orPerYear: (a) => `ou ${a} / an`,
    onQuote: "Sur devis",
    upToUsers: (n) => `Jusqu'à ${n} utilisateurs`,
    activeJobs: (n) => `${n} chantiers actifs`,
    customUsersJobs: "Utilisateurs et chantiers sur mesure",
    notIncluded: "non inclus",
    taglines: {
      starter: "Pour petites équipes qui démarrent",
      growth: "Le plus populaire pour PME en croissance",
      business: "Opérations avancées et marketing",
      enterprise: "Sur mesure pour grands entrepreneurs",
    },
    extra: EXTRA,
    taxNote: PRICING_TAX_NOTE,
    trialNote: PRICING_TRIAL_NOTE,
    kicker: "Tarifs",
    title: "Des forfaits simples, en dollars canadiens",
    intro: (trial, tax) =>
      `${trial} sur tous les forfaits. ${tax}. L'abonnement annuel revient moins cher que douze mensualités.`,
    popular: "Le plus populaire",
    requestQuote: "Demander un devis",
    startTrial: "Commencer l'essai 14 jours",
    pricesInCad: "Prix en CAD.",
    faqTitle: "Questions fréquentes",
    ctaTitle: "Prêt à essayer KlirBuild ?",
    ctaBody: (trial) => `${trial}, sans engagement de votre part pendant l'essai.`,
    bookDemo: "Réserver une démo",
    navHome: "Accueil",
    navPricing: "Tarifs",
    navContact: "Contact",
    navLogin: "Se connecter",
    homeAria: "Accueil KlirBuild",
    metaTitle: "Tarifs KlirBuild — à partir de 79 $ CAD / mois",
    metaDescription:
      "Tarifs KlirBuild en dollars canadiens : Starter 79 $ / mois, Growth 149 $ / mois, Business 299 $ / mois, Enterprise sur devis. Essai gratuit de 14 jours. Taxes applicables en sus.",
    faq: PRICING_FAQ,
  },
  en: {
    perMonth: "/ month",
    orPerYear: (a) => `or ${a} / year`,
    onQuote: "Custom quote",
    upToUsers: (n) => `Up to ${n} users`,
    activeJobs: (n) => `${n} active jobs`,
    customUsersJobs: "Custom users and jobs",
    notIncluded: "not included",
    taglines: {
      starter: "For small teams getting started",
      growth: "Most popular for growing SMBs",
      business: "Advanced operations and marketing",
      enterprise: "Tailored for large contractors",
    },
    extra: {
      starter: {
        features: ["CRM, quotes and invoices", "Jobs, tasks and documents", "Time clock", "Team chat"],
        excluded: ["Site map", "Meetings and lives", "Expense scanner"],
      },
      growth: {
        features: [
          "Everything in Starter",
          "Site map",
          "Meetings and lives",
          "Payroll and T4",
          "Accounting and expenses",
          "Construction OS and CCQ assistance",
          "AI assistant",
        ],
        excluded: [],
      },
      business: {
        features: ["Everything in Growth", "Automations", "Social media ads", "Priority support"],
        excluded: [],
      },
      enterprise: {
        features: ["Everything in Business", "API access and integrations", "Dedicated support"],
        excluded: [],
      },
    },
    taxNote: "Taxes extra",
    trialNote: "14-day free trial",
    kicker: "Pricing",
    title: "Simple plans, in Canadian dollars",
    intro: (trial, tax) =>
      `${trial} on every plan. ${tax}. Yearly billing costs less than twelve monthly payments.`,
    popular: "Most popular",
    requestQuote: "Request a quote",
    startTrial: "Start the 14-day trial",
    pricesInCad: "Prices in CAD.",
    faqTitle: "Frequently asked questions",
    ctaTitle: "Ready to try KlirBuild?",
    ctaBody: (trial) => `${trial}, with no commitment during the trial.`,
    bookDemo: "Book a demo",
    navHome: "Home",
    navPricing: "Pricing",
    navContact: "Contact",
    navLogin: "Log in",
    homeAria: "KlirBuild home",
    metaTitle: "KlirBuild pricing — from CAD $79 / month",
    metaDescription:
      "KlirBuild pricing in Canadian dollars: Starter $79 / month, Growth $149 / month, Business $299 / month, Enterprise custom quote. 14-day free trial. Taxes extra.",
    faq: [
      {
        q: "How do I get started and set up KlirBuild?",
        a: "Create your account to start the 14-day free trial, then fill in your company profile, your clients and your first jobs. If you prefer guidance, book a 30-minute demo.",
      },
      {
        q: "Can I import my data from Excel?",
        a: "KlirBuild does not yet offer automatic import of Excel or CSV files: clients, jobs and documents are entered in the app. However, several modules (accounting, expenses, CCQ) let you export your data as CSV for your accountant.",
      },
      {
        q: "Does KlirBuild work on mobile?",
        a: "Yes. KlirBuild is a web app: on iPhone and iPad, open it in Safari and add it to the home screen (progressive web app). On Android, an APK file can be downloaded from the Downloads page. KlirBuild is not yet available on Google Play or as a native iOS app.",
      },
      {
        q: "Where is my data hosted and how is it protected?",
        a: "The app is served by Cloudflare and data is stored in a managed PostgreSQL database (Neon). Each company only sees its own data, access requires signing in, and roles define each user's permissions. Connections use HTTPS.",
      },
      {
        q: "How do the 14-day trial and cancellation work?",
        a: "The free trial lasts 14 days. Prices are in Canadian dollars, taxes extra. To change plan or cancel, email us at Contact@klirline.ca; we confirm the process with you.",
      },
      {
        q: "What does the AI assistant do, and what does the CCQ module do?",
        a: "The AI assistant helps write and summarize (quotes, follow-ups, notes), but its suggestions must be checked before use. The CCQ module is a compliance aid: it does not replace the official tools or filings of the Commission de la construction du Québec.",
      },
    ],
  },
  es: {
    perMonth: "/ mes",
    orPerYear: (a) => `o ${a} / año`,
    onQuote: "A cotizar",
    upToUsers: (n) => `Hasta ${n} usuarios`,
    activeJobs: (n) => `${n} obras activas`,
    customUsersJobs: "Usuarios y obras a medida",
    notIncluded: "no incluido",
    taglines: {
      starter: "Para equipos pequeños que empiezan",
      growth: "El más popular para pymes en crecimiento",
      business: "Operaciones avanzadas y marketing",
      enterprise: "A medida para grandes contratistas",
    },
    extra: {
      starter: {
        features: ["CRM, cotizaciones y facturas", "Obras, tareas y documentos", "Fichaje", "Chat de equipo"],
        excluded: ["Mapa de sitios", "Reuniones y directos", "Escáner de gastos"],
      },
      growth: {
        features: [
          "Todo lo de Starter",
          "Mapa de sitios",
          "Reuniones y directos",
          "Nómina y T4",
          "Contabilidad y gastos",
          "Construction OS y ayuda CCQ",
          "Asistente IA",
        ],
        excluded: [],
      },
      business: {
        features: ["Todo lo de Growth", "Automatizaciones", "Anuncios en redes sociales", "Soporte prioritario"],
        excluded: [],
      },
      enterprise: {
        features: ["Todo lo de Business", "Acceso API e integraciones", "Acompañamiento dedicado"],
        excluded: [],
      },
    },
    taxNote: "Impuestos aplicables no incluidos",
    trialNote: "Prueba gratuita de 14 días",
    kicker: "Precios",
    title: "Planes simples, en dólares canadienses",
    intro: (trial, tax) =>
      `${trial} en todos los planes. ${tax}. La suscripción anual cuesta menos que doce mensualidades.`,
    popular: "El más popular",
    requestQuote: "Solicitar una cotización",
    startTrial: "Comenzar la prueba de 14 días",
    pricesInCad: "Precios en CAD.",
    faqTitle: "Preguntas frecuentes",
    ctaTitle: "¿Listo para probar KlirBuild?",
    ctaBody: (trial) => `${trial}, sin compromiso durante la prueba.`,
    bookDemo: "Reservar una demo",
    navHome: "Inicio",
    navPricing: "Precios",
    navContact: "Contacto",
    navLogin: "Iniciar sesión",
    homeAria: "Inicio de KlirBuild",
    metaTitle: "Precios KlirBuild — desde 79 $ CAD / mes",
    metaDescription:
      "Precios KlirBuild en dólares canadienses: Starter 79 $ / mes, Growth 149 $ / mes, Business 299 $ / mes, Enterprise a cotizar. Prueba gratuita de 14 días. Impuestos aplicables no incluidos.",
    faq: [
      {
        q: "¿Cómo empiezo y pongo en marcha KlirBuild?",
        a: "Cree su cuenta para comenzar la prueba gratuita de 14 días y luego complete el perfil de su empresa, sus clientes y sus primeras obras. Si prefiere acompañamiento, reserve una demo de 30 minutos.",
      },
      {
        q: "¿Puedo importar mis datos desde Excel?",
        a: "KlirBuild aún no ofrece importación automática de archivos Excel o CSV: los clientes, obras y documentos se ingresan en la aplicación. En cambio, varios módulos (contabilidad, gastos, CCQ) permiten exportar sus datos en CSV para su contador.",
      },
      {
        q: "¿KlirBuild funciona en móviles?",
        a: "Sí. KlirBuild es una aplicación web: en iPhone y iPad, ábrala en Safari y agréguela a la pantalla de inicio (aplicación web progresiva). En Android, se puede descargar un archivo APK desde la página de Descargas. KlirBuild aún no está disponible en Google Play ni como aplicación iOS nativa.",
      },
      {
        q: "¿Dónde se alojan mis datos y cómo se protegen?",
        a: "La aplicación se sirve desde Cloudflare y los datos se almacenan en una base de datos PostgreSQL gestionada (Neon). Cada empresa solo ve sus propios datos, el acceso requiere iniciar sesión y los roles definen los permisos de cada usuario. Las conexiones usan HTTPS.",
      },
      {
        q: "¿Cómo funcionan la prueba de 14 días y la cancelación?",
        a: "La prueba gratuita dura 14 días. Los precios están en dólares canadienses, impuestos aplicables no incluidos. Para cambiar de plan o cancelar, escríbanos a Contact@klirline.ca; confirmamos el proceso con usted.",
      },
      {
        q: "¿Cuál es el papel del asistente IA y qué hace el módulo CCQ?",
        a: "El asistente IA ayuda a redactar y resumir (cotizaciones, seguimientos, notas), pero sus propuestas deben verificarse antes de usarlas. El módulo CCQ es una ayuda al cumplimiento: no reemplaza las herramientas ni las declaraciones oficiales de la Commission de la construction du Québec.",
      },
    ],
  },
  ht: {
    perMonth: "/ mwa",
    orPerYear: (a) => `oswa ${a} / ane`,
    onQuote: "Sou devi",
    upToUsers: (n) => `Jiska ${n} itilizatè`,
    activeJobs: (n) => `${n} chantye aktif`,
    customUsersJobs: "Itilizatè ak chantye sou mezi",
    notIncluded: "pa enkli",
    taglines: {
      starter: "Pou ti ekip k ap kòmanse",
      growth: "Pi popilè pou PME k ap grandi",
      business: "Operasyon avanse ak maketing",
      enterprise: "Sou mezi pou gwo kontraktè",
    },
    extra: {
      starter: {
        features: ["CRM, deviz ak fakti", "Chantye, tach ak dokiman", "Pwente", "Chat ekip"],
        excluded: ["Kat sit yo", "Reyinyon ak dirèk", "Eskanè depans"],
      },
      growth: {
        features: [
          "Tout sa ki nan Starter",
          "Kat sit yo",
          "Reyinyon ak dirèk",
          "Peye ak T4",
          "Kontablite ak depans",
          "Construction OS ak èd CCQ",
          "Asistan IA",
        ],
        excluded: [],
      },
      business: {
        features: ["Tout sa ki nan Growth", "Otomatizasyon", "Piblisite sou rezo sosyal", "Sipò priyoritè"],
        excluded: [],
      },
      enterprise: {
        features: ["Tout sa ki nan Business", "Aksè API ak entegrasyon", "Akonpayman dedye"],
        excluded: [],
      },
    },
    taxNote: "Taks aplikab anplis",
    trialNote: "Esè gratis 14 jou",
    kicker: "Pri",
    title: "Plan senp, an dola kanadyen",
    intro: (trial, tax) =>
      `${trial} sou tout plan yo. ${tax}. Abònman anyèl la koute mwens pase douz peman chak mwa.`,
    popular: "Pi popilè",
    requestQuote: "Mande yon devi",
    startTrial: "Kòmanse esè 14 jou a",
    pricesInCad: "Pri yo an CAD.",
    faqTitle: "Kesyon yo poze souvan",
    ctaTitle: "Ou pare pou eseye KlirBuild?",
    ctaBody: (trial) => `${trial}, san okenn angajman pandan esè a.`,
    bookDemo: "Rezève yon demo",
    navHome: "Akèy",
    navPricing: "Pri",
    navContact: "Kontak",
    navLogin: "Konekte",
    homeAria: "Akèy KlirBuild",
    metaTitle: "Pri KlirBuild — apati 79 $ CAD / mwa",
    metaDescription:
      "Pri KlirBuild an dola kanadyen : Starter 79 $ / mwa, Growth 149 $ / mwa, Business 299 $ / mwa, Enterprise sou devi. Esè gratis 14 jou. Taks aplikab anplis.",
    faq: [
      {
        q: "Kijan pou m kòmanse epi mete KlirBuild an plas?",
        a: "Kreye kont ou pou kòmanse esè gratis 14 jou a, epi ranpli pwofil antrepriz ou, kliyan ou yo ak premye chantye ou yo. Si ou pito yo gide ou, rezève yon demo 30 minit.",
      },
      {
        q: "Èske m ka enpòte done mwen yo soti nan Excel?",
        a: "KlirBuild poko ofri enpòtasyon otomatik fichye Excel oswa CSV : kliyan, chantye ak dokiman yo antre nan aplikasyon an. Men, plizyè modil (kontablite, depans, CCQ) pèmèt ou ekspòte done ou yo an CSV pou kontab ou.",
      },
      {
        q: "Èske KlirBuild mache sou mobil?",
        a: "Wi. KlirBuild se yon aplikasyon wèb : sou iPhone ak iPad, louvri l nan Safari epi ajoute l sou ekran dakèy la (aplikasyon wèb pwogresif). Sou Android, ou ka telechaje yon fichye APK nan paj Telechajman an. KlirBuild poko disponib sou Google Play ni kòm aplikasyon iOS natif.",
      },
      {
        q: "Ki kote done mwen yo ye epi kijan yo pwoteje?",
        a: "Aplikasyon an pase pa Cloudflare epi done yo estoke nan yon baz done PostgreSQL jere (Neon). Chak antrepriz wè sèlman pwòp done li, aksè a mande koneksyon epi wòl yo defini pèmisyon chak itilizatè. Koneksyon yo pase pa HTTPS.",
      },
      {
        q: "Kijan esè 14 jou a ak anilasyon an fonksyone?",
        a: "Esè gratis la dire 14 jou. Pri yo an dola kanadyen, taks aplikab anplis. Pou chanje plan oswa anile, ekri nou nan Contact@klirline.ca; n ap konfime demach la avèk ou.",
      },
      {
        q: "Ki wòl asistan IA a epi kisa modil CCQ a fè?",
        a: "Asistan IA a ede redije ak rezime (deviz, swivi, nòt), men fòk yo verifye pwopozisyon li yo anvan ou sèvi ak yo. Modil CCQ a se yon èd pou konfòmite : li pa ranplase zouti ni deklarasyon ofisyèl Commission de la construction du Québec.",
      },
    ],
  },
};

export function pricingStrings(locale: unknown): PricingStrings {
  return PRICING_I18N[normalizeLocale(locale)];
}

/** Montants toujours formatés comme en français canadien (« 79 $ », « 1 490 $ ») pour garder le CAD lisible dans les 4 langues. */
function cadFor(_locale: PricingLocale, amount: number) {
  return cad(amount);
}

/** Cartes de tarifs localisées, construites à partir de `subscriptionPlans` (montants CAD identiques). */
export function localizedPricingCards(locale: unknown): PricingCard[] {
  const code = normalizeLocale(locale);
  const s = PRICING_I18N[code];
  return subscriptionPlans.map((p) => {
    const enterprise = p.id === "enterprise";
    return {
      id: p.id,
      name: p.name,
      tagline: s.taglines[p.id] ?? p.tagline,
      monthly: enterprise ? s.onQuote : `${cadFor(code, p.monthlyPrice)} ${s.perMonth}`,
      yearly: enterprise ? null : s.orPerYear(cadFor(code, p.yearlyPrice)),
      features: [
        enterprise ? s.customUsersJobs : s.upToUsers(p.maxUsers),
        ...(enterprise ? [] : [s.activeJobs(p.maxJobs)]),
        ...s.extra[p.id].features,
      ],
      excluded: s.extra[p.id].excluded,
      popular: Boolean(p.popular),
    };
  });
}

export function localizedPricingFaq(locale: unknown): Array<{ q: string; a: string }> {
  return pricingStrings(locale).faq;
}
