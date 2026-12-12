import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type PayslipPdfLine = {
  code: string;
  label: string;
  amount: number;
  type: "earning" | "deduction" | "employer";
};

export type PayslipPdfModel = {
  companyName: string;
  employeeName: string;
  employeeEmail?: string;
  jobTitle?: string;
  periodStart: string;
  periodEnd: string;
  regularHours: number;
  overtimeHours: number;
  grossPay: number;
  netPay: number;
  currency: string;
  paidAt?: string | null;
  lines: PayslipPdfLine[];
};

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;

const INK = rgb(0.12, 0.16, 0.2);
const MUTED = rgb(0.35, 0.4, 0.45);
const BRAND = rgb(0, 0.31, 0.43);
const RULE = rgb(0.86, 0.89, 0.91);
const WHITE = rgb(1, 1, 1);

/** Helvetica in pdf-lib is WinAnsi. Keep Latin-1 and replace the rest. */
export function toWinAnsi(value: string, max = 180) {
  const cleaned = value.replace(/[\u0000-\u001F\u007F-\u009F]/g, " ").replace(/\s+/g, " ").trim();
  let out = "";
  for (const ch of cleaned) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) out += ch;
    else out += "?";
    if (out.length >= max) break;
  }
  return out || "-";
}

function money(amount: number, currency: string) {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? "-" : "";
  return `${sign}${Math.abs(safe).toFixed(2)} ${toWinAnsi(currency, 8)}`;
}

function hours(value: number) {
  const rounded = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

function dateLabel(value: string | null | undefined) {
  if (!value) return "-";
  const day = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : toWinAnsi(value, 20);
}

type DrawCtx = {
  doc: PDFDocument;
  page: PDFPage;
  font: PDFFont;
  bold: PDFFont;
  y: number;
};

function draw(
  page: PDFPage,
  text: string,
  options: {
    x: number;
    y: number;
    size: number;
    font: PDFFont;
    color: ReturnType<typeof rgb>;
  }
) {
  const safe = toWinAnsi(text);
  try {
    page.drawText(safe, options);
  } catch {
    page.drawText(safe.replace(/[^\x20-\x7E]/g, "?") || "-", options);
  }
}

function ensureSpace(ctx: DrawCtx, needed: number) {
  if (ctx.y - needed >= MARGIN) return;
  ctx.page = ctx.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  ctx.y = PAGE_HEIGHT - MARGIN;
}

export function payslipFilename(employeeName: string, periodEnd: string) {
  const slug =
    employeeName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "employe";
  const period = /^\d{4}-\d{2}-\d{2}$/.test(periodEnd.slice(0, 10))
    ? periodEnd.slice(0, 10)
    : "periode";
  return `fiche-paie-${slug}-${period}.pdf`;
}

export async function buildPayslipPdf(model: PayslipPdfModel): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const ctx: DrawCtx = { doc, page, font, bold, y: PAGE_HEIGHT };

  page.drawRectangle({
    x: 0,
    y: PAGE_HEIGHT - 88,
    width: PAGE_WIDTH,
    height: 88,
    color: BRAND,
  });
  draw(page, model.companyName || "Entreprise", {
    x: MARGIN,
    y: PAGE_HEIGHT - 40,
    size: 16,
    font: bold,
    color: WHITE,
  });
  draw(page, "Fiche de paie", {
    x: MARGIN,
    y: PAGE_HEIGHT - 64,
    size: 12,
    font: font,
    color: WHITE,
  });

  ctx.y = PAGE_HEIGHT - 116;
  const meta: [string, string][] = [
    ["Employé", model.employeeName],
    ["Poste", model.jobTitle || "-"],
    ["Courriel", model.employeeEmail || "-"],
    ["Période", `${dateLabel(model.periodStart)} au ${dateLabel(model.periodEnd)}`],
    ["Heures régulières", `${hours(model.regularHours)} h`],
    ["Heures supplémentaires", `${hours(model.overtimeHours)} h`],
    ["Date de paiement", dateLabel(model.paidAt)],
    ["Devise", model.currency || "CAD"],
  ];

  for (const [label, value] of meta) {
    ensureSpace(ctx, 18);
    draw(ctx.page, label, {
      x: MARGIN,
      y: ctx.y,
      size: 9,
      font: font,
      color: MUTED,
    });
    draw(ctx.page, value, {
      x: 220,
      y: ctx.y,
      size: 10,
      font: bold,
      color: INK,
    });
    ctx.y -= 16;
  }

  ctx.y -= 10;
  ensureSpace(ctx, 28);
  draw(ctx.page, "Détail", {
    x: MARGIN,
    y: ctx.y,
    size: 12,
    font: bold,
    color: INK,
  });
  ctx.y -= 8;
  ctx.page.drawLine({
    start: { x: MARGIN, y: ctx.y },
    end: { x: PAGE_WIDTH - MARGIN, y: ctx.y },
    thickness: 1,
    color: RULE,
  });
  ctx.y -= 18;

  const lines = model.lines.length
    ? model.lines
    : [
        {
          code: "BRUT",
          label: "Salaire brut",
          amount: model.grossPay,
          type: "earning" as const,
        },
      ];

  for (const line of lines) {
    ensureSpace(ctx, 16);
    const kind =
      line.type === "earning" ? "Gain" : line.type === "deduction" ? "Retenue" : "Employeur";
    draw(ctx.page, `${line.code}  ${line.label}`, {
      x: MARGIN,
      y: ctx.y,
      size: 9,
      font: font,
      color: INK,
    });
    draw(ctx.page, kind, {
      x: 360,
      y: ctx.y,
      size: 8,
      font: font,
      color: MUTED,
    });
    const amount = money(line.amount, model.currency || "CAD");
    const width = font.widthOfTextAtSize(toWinAnsi(amount), 9);
    draw(ctx.page, amount, {
      x: PAGE_WIDTH - MARGIN - width,
      y: ctx.y,
      size: 9,
      font: bold,
      color: INK,
    });
    ctx.y -= 15;
  }

  ctx.y -= 8;
  ensureSpace(ctx, 64);
  ctx.page.drawRectangle({
    x: MARGIN,
    y: ctx.y - 48,
    width: PAGE_WIDTH - MARGIN * 2,
    height: 58,
    color: rgb(0.95, 0.97, 0.98),
    borderColor: RULE,
    borderWidth: 1,
  });
  draw(ctx.page, "Salaire brut", {
    x: MARGIN + 12,
    y: ctx.y - 4,
    size: 9,
    font: font,
    color: MUTED,
  });
  draw(ctx.page, money(model.grossPay, model.currency || "CAD"), {
    x: MARGIN + 12,
    y: ctx.y - 20,
    size: 12,
    font: bold,
    color: INK,
  });
  draw(ctx.page, "Net à payer", {
    x: 320,
    y: ctx.y - 4,
    size: 9,
    font: font,
    color: MUTED,
  });
  draw(ctx.page, money(model.netPay, model.currency || "CAD"), {
    x: 320,
    y: ctx.y - 20,
    size: 14,
    font: bold,
    color: BRAND,
  });

  if (ctx.y < 72) {
    ctx.page = ctx.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  }
  const footer = "Document généré par KlirBuild. Conservez cette fiche pour vos dossiers.";
  draw(ctx.page, footer, {
    x: MARGIN,
    y: 36,
    size: 8,
    font: font,
    color: MUTED,
  });

  return doc.save();
}
