import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildPayslipPdf, payslipFilename, toWinAnsi } from "@/lib/payroll/payslip-pdf";

function pdfPlainText(bytes: Uint8Array) {
  const raw = Buffer.from(bytes);
  const chunks: string[] = [];
  const marker = Buffer.from("stream\n");
  let offset = 0;
  while (offset < raw.length) {
    const start = raw.indexOf(marker, offset);
    if (start < 0) break;
    const end = raw.indexOf("\nendstream", start);
    if (end < 0) break;
    const data = raw.subarray(start + marker.length, end);
    try {
      chunks.push(inflateSync(data).toString("latin1"));
    } catch {
      chunks.push(data.toString("latin1"));
    }
    offset = end + 10;
  }
  return chunks
    .join("\n")
    .replace(/<([0-9A-Fa-f]+)>/g, (_match, hex: string) => Buffer.from(hex, "hex").toString("latin1"));
}

const model = {
  companyName: "Construction Érable",
  employeeName: "Sam Chen",
  employeeEmail: "sam@example.com",
  jobTitle: "Ouvrier",
  periodStart: "2026-03-01",
  periodEnd: "2026-03-15",
  regularHours: 40,
  overtimeHours: 2.5,
  grossPay: 1680,
  netPay: 1240.55,
  currency: "CAD",
  paidAt: "2026-03-16T12:00:00.000Z",
  lines: [
    { code: "REG", label: "Régulier (40h)", amount: 1520, type: "earning" as const },
    { code: "OT", label: "Temps supp. (2.5h)", amount: 160, type: "earning" as const },
    { code: "QC", label: "Impôt Québec", amount: -180.25, type: "deduction" as const },
    { code: "E-QPP", label: "RRQ employeur", amount: 90, type: "employer" as const },
  ],
};

describe("buildPayslipPdf", () => {
  it("produit un PDF lisible avec les libellés français", async () => {
    const bytes = await buildPayslipPdf(model);
    expect(Buffer.from(bytes).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    const text = pdfPlainText(bytes);
    expect(text).toContain("Fiche de paie");
    expect(text).toContain("Net à payer");
    expect(text).toContain("1240.55 CAD");
    expect(text).toContain("Impôt Québec");
  });

  it("accepte un nom hors WinAnsi sans échouer", async () => {
    const bytes = await buildPayslipPdf({
      ...model,
      employeeName: "Alex 👷",
      companyName: "KlirBuild",
    });
    expect(bytes.byteLength).toBeGreaterThan(500);
    expect(toWinAnsi("Alex 👷")).toBe("Alex ?");
  });

  it("nomme le fichier sans caractères de chemin", () => {
    expect(payslipFilename("Sam Chen", "2026-03-15")).toBe("fiche-paie-sam-chen-2026-03-15.pdf");
    expect(payslipFilename("../etc/passwd", "nope")).toBe("fiche-paie-etc-passwd-periode.pdf");
  });
});
