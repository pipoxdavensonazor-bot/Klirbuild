import { hasDatabase } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db";
import { generatePayslip, splitRegularOvertime } from "@/lib/workforce/payroll";
import { getEmployeeTaxConfig } from "@/lib/payroll/employee-service";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { recordPayslipPaymentEntry } from "@/lib/accounting/accounting-service";
import { sendPayslipPdfEmail } from "@/lib/payroll/payslip-email";
import { buildPayslipPdf, payslipFilename, type PayslipPdfLine } from "@/lib/payroll/payslip-pdf";
import { getMarket, type CurrencyCode, type MarketRegionId } from "@/lib/markets/regions";

function dec(v: { toNumber(): number } | number) {
  return typeof v === "number" ? v : v.toNumber();
}

export type PayslipDto = {
  id: string;
  employeeId: string;
  employeeName: string;
  periodStart: string;
  periodEnd: string;
  regularHours: number;
  overtimeHours: number;
  grossPay: number;
  netPay: number;
  status: string;
  currency: string;
  employeeEmail: string;
  generatedAt: string;
  paidAt: string | null;
  emailSentAt: string | null;
  emailError: string | null;
  lines: PayslipPdfLine[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function currencyForRegion(region: string | null | undefined): CurrencyCode {
  const market = getMarket((region || "CA-QC") as MarketRegionId);
  return market.currency;
}

function day(value: Date) {
  return value.toISOString().slice(0, 10);
}

export function parseIsoDate(value: string) {
  if (!ISO_DATE.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  if (date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

function mapLines(value: unknown): PayslipPdfLine[] {
  if (!Array.isArray(value)) return [];
  const lines: PayslipPdfLine[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const type =
      row.type === "earning" || row.type === "deduction" || row.type === "employer"
        ? row.type
        : null;
    if (!type) continue;
    const amount = typeof row.amount === "number" ? row.amount : Number(row.amount);
    if (!Number.isFinite(amount)) continue;
    lines.push({
      code: typeof row.code === "string" ? row.code.slice(0, 32) : "",
      label: typeof row.label === "string" ? row.label.slice(0, 160) : "",
      amount,
      type,
    });
  }
  return lines;
}

function mapPayslip(row: {
  id: string;
  employeeId: string;
  employee: { name: string; email?: string | null };
  periodStart: Date;
  periodEnd: Date;
  regularHours: { toNumber(): number } | number;
  overtimeHours: { toNumber(): number } | number;
  grossPay: { toNumber(): number } | number;
  netPay: { toNumber(): number } | number;
  linesJson: unknown;
  status: string;
  currency?: string | null;
  generatedAt?: Date | null;
  paidAt?: Date | null;
  emailSentAt?: Date | null;
  emailError?: string | null;
}): PayslipDto {
  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeName: row.employee.name,
    employeeEmail: row.employee.email?.trim() ?? "",
    periodStart: day(row.periodStart),
    periodEnd: day(row.periodEnd),
    regularHours: dec(row.regularHours),
    overtimeHours: dec(row.overtimeHours),
    grossPay: dec(row.grossPay),
    netPay: dec(row.netPay),
    status: row.status,
    currency: row.currency?.trim() || "CAD",
    generatedAt: (row.generatedAt ?? row.periodEnd).toISOString(),
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    emailSentAt: row.emailSentAt ? row.emailSentAt.toISOString() : null,
    emailError: row.emailError ?? null,
    lines: mapLines(row.linesJson),
  };
}

export async function listPayslips(companyId: string): Promise<PayslipDto[]> {
  if (!hasDatabase()) return [];
  const rows = await prisma.payslip.findMany({
      where: { companyId },
      include: { employee: { select: { name: true, email: true } } },
      orderBy: { periodStart: "desc" },
      take: 200,
    });
    return rows.map(mapPayslip);
}

export async function listPayrollEmployees(companyId: string) {
  if (!hasDatabase()) return [];
  const rows = await prisma.employeeProfile.findMany({
      where: { companyId, status: "active" },
      orderBy: { name: "asc" },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      hourlyRate: dec(r.hourlyRate),
    jobTitle: r.jobTitle ?? "",
  }));
}

function aggregateHours(
  entries: {
    employeeId: string;
    employee: { name: string; hourlyRate: { toNumber(): number }; overtimeRate: { toNumber(): number }; role: string };
    hoursWorked: { toNumber(): number } | null;
  }[]
) {
  const map = new Map<
    string,
    {
      employeeId: string;
      employeeName: string;
      hourlyRate: number;
      overtimeRate: number;
      role: string;
      hours: number;
    }
  >();

  for (const e of entries) {
    const hours = e.hoursWorked ? dec(e.hoursWorked) : 0;
    if (hours <= 0) continue;
    const prev = map.get(e.employeeId);
    if (prev) {
      prev.hours += hours;
    } else {
      map.set(e.employeeId, {
        employeeId: e.employeeId,
        employeeName: e.employee.name,
        hourlyRate: dec(e.employee.hourlyRate),
        overtimeRate: dec(e.employee.overtimeRate) || dec(e.employee.hourlyRate) * 1.5,
        role: e.employee.role,
        hours,
      });
    }
  }

  return Array.from(map.values()).map((row) => ({
    ...row,
    ...splitRegularOvertime(row.hours),
  }));
}

export async function generatePayslipsFromTimeEntries(
  companyId: string,
  periodStart: string,
  periodEnd: string
) {
  if (!hasDatabase()) {
    return { error: DATABASE_REQUIRED_MESSAGE };
  }

  const start = parseIsoDate(periodStart);
  const endDay = parseIsoDate(periodEnd);
  if (!start || !endDay || endDay < start) {
    return { error: "Période invalide." as const };
  }
  const end = new Date(`${periodEnd}T23:59:59.999Z`);

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { marketRegion: true },
  });
  const currency = currencyForRegion(company?.marketRegion);

  const entries = await prisma.timeEntry.findMany({
    where: {
      companyId,
      clockOutAt: { not: null },
      hoursWorked: { not: null },
      clockInAt: { gte: start, lte: end },
      status: { in: ["approved", "clocked_out", "pending_review"] },
    },
    include: {
      employee: {
        select: { name: true, hourlyRate: true, overtimeRate: true, role: true },
      },
    },
  });

  const aggregated = aggregateHours(entries).filter((r) => r.role !== "COMPANY_ADMIN");
  if (!aggregated.length) {
    return { error: "Aucune heure approuvée pour cette période." as const };
  }

  const existing = await prisma.payslip.findMany({
    where: { companyId, periodStart: start, periodEnd: end },
    select: { employeeId: true },
  });
  const already = new Set(existing.map((row) => row.employeeId));
  const pending = aggregated.filter((row) => !already.has(row.employeeId));
  if (!pending.length) {
    return { error: "Des fiches existent déjà pour cette période." as const };
  }

  const created: PayslipDto[] = [];
  for (const row of pending) {
    const taxConfig = await getEmployeeTaxConfig(companyId, row.employeeId);
    const calc = generatePayslip({
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      hourlyRate: row.hourlyRate,
      overtimeRate: row.overtimeRate,
      regularHours: row.regularHours,
      overtimeHours: row.overtimeHours,
      periodStart,
      periodEnd,
      taxConfig,
    });

    const saved = await prisma.payslip.create({
      data: {
        companyId,
        employeeId: row.employeeId,
        periodStart: start,
        periodEnd: end,
        regularHours: row.regularHours,
        overtimeHours: row.overtimeHours,
        grossPay: calc.grossPay,
        netPay: calc.netPay,
        linesJson: calc.lines,
        status: "draft",
        currency,
      },
      include: { employee: { select: { name: true, email: true } } },
    });
    created.push(mapPayslip(saved));
  }

  return {
    payslips: created,
    count: created.length,
    skipped: aggregated.length - pending.length,
  };
}

export async function approveDraftPayslips(companyId: string) {
  if (!hasDatabase()) {
    return { error: "DATABASE_URL requis." as const };
  }
  const result = await prisma.payslip.updateMany({
    where: { companyId, status: "draft" },
    data: { status: "approved" },
  });
  const payslips = await listPayslips(companyId);
  return { updated: result.count, payslips };
}

export async function approvePayslip(companyId: string, payslipId: string) {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  const result = await prisma.payslip.updateMany({
    where: { companyId, id: payslipId, status: "draft" },
    data: { status: "approved" },
  });
  if (!result.count) return { error: "Brouillon introuvable." as const };
  return { updated: result.count, payslips: await listPayslips(companyId) };
}

type PayslipPayRow = {
  id: string;
  employeeId: string;
  status: string;
  currency: string;
  periodStart: Date;
  periodEnd: Date;
  regularHours: { toNumber(): number } | number;
  overtimeHours: { toNumber(): number } | number;
  grossPay: { toNumber(): number } | number;
  netPay: { toNumber(): number } | number;
  linesJson: unknown;
  paidAt: Date | null;
  employee: { name: string; email: string; jobTitle: string | null };
};

function pdfModel(
  row: PayslipPayRow,
  companyName: string,
  paidAt: Date | null
) {
  return {
    companyName,
    employeeName: row.employee.name,
    employeeEmail: row.employee.email,
    jobTitle: row.employee.jobTitle ?? undefined,
    periodStart: day(row.periodStart),
    periodEnd: day(row.periodEnd),
    regularHours: dec(row.regularHours),
    overtimeHours: dec(row.overtimeHours),
    grossPay: dec(row.grossPay),
    netPay: dec(row.netPay),
    currency: row.currency || "CAD",
    paidAt: paidAt ? paidAt.toISOString() : null,
    lines: mapLines(row.linesJson),
  };
}

async function companyPayslipContext(companyId: string) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true, marketRegion: true },
  });
  return {
    companyName: company?.name?.trim() || "Entreprise",
    currency: currencyForRegion(company?.marketRegion),
  };
}

