import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import { extractPdfText } from "@/lib/expenses/pdf-text";
import { runInvoiceScan } from "@/lib/expenses/scan-service";
import { coerceVisionJson, visionProviders } from "@/lib/expenses/vision-extract";

function pdfWith(content: string, compress: boolean): Uint8Array {
  const body = compress ? deflateSync(Buffer.from(content, "latin1")) : Buffer.from(content, "latin1");
  const head = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Length " + body.length + (compress ? " /Filter /FlateDecode" : "") + " >>\nstream\n", "latin1");
  const tail = Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1");
  return new Uint8Array(Buffer.concat([head, body, tail]));
}

const CONTENT = "BT /F1 12 Tf 50 750 Td (RONA) Tj 0 -14 Td (Facture no: F-77) Tj 0 -14 Td (Date: 2026-12-01) Tj 0 -14 Td [(Sous-total ) -50 (100,00)] TJ 0 -14 Td (TPS 5,00) Tj 0 -14 Td (TVQ 9,98) Tj 0 -14 Td (Total 114,98) Tj ET";

describe("extractPdfText", () => {
  it("lit un flux texte non compressé et FlateDecode", async () => {
    for (const compress of [false, true]) {
      const text = await extractPdfText(pdfWith(CONTENT, compress));
      expect(text).toContain("RONA");
      expect(text).toContain("Total 114,98");
    }
  });
  it("retourne vide pour un non-PDF", async () => {
    expect(await extractPdfText(new Uint8Array([1, 2, 3, 4, 5, 6]))).toBe("");
  });
});

describe("runInvoiceScan", () => {
  it("PDF sans clé IA → lecteur local", async () => {
    const r = await runInvoiceScan({ bytes: pdfWith(CONTENT, true), mimeType: "application/pdf", rawText: "", env: {} });
    expect(r.mode).toBe("text_parser");
    expect(r.extraction?.totalAmount).toBe(114.98);
    expect(r.extraction?.suggestedKind).toBe("purchase");
  });
  it("photo sans clé IA → saisie assistée, sans erreur", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const r = await runInvoiceScan({ bytes: jpeg, mimeType: "image/jpeg", rawText: "", env: {} });
    expect(r.mode).toBe("manual_assist");
    expect(r.extraction).toBeNull();
  });
  it("texte collé → lecteur local", async () => {
    const r = await runInvoiceScan({ bytes: null, mimeType: null, rawText: "Shell\nEssence\nTotal 80,00", env: {} });
    expect(r.mode).toBe("text_parser");
    expect(r.extraction?.suggestedCategory).toBe("fuel");
  });
});

describe("vision helpers", () => {
  it("détecte les fournisseurs configurés", () => {
    expect(visionProviders({})).toEqual([]);
    expect(visionProviders({ OPENAI_API_KEY: "x", GEMINI_API_KEY: "y", OPENROUTER_API_KEY: "z" })).toEqual(["openai", "gemini"]);
  });
  it("assainit le JSON du modèle", () => {
    const r = coerceVisionJson('Voici: {"vendorName":"<b>RONA</b>","expenseDate":"2026-12-40","totalAmount":"114.98","gstAmount":5,"qstAmount":9.98,"suggestedKind":"hack","suggestedCategory":"materials","confidence":7}');
    expect(r?.vendorName).toBe("bRONA/b");
    expect(r?.expenseDate).toBeNull();
    expect(r?.totalAmount).toBe(114.98);
    expect(r?.taxAmount).toBe(14.98);
    expect(r?.suggestedKind).toBe("expense");
    expect(r?.confidence).toBe(1);
    expect(coerceVisionJson("pas de json")).toBeNull();
  });
});
