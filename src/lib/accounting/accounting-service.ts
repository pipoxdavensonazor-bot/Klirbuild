import { hasDatabase } from "@/lib/auth/auth-service";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { prisma } from "@/lib/db";

function dec(v: { toNumber(): number } | number) {
  return typeof v === "number" ? v : v.toNumber();
}

export async function listLedgerAccounts(companyId: string) {
  if (!hasDatabase()) return [];
  const rows = await prisma.ledgerAccount.findMany({
    where: { companyId },
    orderBy: { code: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    type: r.type,
    balance: dec(r.balance),
  }));
}

export async function listJournalEntries(companyId: string) {
  if (!hasDatabase()) return [];
  const rows = await prisma.journalEntry.findMany({
    where: { companyId },
    orderBy: { date: "desc" },
    take: 200,
  });
  return rows.map((r) => ({
    id: r.id,
    date: r.date.toISOString().slice(0, 10),
    memo: r.memo,
    reference: r.reference ?? "",
    debitAccount: r.debitAccount,
    creditAccount: r.creditAccount,
    amount: dec(r.amount),
    taxCode: r.taxCode ?? undefined,
    taxAmount: r.taxAmount ? dec(r.taxAmount) : undefined,
  }));
}

export async function createJournalEntry(
  companyId: string,
  input: {
    date: string;
    memo: string;
    debitAccount: string;
    creditAccount: string;
    amount: number;
    reference?: string;
  }
) {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  const row = await prisma.journalEntry.create({
    data: {
      companyId,
      date: new Date(input.date),
      memo: input.memo,
      debitAccount: input.debitAccount,
      creditAccount: input.creditAccount,
      amount: input.amount,
      reference: input.reference ?? null,
    },
  });
  return { entry: { id: row.id } };
}

function roundMoney(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function oneLine(value: string, max: number) {
  return value.replace(/[\r\n\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

const PAYSLIP_REF = /^PAYSLIP:[A-Za-z0-9_-]{8,64}$/;

/**
 * Cash disbursement for a paid payslip: Dr 5000 Payroll expense, Cr 1000 Cash.
 * A second call for the same slip returns the existing journal entry.
 */
export async function recordPayslipPaymentEntry(input: {
  companyId: string;
  payslipId: string;
  employeeName: string;
  netPay: number;
  paidAt: Date;
}) {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(input.payslipId)) {
    return { error: "Fiche de paie introuvable." as const };
  }

  const reference = `PAYSLIP:${input.payslipId}`;
  if (!PAYSLIP_REF.test(reference)) {
    return { error: "Fiche de paie introuvable." as const };
  }

  const amount = roundMoney(Math.max(0, input.netPay));
  const memo = oneLine(`Paiement fiche de paie — ${input.employeeName}`, 180);
  const paidAt = Number.isNaN(input.paidAt.getTime()) ? new Date() : input.paidAt;

  return prisma.$transaction(async (tx) => {
    const slip = await tx.payslip.findFirst({
      where: { id: input.payslipId, companyId: input.companyId },
      select: { paymentJournalId: true },
    });
    if (!slip) return { error: "Fiche de paie introuvable." as const };
    if (slip.paymentJournalId) {
      return { entryId: slip.paymentJournalId, created: false as const };
    }

    const existing = await tx.journalEntry.findFirst({
      where: { companyId: input.companyId, reference },
      select: { id: true },
    });

    let entryId = existing?.id;
    let created = false;
    if (!entryId) {
      const row = await tx.journalEntry.create({
        data: {
          companyId: input.companyId,
          date: paidAt,
          memo,
          reference,
          debitAccount: "5000",
          creditAccount: "1000",
          amount,
        },
        select: { id: true },
      });
      entryId = row.id;
      created = true;
      await tx.ledgerAccount.updateMany({
        where: { companyId: input.companyId, code: "5000" },
        data: { balance: { increment: amount } },
      });
      await tx.ledgerAccount.updateMany({
        where: { companyId: input.companyId, code: "1000" },
        data: { balance: { decrement: amount } },
      });
    }

    const linked = await tx.payslip.updateMany({
      where: {
        id: input.payslipId,
        companyId: input.companyId,
        paymentJournalId: null,
      },
      data: { paymentJournalId: entryId },
    });

    if (linked.count === 0) {
      if (created) {
        await tx.journalEntry.deleteMany({
          where: { id: entryId, companyId: input.companyId, reference },
        });
        await tx.ledgerAccount.updateMany({
          where: { companyId: input.companyId, code: "5000" },
          data: { balance: { decrement: amount } },
        });
        await tx.ledgerAccount.updateMany({
          where: { companyId: input.companyId, code: "1000" },
          data: { balance: { increment: amount } },
        });
      }
      const winner = await tx.payslip.findFirst({
        where: { id: input.payslipId, companyId: input.companyId },
        select: { paymentJournalId: true },
      });
      return {
        entryId: winner?.paymentJournalId ?? entryId,
        created: false as const,
      };
    }

    return { entryId, created };
  });
}
