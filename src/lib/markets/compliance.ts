import type { CompliancePackId, MarketRegionId } from "@/lib/markets/regions";
import { getMarket, isCcqMarket } from "@/lib/markets/regions";

export type ComplianceItem = {
  id: string;
  pack: CompliancePackId;
  title: string;
  status: "ok" | "due_soon" | "overdue" | "action";
  dueDate?: string;
  owner: string;
  autoAction?: string;
};

export type CompliancePackMeta = { name: string; description: string };

export const complianceCatalog: Record<CompliancePackId, CompliancePackMeta> = {
  ccq: {
    name: "CCQ (Québec)",
    description:
      "Aide à la conformité : cartes de compétence, heures apprentis, rapports mensuels. Ne remplace pas les outils ni les déclarations officielles de la CCQ.",
  },
  rbq_cnesst: {
    name: "RBQ / CNESST (Québec)",
    description:
      "Licence d'entrepreneur RBQ, cotisations et prévention CNESST, attestations de conformité.",
  },
  wsib: {
    name: "WSIB / OHSA (Ontario)",
    description:
      "WSIB clearance certificates, primes et déclarations ; santé et sécurité au travail (OHSA Ontario).",
  },
  holdback_ca: {
    name: "Construction Act — holdback 10 % (Ontario)",
    description:
      "Retenue légale de 10 %, délais de privilège (lien) et libération de la retenue selon le Construction Act.",
  },
  osha: {
    name: "OSHA (USA)",
    description: "Safety toolbox talks, incident logs (OSHA 300), PPE checks.",
  },
  lien_us: {
    name: "Lien waivers / droits de rétention (USA)",
    description:
      "Preliminary notices, mechanic's lien deadlines, conditional / unconditional lien waivers, retainage releases.",
  },
  vat_caribbean: {
    name: "Taxes locales / TVA Caraïbes",
    description: "Calendrier de déclaration des taxes indirectes locales.",
  },
  hurricane: {
    name: "Normes ouragans / parasismiques",
    description:
      "Préparation saison cyclonique, sécurisation de chantier, exigences de construction résistante aux ouragans et aux séismes.",
  },
  work_permit: {
    name: "Permis de travail / chantier local",
    description:
      "Permis de construire, autorisations de travail et suivi des équipes sur chantier.",
  },
  state_rules: {
    name: "Conformité de l'État",
    description: "Licences d'entrepreneur de l'État, prevailing wage, règles locales.",
  },
  t4: {
    name: "T4 (Canada)",
    description: "Year-end slips and remittances.",
  },
  w2_1099: {
    name: "W-2 / 1099 (USA)",
    description: "Employee vs contractor year-end forms.",
  },
};

/** Libellés adaptés à chaque marché (pays / État / île). */
const marketPackOverrides: Partial<
  Record<MarketRegionId, Partial<Record<CompliancePackId, CompliancePackMeta>>>
