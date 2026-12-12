import {
  parseIsoDate,
  type SubcontractorOperationalStatus,
} from "@/lib/construction/subcontractor-compliance";
import {
  DEFAULT_HOLDBACK_RATE,
  parseHoldbackRate,
  parseMoney,
  type BillPaymentStatus,
} from "@/lib/construction/subcontractor-holdback";

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PHONE = /^[0-9+().\-\s]{1,40}$/;
const BILL_NUMBER = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/;
export const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;

const OPERATIONAL: readonly SubcontractorOperationalStatus[] = [
  "active",
  "suspended",
  "inactive",
];
const BILL_STATUSES: readonly BillPaymentStatus[] = ["pending", "approved", "paid"];

export type SubcontractorInput = {
  companyName: string;
  trade: string;
  contactName: string;
  email: string;
  phone: string;
  rbqLicenseNumber: string;
  rbqExpiryDate: Date | null;
  insurancePolicyNumber: string;
  insuranceExpiryDate: Date | null;
  cnesstCertNumber: string;
  cnesstExpiryDate: Date | null;
  revenuQuebecExpiryDate: Date | null;
  holdbackRate: number;
  status: SubcontractorOperationalStatus;
  notes: string;
};

export type SubcontractorBillInput = {
  subcontractorId: string;
  jobId: string;
  number: string | null;
  description: string;
  grossAmount: number;
  holdbackRate: number | null;
  status: BillPaymentStatus;
  acknowledgeRisk: boolean;
};

export type InputError = { error: string };

function cleanText(value: unknown, max: number, required: boolean): string | null {
  if (value === undefined || value === null || value === "") {
    return required ? null : "";
  }
  if (typeof value !== "string") return null;
  const cleaned = value.replace(CONTROL_CHARS, "").trim();
  if (required && cleaned.length === 0) return null;
  if (cleaned.length > max) return null;
  return cleaned;
}

function cleanDate(value: unknown): Date | null | InputError {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return { error: "Date invalide." };
  const parsed = parseIsoDate(value.trim());
  if (!parsed) return { error: "Utilisez une date AAAA-MM-JJ." };
  return parsed;
}

function isInputError(value: Date | null | InputError): value is InputError {
  return value !== null && typeof value === "object" && "error" in value;
}

export function parseSubcontractorInput(body: unknown): SubcontractorInput | InputError {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Requête invalide." };
  }
  const record = body as Record<string, unknown>;
  const companyName = cleanText(record.companyName, 160, true);
  if (!companyName) return { error: "Le nom de l'entreprise est requis (160 caractères max)." };
  const trade = cleanText(record.trade, 80, true);
  if (!trade) return { error: "Le corps de métier est requis (80 caractères max)." };
  const contactName = cleanText(record.contactName, 120, false);
  if (contactName === null) return { error: "Nom du contact invalide." };
  const emailRaw = cleanText(record.email, 254, false);
  if (emailRaw === null) return { error: "Courriel invalide." };
  const email = emailRaw.toLowerCase();
  if (email && !EMAIL.test(email)) return { error: "Courriel invalide." };
  const phone = cleanText(record.phone, 40, false);
  if (phone === null) return { error: "Téléphone invalide." };
  if (phone && !PHONE.test(phone)) return { error: "Téléphone invalide." };

  const rbqLicenseNumber = cleanText(record.rbqLicenseNumber, 40, false);
  const insurancePolicyNumber = cleanText(record.insurancePolicyNumber, 40, false);
  const cnesstCertNumber = cleanText(record.cnesstCertNumber, 40, false);
  if (rbqLicenseNumber === null || insurancePolicyNumber === null || cnesstCertNumber === null) {
    return { error: "Numéro de licence ou de police invalide." };
  }

  const rbqExpiryDate = cleanDate(record.rbqExpiryDate);
  const insuranceExpiryDate = cleanDate(record.insuranceExpiryDate);
  const cnesstExpiryDate = cleanDate(record.cnesstExpiryDate);
  const revenuQuebecExpiryDate = cleanDate(record.revenuQuebecExpiryDate);
  if (isInputError(rbqExpiryDate)) return rbqExpiryDate;
  if (isInputError(insuranceExpiryDate)) return insuranceExpiryDate;
  if (isInputError(cnesstExpiryDate)) return cnesstExpiryDate;
  if (isInputError(revenuQuebecExpiryDate)) return revenuQuebecExpiryDate;

  const holdbackRate = parseHoldbackRate(record.holdbackRate, DEFAULT_HOLDBACK_RATE);
  if (holdbackRate === null) {
    return { error: "La retenue doit être un pourcentage entre 0 et 100, avec au plus deux décimales." };
  }

  const statusRaw = record.status === undefined || record.status === "" ? "active" : record.status;
  if (typeof statusRaw !== "string" || !OPERATIONAL.includes(statusRaw as SubcontractorOperationalStatus)) {
    return { error: "Statut invalide." };
  }

  const notes = cleanText(record.notes, 4000, false);
  if (notes === null) return { error: "Les notes dépassent 4000 caractères." };

  return {
    companyName,
    trade,
    contactName,
    email,
    phone,
    rbqLicenseNumber,
    rbqExpiryDate,
    insurancePolicyNumber,
    insuranceExpiryDate,
    cnesstCertNumber,
    cnesstExpiryDate,
    revenuQuebecExpiryDate,
    holdbackRate,
    status: statusRaw as SubcontractorOperationalStatus,
    notes,
  };
}

export function parseSubcontractorBillInput(body: unknown): SubcontractorBillInput | InputError {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Requête invalide." };
  }
  const record = body as Record<string, unknown>;
  const subcontractorId = cleanText(record.subcontractorId, 64, true);
  const jobId = cleanText(record.jobId, 64, true);
  if (
    !subcontractorId ||
    !jobId ||
    !RECORD_ID.test(subcontractorId) ||
    !RECORD_ID.test(jobId)
  ) {
    return { error: "Le sous-traitant et le chantier sont requis." };
  }

  let number: string | null = null;
  if (record.number !== undefined && record.number !== null && record.number !== "") {
    const cleaned = cleanText(record.number, 40, true);
    if (!cleaned || !BILL_NUMBER.test(cleaned)) {
      return { error: "Numéro de facture invalide." };
    }
    number = cleaned;
  }

  const description = cleanText(record.description, 300, false);
  if (description === null) return { error: "La description dépasse 300 caractères." };

  const grossAmount = parseMoney(record.grossAmount);
  if (grossAmount === null) return { error: "Montant brut invalide." };

  const holdbackRate =
    record.holdbackRate === undefined || record.holdbackRate === null || record.holdbackRate === ""
      ? null
      : parseHoldbackRate(record.holdbackRate);
  if (holdbackRate === null && record.holdbackRate !== undefined && record.holdbackRate !== null && record.holdbackRate !== "") {
    return { error: "La retenue doit être un pourcentage entre 0 et 100, avec au plus deux décimales." };
  }

  const statusRaw = record.status === undefined || record.status === "" ? "pending" : record.status;
  if (typeof statusRaw !== "string" || !BILL_STATUSES.includes(statusRaw as BillPaymentStatus)) {
    return { error: "Statut de facture invalide." };
  }

  return {
    subcontractorId,
    jobId,
    number,
    description,
    grossAmount,
    holdbackRate,
    status: statusRaw as BillPaymentStatus,
    acknowledgeRisk: record.acknowledgeRisk === true,
  };
}

export function readAcknowledgeRisk(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  return (body as Record<string, unknown>).acknowledgeRisk === true;
}
