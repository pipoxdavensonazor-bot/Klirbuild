import { beforeEach, describe, expect, it, vi } from "vitest";

type Entry = { id: string; reference: string };

const state = {
  paymentJournalId: null as string | null,
  entries: [] as Entry[],
};

const tx = {
  payslip: {
    findFirst: vi.fn(async () => ({ paymentJournalId: state.paymentJournalId })),
    updateMany: vi.fn(async (args: { data?: { paymentJournalId?: string } }) => {
      if (state.paymentJournalId) return { count: 0 };
      state.paymentJournalId = args.data?.paymentJournalId ?? null;
      return { count: 1 };
    }),
  },
  journalEntry: {
    findFirst: vi.fn(async (args: { where?: { reference?: string } }) => {
      return state.entries.find((entry) => entry.reference === args.where?.reference) ?? null;
    }),
    create: vi.fn(async (args: { data: { reference: string } }) => {
      const row = { id: `je_${state.entries.length + 1}`, reference: args.data.reference };
      state.entries.push(row);
      return row;
    }),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  },
  ledgerAccount: {
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
};

vi.mock("@/lib/auth/auth-service", () => ({
  hasDatabase: () => true,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
    ledgerAccount: { findMany: vi.fn() },
    journalEntry: { findMany: vi.fn(), create: vi.fn() },
  },
}));

import { recordPayslipPaymentEntry } from "@/lib/accounting/accounting-service";

describe("recordPayslipPaymentEntry", () => {
  beforeEach(() => {
    state.paymentJournalId = null;
    state.entries = [];
    vi.clearAllMocks();
  });

  it("écrit Dr 5000 / Cr 1000 une seule fois pour la même fiche", async () => {
    const input = {
      companyId: "co_1",
      payslipId: "payslip_abc12345",
      employeeName: "Sam Chen",
      netPay: 1200.5,
      paidAt: new Date("2026-03-20T00:00:00.000Z"),
    };

    const first = await recordPayslipPaymentEntry(input);
    expect(first).toEqual({ entryId: "je_1", created: true });
    expect(tx.journalEntry.create).toHaveBeenCalledTimes(1);
    expect(tx.journalEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companyId: "co_1",
          reference: "PAYSLIP:payslip_abc12345",
          debitAccount: "5000",
          creditAccount: "1000",
          amount: 1200.5,
        }),
      })
    );
    expect(tx.ledgerAccount.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: "co_1", code: "5000" },
        data: { balance: { increment: 1200.5 } },
      })
    );
    expect(tx.ledgerAccount.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: "co_1", code: "1000" },
        data: { balance: { decrement: 1200.5 } },
      })
    );

    const second = await recordPayslipPaymentEntry(input);
    expect(second).toEqual({ entryId: "je_1", created: false });
    expect(tx.journalEntry.create).toHaveBeenCalledTimes(1);
    expect(state.entries).toHaveLength(1);
  });
});
