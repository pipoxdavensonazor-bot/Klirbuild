/** Fenêtre « expire bientôt » pour RBQ, assurance, CNESST et Revenu Québec. */
export const COMPLIANCE_SOON_DAYS = 30;

export const COMPLIANCE_DOCUMENTS = [
  "rbq",
  "insurance",
  "cnesst",
  "revenuQuebec",
] as const;

export type ComplianceDocumentKey = (typeof COMPLIANCE_DOCUMENTS)[number];

export type DocumentCompliance =
  | "compliant"
  | "expiring_soon"
  | "expired"
  | "missing";

export type SubcontractorOperationalStatus = "active" | "suspended" | "inactive";

export type ComplianceDateInput = {
  rbqExpiryDate: Date | null;
  insuranceExpiryDate: Date | null;
  cnesstExpiryDate: Date | null;
  revenuQuebecExpiryDate: Date | null;
  status: SubcontractorOperationalStatus;
};

export const DOCUMENT_LABELS: Record<ComplianceDocumentKey, string> = {
  rbq: "Licence RBQ",
  insurance: "Assurance responsabilité",
  cnesst: "Attestation CNESST",
  revenuQuebec: "Attestation Revenu Québec",
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(value: string): Date | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function toIsoDate(value: Date | null | undefined): string | null {
  if (!value || Number.isNaN(value.getTime())) return null;
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addUtcDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** Date absente = manquant. Avant aujourd'hui = expiré. Dans les 30 jours = bientôt. */
export function documentCompliance(
  expiry: Date | null | undefined,
  today: Date
): DocumentCompliance {
  if (!expiry || Number.isNaN(expiry.getTime())) return "missing";
  const todayStart = startOfUtcDay(today);
  const expiryStart = startOfUtcDay(expiry);
  if (expiryStart.getTime() < todayStart.getTime()) return "expired";
  const soonLimit = addUtcDays(todayStart, COMPLIANCE_SOON_DAYS);
  if (expiryStart.getTime() <= soonLimit.getTime()) return "expiring_soon";
  return "compliant";
}

const STATUS_RANK: Record<DocumentCompliance, number> = {
  compliant: 0,
  expiring_soon: 1,
  missing: 2,
  expired: 3,
};

export function worstCompliance(statuses: DocumentCompliance[]): DocumentCompliance {
  let worst: DocumentCompliance = "compliant";
  for (const status of statuses) {
    if (STATUS_RANK[status] > STATUS_RANK[worst]) worst = status;
  }
  return worst;
}

export type ComplianceAssessment = {
  overall: DocumentCompliance;
  blocksPayment: boolean;
  documents: Record<ComplianceDocumentKey, DocumentCompliance>;
  blockingReasons: string[];
  cautionReasons: string[];
};

const DATE_FIELDS: Record<ComplianceDocumentKey, keyof ComplianceDateInput> = {
  rbq: "rbqExpiryDate",
  insurance: "insuranceExpiryDate",
  cnesst: "cnesstExpiryDate",
  revenuQuebec: "revenuQuebecExpiryDate",
};

function reasonFor(
  label: string,
  status: DocumentCompliance,
  expiry: Date | null
): { blocking?: string; caution?: string } {
  const iso = toIsoDate(expiry);
  if (status === "expired") {
    return { blocking: iso ? `${label} expirée le ${iso}.` : `${label} expirée.` };
  }
  if (status === "missing") return { blocking: `${label} manquante.` };
  if (status === "expiring_soon") {
    return { caution: iso ? `${label} expire le ${iso}.` : `${label} expire bientôt.` };
  }
  return {};
}

export function assessCompliance(
  input: ComplianceDateInput,
  today: Date
): ComplianceAssessment {
  const documents = {
    rbq: documentCompliance(input.rbqExpiryDate, today),
    insurance: documentCompliance(input.insuranceExpiryDate, today),
    cnesst: documentCompliance(input.cnesstExpiryDate, today),
    revenuQuebec: documentCompliance(input.revenuQuebecExpiryDate, today),
  } satisfies Record<ComplianceDocumentKey, DocumentCompliance>;

  const blockingReasons: string[] = [];
  const cautionReasons: string[] = [];
  for (const key of COMPLIANCE_DOCUMENTS) {
    const expiry = input[DATE_FIELDS[key]];
    const reason = reasonFor(
      DOCUMENT_LABELS[key],
      documents[key],
      expiry instanceof Date ? expiry : null
    );
    if (reason.blocking) blockingReasons.push(reason.blocking);
    if (reason.caution) cautionReasons.push(reason.caution);
  }
  if (input.status === "suspended") blockingReasons.push("Sous-traitant suspendu.");
  if (input.status === "inactive") blockingReasons.push("Sous-traitant inactif.");

  return {
    overall: worstCompliance([
      documents.rbq,
      documents.insurance,
      documents.cnesst,
      documents.revenuQuebec,
    ]),
    blocksPayment: blockingReasons.length > 0,
    documents,
    blockingReasons,
    cautionReasons,
  };
}

export type ComplianceAlert = {
  subcontractorId: string;
  companyName: string;
  trade: string;
  severity: "block" | "caution";
  message: string;
};

export type ComplianceSummary = {
  total: number;
  compliant: number;
  expiringSoon: number;
  expired: number;
  missing: number;
  blocked: number;
  alerts: ComplianceAlert[];
};

export type ComplianceSummarySource = ComplianceDateInput & {
  id: string;
  companyName: string;
  trade: string;
};

export function summarizeCompliance(
  rows: ComplianceSummarySource[],
  today: Date
): ComplianceSummary {
  const summary: ComplianceSummary = {
    total: rows.length,
    compliant: 0,
    expiringSoon: 0,
    expired: 0,
    missing: 0,
    blocked: 0,
    alerts: [],
  };

  for (const row of rows) {
    const assessment = assessCompliance(row, today);
    if (assessment.overall === "compliant") summary.compliant += 1;
    else if (assessment.overall === "expiring_soon") summary.expiringSoon += 1;
    else if (assessment.overall === "expired") summary.expired += 1;
    else summary.missing += 1;
    if (assessment.blocksPayment) summary.blocked += 1;

    for (const message of assessment.blockingReasons) {
      summary.alerts.push({
        subcontractorId: row.id,
        companyName: row.companyName,
        trade: row.trade,
        severity: "block",
        message,
      });
    }
    for (const message of assessment.cautionReasons) {
      summary.alerts.push({
        subcontractorId: row.id,
        companyName: row.companyName,
        trade: row.trade,
        severity: "caution",
        message,
      });
    }
  }

  summary.alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "block" ? -1 : 1;
    const byName = a.companyName.localeCompare(b.companyName, "fr");
    if (byName !== 0) return byName;
    return a.message.localeCompare(b.message, "fr");
  });

  return summary;
}
