import type { ComplianceAssessment, ComplianceSummary, SubcontractorOperationalStatus } from "@/lib/construction/subcontractor-compliance";
import type { BillPaymentStatus } from "@/lib/construction/subcontractor-holdback";

export type SubcontractorRecord = {
  id: string;
  companyName: string;
  trade: string;
  contactName: string;
  email: string;
  phone: string;
  rbqLicenseNumber: string;
  rbqExpiryDate: string | null;
  insurancePolicyNumber: string;
  insuranceExpiryDate: string | null;
  cnesstCertNumber: string;
  cnesstExpiryDate: string | null;
  revenuQuebecExpiryDate: string | null;
  holdbackRate: number;
  status: SubcontractorOperationalStatus;
  notes: string;
  compliance: ComplianceAssessment;
};

export type SubcontractorBillRecord = {
  id: string;
  subcontractorId: string;
  subcontractorName: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  number: string;
  description: string;
  grossAmount: number;
  holdbackRate: number;
  holdbackAmount: number;
  netPayable: number;
  status: BillPaymentStatus;
  holdbackReleasedAt: string | null;
  compliance: ComplianceAssessment;
};

export type HoldbackTotals = {
  unreleasedAmount: number;
  unreleasedCount: number;
  releasedAmount: number;
};

export type ConstructionJobOption = {
  id: string;
  number: string;
  name: string;
};

export type { ComplianceSummary };