export type PayslipPayResult = {
  payslipId: string;
  employeeName: string;
  status: "paid" | "already_paid" | "skipped";
  email: "sent" | "simulated" | "failed" | "skipped";
  emailError?: string;
};

async function deliverPaidSlip(
  companyId: string,
  row: PayslipPayRow,
  companyName: string,
  paidAt: Date
): Promise<{ email: "sent" | "simulated" | "failed"; emailError?: string }> {
  try {
    await recordPayslipPaymentEntry({
      companyId,
      payslipId: row.id,
      employeeName: row.employee.name,
      netPay: dec(row.netPay),
      paidAt,
    });
  } catch {
    // Payment already landed. A later call repairs the journal without sending again.
  }

  const sent = await sendPayslipPdfEmail({
    companyId,
    to: row.employee.email,
    ...pdfModel(row, companyName, paidAt),
  });

  if (sent.ok) {
    await prisma.payslip.updateMany({
      where: { id: row.id, companyId },
      data: { emailSentAt: new Date(), emailError: null },
    });
    return {
      email: sent.simulated ? ("simulated" as const) : ("sent" as const),
    };
  }

  const emailError = sent.error.slice(0, 300);
  await prisma.payslip.updateMany({
    where: { id: row.id, companyId },
    data: { emailError },
  });
  return { email: "failed" as const, emailError };
}