> = {
  "CA-QC": {
    t4: {
      name: "T4 / Relevé 1 (Québec)",
      description:
        "Feuillets T4 (fédéral) et Relevé 1 (Québec), retenues à la source et sommaires de fin d'année.",
    },
  },
  "CA-ON": {
    t4: {
      name: "T4 (Ontario)",
      description: "Feuillets T4, retenues à la source ARC et sommaire T4 de fin d'année.",
    },
  },
  "US-FL": {
    hurricane: {
      name: "Florida Building Code / hurricane readiness",
      description:
        "Florida Building Code (wind-borne debris regions, product approvals), hurricane season site securing.",
    },
    state_rules: {
      name: "Florida contractor licensing (DBPR)",
      description:
        "Certified / registered contractor licenses (DBPR), local building permits and inspections.",
    },
    lien_us: {
      name: "Lien waivers / Florida Construction Lien Law",
      description:
        "Notice to Owner (within 45 days), claim of lien deadlines, lien waivers and releases (Fla. Stat. ch. 713).",
    },
  },
  "US-NY": {
    state_rules: {
      name: "New York — licences locales & prevailing wage",
      description:
        "Licences d'entrepreneur locales (NYC DOB, comtés), prevailing wage (NY Labor Law art. 8) sur contrats publics.",
    },
    lien_us: {
      name: "Lien waivers / New York Lien Law",
      description:
        "Mechanic's lien filing deadlines, lien waivers, retainage (NY Lien Law, prompt payment).",
    },
  },
  "US-TX": {
    state_rules: {
      name: "Texas — enregistrements locaux & prevailing wage",
      description:
        "Enregistrements municipaux des entrepreneurs, Texas prevailing wage (Gov. Code ch. 2258) sur contrats publics.",
    },
    lien_us: {
      name: "Lien waivers / Texas mechanic's lien",
      description:
        "Notices of claim, lien affidavits deadlines (Texas Property Code ch. 53), statutory lien waivers.",
    },
  },
  "US-CA": {
    state_rules: {
      name: "California — CSLB licence & prevailing wage",
      description:
        "Licence d'entrepreneur CSLB, prevailing wage DIR sur travaux publics, Cal/OSHA coordination.",
    },
    lien_us: {
      name: "Lien waivers / California mechanics lien",
      description:
        "Preliminary notice (20 days), mechanics lien deadlines, statutory conditional/unconditional lien waivers (Civ. Code § 8132+).",
    },
  },
  "US-GA": {
    state_rules: {
      name: "Georgia — licence d'entrepreneur & règles locales",
      description:
        "Georgia State Licensing Board (general / residential contractor), permis locaux et inspections.",
    },
    lien_us: {
      name: "Lien waivers / Georgia mechanic's lien",
      description:
        "Notice to contractor, lien filing deadlines (O.C.G.A. § 44-14-361), statutory lien waivers.",
    },
  },
  "CB-HT": {
    vat_caribbean: {
      name: "TCA 10 % (Haïti — DGI)",
      description: "Taxe sur le chiffre d'affaires, déclarations mensuelles à la DGI.",
    },
    hurricane: {
      name: "Normes ouragans / parasismiques (Haïti)",
      description:
        "Code national du bâtiment d'Haïti (CNBH), exigences parasismiques et cycloniques, sécurisation de chantier.",
    },
    work_permit: {
      name: "Permis de construire / autorisations de chantier (Haïti)",
      description:
        "Permis de construire municipal, autorisations MTPTC, permis de travail des équipes.",
    },
  },
  "CB-DO": {
    vat_caribbean: {
      name: "ITBIS 18 % (Rep. Dominicana — DGII)",
      description: "Declaraciones mensuales de ITBIS y comprobantes fiscales (DGII).",
    },
    hurricane: {
      name: "Normas huracanes / sísmicas (R-001 / MOPC)",
      description:
        "Reglamento sísmico y de cargas de viento del MOPC, preparación temporada ciclónica.",
    },
    work_permit: {
      name: "Licencia de construcción (MOPC) / permisos de obra",
      description:
        "Licencias de construcción del MOPC, permisos municipales y autorizaciones de trabajo.",
    },
  },
  "CB-JM": {
    vat_caribbean: {
      name: "GCT 15 % (Jamaica — TAJ)",
      description: "General Consumption Tax returns filed with Tax Administration Jamaica.",
    },
    hurricane: {
      name: "Hurricane / seismic standards (Jamaica Building Code)",
      description:
        "Jamaica Building Code wind and seismic provisions, hurricane season site readiness.",
    },
    work_permit: {
      name: "Building permits (Municipal Corporation) / work permits",
      description:
        "Local Municipal Corporation building permits, approvals and crew work permits.",
    },
  },
  "CB-TT": {
    vat_caribbean: {
      name: "VAT 12.5 % (Trinidad & Tobago — IRD)",
      description: "VAT returns filed with the Inland Revenue Division.",
    },
    hurricane: {
      name: "Hurricane / seismic standards (TT building code)",
      description:
        "Trinidad & Tobago building code wind/seismic provisions, site securing in storm season.",
    },
    work_permit: {
      name: "Planning permission & building permits / work permits",
      description:
        "Town and Country Planning permission, regional corporation building permits, work permits for crews.",
    },
  },
  "CB-BB": {
    vat_caribbean: {
      name: "VAT 17.5 % (Barbados — BRA)",
      description: "VAT returns filed with the Barbados Revenue Authority.",
    },
    hurricane: {
      name: "Hurricane / seismic standards (Barbados building code)",
      description:
        "Barbados National Building Code wind provisions, hurricane season site readiness.",
    },
    work_permit: {
      name: "Planning & Development permits / work permits",
      description:
        "Planning and Development Department permits, building approvals and crew work permits.",
    },
  },
  "CB-GD": {
    vat_caribbean: {
      name: "VAT 15 % (Grenada — IRD)",
      description: "VAT returns filed with the Inland Revenue Division.",
    },
    hurricane: {
      name: "Hurricane / seismic standards (OECS Building Code — Grenada)",
      description:
        "OECS Building Code wind and seismic provisions, hurricane season site readiness.",
    },
    work_permit: {
      name: "Planning & building permits (Physical Planning Unit) / work permits",
      description:
        "Physical Planning Unit approvals, building permits and crew work permits.",
    },
  },
  "CB-LC": {
    vat_caribbean: {
      name: "VAT 12.5 % (Saint Lucia — IRD)",
      description: "VAT returns filed with the Inland Revenue Department.",
    },
    hurricane: {
      name: "Hurricane / seismic standards (OECS Building Code — Saint Lucia)",
      description:
        "OECS Building Code wind and seismic provisions, hurricane season site readiness.",
    },
    work_permit: {
      name: "Development Control Authority permits / work permits",
      description:
        "Development Control Authority (DCA) building approvals and crew work permits.",
    },
  },
  "CB-VC": {
    vat_caribbean: {
      name: "VAT 16 % (St. Vincent & the Grenadines — IRD)",
      description: "VAT returns filed with the Inland Revenue Department.",
    },
    hurricane: {
      name: "Hurricane / seismic standards (OECS Building Code — SVG)",
      description:
        "OECS Building Code wind and seismic provisions, hurricane season site readiness.",
    },
    work_permit: {
      name: "Physical Planning building permits / work permits",
      description:
        "Physical Planning Unit building permits, approvals and crew work permits.",
    },
  },
};

