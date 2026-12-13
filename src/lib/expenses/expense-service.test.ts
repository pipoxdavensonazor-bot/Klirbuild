import { beforeEach, describe, expect, it, vi } from "vitest";

type Expense = { id: string; companyId: string; journalEntryId: string | null; taxJournalEntryId: string | null; [k: string]: unknown };
type Entry = { id: string; companyId: string; reference: string; debitAccount: string; creditAccount: string; amount: number };

const state = {
  expenses: [] as Expense[],
  entries: [] as Entry[],
  accounts: new Map<string, { code: string; type: string; balance: number; companyId: string }>(),
};

const match = (row: Record<string, unknown>, where: Record<string, unknown>) =>
  Object.entries(where).every(([k, v]) => {
    if (v && typeof v === "object" && "in" in (v as object)) return ((v as { in: unknown[] }).in).includes(row[k]);
    return row[k] === v;
  });

const tx = {
  companyExpense: {
    findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => state.expenses.find((e) => match(e, where)) ?? null),
    updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const rows = state.expenses.filter((e) => match(e, where));
      rows.forEach((r) => Object.assign(r, data));
      return { count: rows.length };
    }),
    deleteMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      const before = state.expenses.length;
      state.expenses = state.expenses.filter((e) => !match(e, where));
      return { count: before - state.expenses.length };
    }),
  },
  journalEntry: {
    findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => state.entries.filter((e) => match(e, where))),
    create: vi.fn(async ({ data }: { data: Omit<Entry, "id"> }) => {
      const row = { ...data, id: "je_" + (state.entries.length + 1) };
      state.entries.push(row);
      return { id: row.id };
    }),
    deleteMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      state.entries = state.entries.filter((e) => !match(e, where));
      return { count: 1 };
    }),
  },
  ledgerAccount: {
    createMany: vi.fn(async ({ data }: { data: { companyId: string; code: string; type: string }[] }) => {
      for (const d of data) if (!state.accounts.has(d.companyId + ":" + d.code)) state.accounts.set(d.companyId + ":" + d.code, { ...d, balance: 0 });
      return { count: data.length };
    }),
    findMany: vi.fn(async ({ where }: { where: { companyId: string; code: { in: string[] } } }) =>
      where.code.in.map((c) => state.accounts.get(where.companyId + ":" + c)).filter(Boolean)
    ),
    updateMany: vi.fn(async ({ where, data }: { where: { companyId: string; code: string }; data: { balance: { increment: number } } }) => {
      const acc = state.accounts.get(where.companyId + ":" + where.code);
      if (acc) acc.balance = Math.round((acc.balance + data.balance.increment) * 100) / 100;
      return { count: acc ? 1 : 0 };
    }),
  },
};

vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
    get companyExpense() {
      return tx.companyExpense;
    },
  },
}));

import { deleteExpense, postExpenseToAccounting, unpostExpense } from "@/lib/expenses/expense-service";

function seed(companyId: string, id: string) {
  state.expenses.push({
    id, companyId, kind: "purchase", status: "draft", vendorName: "RONA", invoiceNumber: "F-1", expenseDate: "2026-12-10",
    subtotalAmount: 100, taxAmount: 14.98, totalAmount: 114.98, debitAccountCode: "5100", creditAccountCode: "2050",
    journalEntryId: null, taxJournalEntryId: null, category: "materials", paymentMethod: "card",
  });
}

describe("postExpenseToAccounting", () => {
  beforeEach(() => {
    state.expenses = [];
    state.entries = [];
    state.accounts = new Map();
    vi.clearAllMocks();
  });

  it("crée Dr 5100 / Dr 1300 / Cr 2050 une seule fois (idempotent)", async () => {
    seed("co_1", "exp_aaaaaaaa");
    const first = await postExpenseToAccounting("co_1", "exp_aaaaaaaa");
    expect(first).toMatchObject({ created: true });
    const second = await postExpenseToAccounting("co_1", "exp_aaaaaaaa");
    expect(second).toMatchObject({ created: false });
    expect("journalEntryId" in second && "journalEntryId" in first && second.journalEntryId === first.journalEntryId).toBe(true);
    expect(state.entries).toHaveLength(2);
    expect(state.accounts.get("co_1:5100")?.balance).toBe(100);
    expect(state.accounts.get("co_1:1300")?.balance).toBe(14.98);
    expect(state.accounts.get("co_1:2050")?.balance).toBe(114.98);
    expect(state.expenses[0]!.status).toBe("recorded");
  });

  it("isole les entreprises", async () => {
    seed("co_1", "exp_bbbbbbbb");
    const other = await postExpenseToAccounting("co_2", "exp_bbbbbbbb");
    expect(other).toEqual({ error: "Dépense introuvable." });
    expect(state.entries).toHaveLength(0);
    expect(await postExpenseToAccounting("co_1", "../bad")).toEqual({ error: "Dépense introuvable." });
  });

  it("annuler puis supprimer renverse les soldes", async () => {
    seed("co_1", "exp_cccccccc");
    await postExpenseToAccounting("co_1", "exp_cccccccc");
    state.expenses[0]!.project = null;
    state.expenses[0]!.createdAt = new Date();
    await unpostExpense("co_1", "exp_cccccccc").catch(() => null);
    expect(state.entries).toHaveLength(0);
    expect(state.accounts.get("co_1:5100")?.balance).toBe(0);
    expect(state.accounts.get("co_1:2050")?.balance).toBe(0);
    expect(state.expenses[0]!.journalEntryId).toBeNull();
    await postExpenseToAccounting("co_1", "exp_cccccccc");
    const del = await deleteExpense("co_1", "exp_cccccccc");
    expect(del).toEqual({ ok: true, reversedEntries: 2 });
    expect(state.expenses).toHaveLength(0);
    expect(state.accounts.get("co_1:1300")?.balance).toBe(0);
  });
});
