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