/** Packs de conformité du marché, sans jamais exposer la CCQ hors Québec. */
export function compliancePacksForRegion(regionId: MarketRegionId): CompliancePackId[] {
  const market = getMarket(regionId);
  return market.compliance.filter((pack) => pack !== "ccq" || isCcqMarket(market.id));
}

export function compliancePackMeta(
  pack: CompliancePackId,
  regionId: MarketRegionId
): CompliancePackMeta {
  return marketPackOverrides[regionId]?.[pack] ?? complianceCatalog[pack];
}

export function compliancePacksMetaForRegion(
  regionId: MarketRegionId
): Array<CompliancePackMeta & { id: CompliancePackId }> {
  return compliancePacksForRegion(regionId).map((pack) => ({
    id: pack,
    ...compliancePackMeta(pack, regionId),
  }));
}

/** Description de la page /compliance : liste les packs du marché actif uniquement. */
export function complianceDescriptionForRegion(regionId: MarketRegionId): string {
  const market = getMarket(regionId);
  const names = compliancePacksMetaForRegion(regionId).map((p) => p.name);
  return `Packs actifs pour ${market.label} — ${names.join(", ")}.`;
}

export function complianceForRegion(regionId: MarketRegionId): ComplianceItem[] {
  const market = getMarket(regionId);
  const packs = compliancePacksForRegion(regionId);
  const base: ComplianceItem[] = [];
  const has = (p: CompliancePackId) => packs.includes(p);

  if (has("ccq")) {
    base.push(
      {
        id: "ccq_1",
        pack: "ccq",
        title: "Carte CCQ — charpentier (expire)",
        status: "due_soon",
        dueDate: "2026-08-15",
        owner: "HR",
        autoAction: "Notifier employé + bloquer pointage hors conformité",
      },
      {
        id: "ccq_2",
        pack: "ccq",
        title: "Heures apprentis — rapport mensuel",
        status: "action",
        dueDate: "2026-07-31",
        owner: "Manager",
        autoAction: "Générer rapport CCQ depuis pointages",
      }
    );
  }

  if (has("rbq_cnesst")) {
    base.push({
      id: "rbq_1",
      pack: "rbq_cnesst",
      title: "Licence RBQ — renouvellement + attestation CNESST",
      status: "ok",
      dueDate: "2027-01-31",
      owner: "Admin",
    });
  }

  if (has("wsib")) {
    base.push(
      {
        id: "wsib_1",
        pack: "wsib",
        title: "WSIB clearance certificate — sous-traitants",
        status: "due_soon",
        dueDate: "2026-07-20",
        owner: "Admin",
        autoAction: "Demander le certificat à jour avant paiement",
      },
      {
        id: "wsib_2",
        pack: "wsib",
        title: "OHSA Ontario — inspection santé-sécurité mensuelle",
        status: "action",
        dueDate: "2026-07-31",
        owner: "Safety",
      }
    );
  }

  if (has("holdback_ca")) {
    base.push({
      id: "holdback_1",
      pack: "holdback_ca",
      title: "Construction Act — suivi de la retenue légale de 10 %",
      status: "action",
      dueDate: "2026-07-31",
      owner: "Billing",
      autoAction: "Calculer la retenue 10 % sur chaque facture progressive",
    });
  }

  if (has("osha")) {
    base.push(
      {
        id: "osha_1",
        pack: "osha",
        title: "Weekly toolbox talk — fall protection",
        status: "action",
        dueDate: "2026-07-11",
        owner: "Site lead",
        autoAction: "Créer tâche + checklist PPE auto",
      },
      {
        id: "osha_2",
        pack: "osha",
        title: "OSHA 300 log — Q2 review",
        status: "ok",
        dueDate: "2026-07-15",
        owner: "Safety",
      }
    );
  }

  if (has("lien_us")) {
    base.push({
      id: "lien_1",
      pack: "lien_us",
      title: `${market.id === "US-FL" ? "Notice to Owner" : "Preliminary notice"} + lien waiver — chantier en cours`,
      status: "due_soon",
      dueDate: "2026-07-20",
      owner: "Billing",
      autoAction: "Envoyer notice + joindre au dossier chantier",
    });
  }

  if (has("state_rules")) {
    base.push({
      id: "state_1",
      pack: "state_rules",
      title: `${compliancePackMeta("state_rules", market.id).name} — vérification`,
      status: "ok",
      dueDate: "2026-12-31",
      owner: "Admin",
    });
  }

  if (has("vat_caribbean")) {
    base.push({
      id: "vat_1",
      pack: "vat_caribbean",
      title: `${market.taxLines[0]?.name ?? "VAT"} return — période courante`,
      status: "action",
      dueDate: "2026-07-28",
      owner: "Accounting",
      autoAction: "Préparer brouillon TVA depuis factures",
    });
  }

  if (has("hurricane")) {
    base.push({
      id: "hur_1",
      pack: "hurricane",
      title:
        market.id === "US-FL"
          ? "Florida Building Code — hurricane readiness checklist"
          : "Préparation saison — checklist normes ouragans / parasismiques",
      status: "due_soon",
      dueDate: "2026-07-15",
      owner: "Ops",
      autoAction: "Alerte SMS équipes + pause pointage si vent > seuil",
    });
  }

  if (has("work_permit")) {
    base.push({
      id: "wp_1",
      pack: "work_permit",
      title: `${compliancePackMeta("work_permit", market.id).name} — échéance`,
      status: "overdue",
      dueDate: "2026-07-05",
      owner: "HR",
      autoAction: "Bloquer affectation chantier + notifier admin",
    });
  }

  if (has("w2_1099")) {
    base.push({
      id: "w2_1",
      pack: "w2_1099",
      title: "1099 contractor classification audit",
      status: "action",
      dueDate: "2026-07-30",
      owner: "Payroll",
      autoAction: "Flag misclassified vendors from AP",
    });
  }

  if (has("t4")) {
    base.push({
      id: "t4_1",
      pack: "t4",
      title:
        market.id === "CA-QC"
          ? "Préparation T4 / Relevé 1 — année fiscale"
          : "Préparation T4 — année fiscale",
      status: "ok",
      dueDate: "2027-02-28",
      owner: "Payroll",
    });
  }

  return base;
}
