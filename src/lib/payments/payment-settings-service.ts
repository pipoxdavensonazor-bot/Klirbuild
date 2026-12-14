import { hasDatabase } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db";
import {
  EMPTY_PAYMENT_SETTINGS,
  type PaymentSettingsDto,
} from "@/lib/payments/payment-details";

type Row = {
  interacEmail: string | null;
  interacAutodeposit: boolean;
  interacQuestion: string | null;
  interacAnswer: string | null;
  bankBeneficiary: string | null;
  bankInstitutionName: string | null;
  bankInstitutionNumber: string | null;
  bankTransitNumber: string | null;
  bankAccountNumber: string | null;
  paymentInstructions: string | null;
};

export const paymentSettingsSelect = {
  interacEmail: true,
  interacAutodeposit: true,
  interacQuestion: true,
  interacAnswer: true,
  bankBeneficiary: true,
  bankInstitutionName: true,
  bankInstitutionNumber: true,
  bankTransitNumber: true,
  bankAccountNumber: true,
  paymentInstructions: true,
} as const;

function toDto(row: Row | null): PaymentSettingsDto {
  if (!row) return { ...EMPTY_PAYMENT_SETTINGS };
  return {
    interacEmail: row.interacEmail,
    interacAutodeposit: row.interacAutodeposit,
    interacQuestion: row.interacQuestion,
    interacAnswer: row.interacAnswer,
    bankBeneficiary: row.bankBeneficiary,
    bankInstitutionName: row.bankInstitutionName,
    bankInstitutionNumber: row.bankInstitutionNumber,
    bankTransitNumber: row.bankTransitNumber,
    bankAccountNumber: row.bankAccountNumber,
    paymentInstructions: row.paymentInstructions,
  };
}

/** Lecture limitée à la SEULE entreprise donnée (companyId issu de la session). */
export async function getPaymentSettings(companyId: string): Promise<PaymentSettingsDto> {
  if (!hasDatabase() || !companyId) return { ...EMPTY_PAYMENT_SETTINGS };
  try {
    const row = await prisma.companyPaymentSettings.findUnique({
      where: { companyId },
      select: paymentSettingsSelect,
    });
    return toDto(row);
  } catch {
    // Table pas encore migrée : l'app continue de fonctionner sans bloc « Comment payer ».
    return { ...EMPTY_PAYMENT_SETTINGS };
  }
}

export async function savePaymentSettings(
  companyId: string,
  value: PaymentSettingsDto
): Promise<PaymentSettingsDto> {
  const row = await prisma.companyPaymentSettings.upsert({
    where: { companyId },
    create: { companyId, ...value },
    update: { ...value },
    select: paymentSettingsSelect,
  });
  return toDto(row);
}