export async function payPayslips(companyId: string, payslipId?: string) {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };

  const rows = await prisma.payslip.findMany({
    where: payslipId
      ? { companyId, id: payslipId }
      : { companyId, status: "approved" },
    include: {
      employee: { select: { name: true, email: true, jobTitle: true } },
    },
    orderBy: { employee: { name: "asc" } },
  });

  if (payslipId && rows.length === 0) {
    return { error: "Fiche de paie introuvable." as const };
  }
  if (payslipId && rows[0]?.status === "draft") {
    return { error: "Approuvez la fiche avant de l'enregistrer comme payée." as const };
  }

  const { companyName } = await companyPayslipContext(companyId);
  const results: PayslipPayResult[] = [];
  let paid = 0;
  let alreadyPaid = 0;
  let emailsSent = 0;
  let emailsSimulated = 0;
  let emailsFailed = 0;

  for (const row of rows) {
    if (row.status === "paid") {
      alreadyPaid += 1;
      try {
        await recordPayslipPaymentEntry({
          companyId,
          payslipId: row.id,
          employeeName: row.employee.name,
          netPay: dec(row.netPay),
          paidAt: row.paidAt ?? new Date(),
        });
      } catch {
        // Idempotent repair is best-effort. The slip stays paid.
      }
      results.push({
        payslipId: row.id,
        employeeName: row.employee.name,
        status: "already_paid",
        email: "skipped",
      });
      continue;
    }

    if (row.status !== "approved") {
      results.push({
        payslipId: row.id,
        employeeName: row.employee.name,
        status: "skipped",
        email: "skipped",
      });
      continue;
    }

    const paidAt = new Date();
    const claimed = await prisma.payslip.updateMany({
      where: { id: row.id, companyId, status: "approved" },
      data: { status: "paid", paidAt },
    });
    if (claimed.count === 0) {
      alreadyPaid += 1;
      results.push({
        payslipId: row.id,
        employeeName: row.employee.name,
        status: "already_paid",
        email: "skipped",
      });
      continue;
    }

    paid += 1;
    try {
      const delivery = await deliverPaidSlip(companyId, row, companyName, paidAt);
      if (delivery.email === "failed") emailsFailed += 1;
      else {
        emailsSent += 1;
        if (delivery.email === "simulated") emailsSimulated += 1;
      }
      results.push({
        payslipId: row.id,
        employeeName: row.employee.name,
        status: "paid",
        email: delivery.email,
        emailError: delivery.emailError,
      });
    } catch {
      emailsFailed += 1;
      const emailError = "Paiement enregistré, envoi du courriel interrompu.";
      await prisma.payslip.updateMany({
        where: { id: row.id, companyId },
        data: { emailError },
      });
      results.push({
        payslipId: row.id,
        employeeName: row.employee.name,
        status: "paid",
        email: "failed",
        emailError,
      });
    }
  }

  return {
    paid,
    alreadyPaid,
    emailsSent,
    emailsSimulated,
    emailsFailed,
    results,
    payslips: await listPayslips(companyId),
  };
}

export async function resendPayslipEmail(companyId: string, payslipId: string) {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };

  const row = await prisma.payslip.findFirst({
    where: { id: payslipId, companyId },
    include: {
      employee: { select: { name: true, email: true, jobTitle: true } },
    },
  });
  if (!row) return { error: "Fiche de paie introuvable." as const };
  if (row.status !== "paid") {
    return { error: "Seules les fiches payées peuvent être renvoyées." as const };
  }

  const { companyName } = await companyPayslipContext(companyId);
  const sent = await sendPayslipPdfEmail({
    companyId,
    to: row.employee.email,
    ...pdfModel(row, companyName, row.paidAt),
  });

  if (!sent.ok) {
    await prisma.payslip.updateMany({
      where: { id: row.id, companyId },
      data: { emailError: sent.error.slice(0, 300) },
    });
    return {
      ok: false as const,
      error: sent.error,
      payslips: await listPayslips(companyId),
    };
  }

  await prisma.payslip.updateMany({
    where: { id: row.id, companyId },
    data: { emailSentAt: new Date(), emailError: null },
  });

  return {
    ok: true as const,
    simulated: sent.simulated,
    payslips: await listPayslips(companyId),
  };
}

export async function renderPayslipPdf(
  companyId: string,
  payslipId: string,
  employeeEmail?: string
) {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };

  const row = await prisma.payslip.findFirst({
    where: {
      id: payslipId,
      companyId,
      ...(employeeEmail
        ? { employee: { email: { equals: employeeEmail, mode: "insensitive" as const } } }
        : {}),
    },
    include: {
      employee: { select: { name: true, email: true, jobTitle: true } },
    },
  });
  if (!row) return { error: "Fiche de paie introuvable." as const };

  const { companyName } = await companyPayslipContext(companyId);
  const model = pdfModel(row, companyName, row.paidAt);
  const bytes = await buildPayslipPdf(model);
  return {
    bytes,
    filename: payslipFilename(model.employeeName, model.periodEnd),
  };
}

export async function executePayslipAction(
  companyId: string,
  body: Record<string, unknown>
) {
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "generate") {
    const periodStart =
      typeof body.periodStart === "string" && body.periodStart
        ? body.periodStart
        : new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const periodEnd =
      typeof body.periodEnd === "string" && body.periodEnd
        ? body.periodEnd
        : new Date().toISOString().slice(0, 10);
    return generatePayslipsFromTimeEntries(companyId, periodStart, periodEnd);
  }

  if (action === "approve_drafts") {
    return approveDraftPayslips(companyId);
  }

  if (action === "approve") {
    if (typeof body.payslipId !== "string" || !body.payslipId) {
      return { error: "Fiche requise." as const };
    }
    return approvePayslip(companyId, body.payslipId);
  }

  if (action === "pay") {
    const payslipId = typeof body.payslipId === "string" ? body.payslipId : undefined;
    return payPayslips(companyId, payslipId);
  }

  if (action === "resend") {
    if (typeof body.payslipId !== "string" || !body.payslipId) {
      return { error: "Fiche requise." as const };
    }
    return resendPayslipEmail(companyId, body.payslipId);
  }

  return { error: "Action invalide." as const };
}
