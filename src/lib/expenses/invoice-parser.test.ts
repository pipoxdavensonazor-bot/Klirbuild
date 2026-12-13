import { describe, expect, it } from "vitest";
import { extractAmounts, findDate, parseInvoiceText } from "@/lib/expenses/invoice-parser";

describe("parseInvoiceText", () => {
  it("lit une facture RONA en français (achat de matériaux, TPS + TVQ)", () => {
    const r = parseInvoiceText([
      "RONA inc.",
      "1234 boul. Taschereau, Longueuil QC",
      "Facture no: F-2026-0042",
      "Date : 10/12/2026",
      "Contreplaqué 3/4  4 x 45,00   180,00",
      "Sous-total 1 234,56 $",
      "TPS 5 %   61,73",
      "TVQ 9,975 %   123,15",
      "TPS # 123456789 RT0001",
      "Total à payer   1 419,44 $",
    ].join("\n"));
    expect(r.vendorName).toBe("RONA");
    expect(r.suggestedKind).toBe("purchase");
    expect(r.suggestedCategory).toBe("materials");
    expect(r.invoiceNumber).toBe("F-2026-0042");
    expect(r.expenseDate).toBe("2026-12-10");
    expect(r.subtotalAmount).toBe(1234.56);
    expect(r.gstAmount).toBe(61.73);
    expect(r.qstAmount).toBe(123.15);
    expect(r.taxAmount).toBe(184.88);
    expect(r.totalAmount).toBe(1419.44);
    expect(r.currency).toBe("CAD");
    expect(r.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("lit un reçu Home Depot en anglais (MM/DD/YY)", () => {
    const r = parseInvoiceText([
      "THE HOME DEPOT #7051",
      "Invoice # 70510045",
      "12/03/26",
      "SUBTOTAL 200.00",
      "GST 10.00",
      "QST 19.95",
      "TOTAL 229.95",
    ].join("\n"));
    expect(r.vendorName).toBe("Home Depot");
    expect(r.suggestedKind).toBe("purchase");
    expect(r.invoiceNumber).toBe("70510045");
    expect(r.totalAmount).toBe(229.95);
    expect(r.taxAmount).toBe(29.95);
    expect(r.expenseDate).toMatch(/^2026-/);
  });

  it("classe le carburant en dépense", () => {
    const r = parseInvoiceText("Petro-Canada\nDiesel 52,300 L\nDate: 2026-11-28\nTotal 98,12 $\nTPS incluse 4,27\nTVQ incluse 8,51");
    expect(r.vendorName).toBe("Petro-Canada");
    expect(r.suggestedKind).toBe("expense");
    expect(r.suggestedCategory).toBe("fuel");
    expect(r.expenseDate).toBe("2026-11-28");
    expect(r.totalAmount).toBe(98.12);
    expect(r.taxAmount).toBe(12.78);
    expect(r.subtotalAmount).toBe(85.34);
  });

  it("reconnaît Hydro-Québec et les dates en mois français", () => {
    const r = parseInvoiceText("Hydro-Québec\nDate de facturation : 3 décembre 2026\nMontant total 145,90 $");
    expect(r.vendorName).toBe("Hydro-Québec");
    expect(r.suggestedCategory).toBe("utilities");
    expect(r.expenseDate).toBe("2026-12-03");
    expect(r.totalAmount).toBe(145.9);
  });

  it("devine un fournisseur inconnu et une catégorie par mots-clés", () => {
    const r = parseInvoiceText("Fournitures Dupont Ltée\nFacture 2026-889\nPapier et encre pour imprimante\nTotal 57,49");
    expect(r.vendorName).toBe("Fournitures Dupont Ltée");
    expect(r.suggestedCategory).toBe("office");
    expect(r.totalAmount).toBe(57.49);
  });

  it("détecte le USD", () => {
    expect(parseInvoiceText("GitHub Inc\nInvoice INV-778\nTotal 21.00 USD").currency).toBe("USD");
  });

  it("renvoie une extraction vide sans planter sur du texte vide ou bruité", () => {
    expect(parseInvoiceText("").fieldsFound).toEqual([]);
    expect(parseInvoiceText("!!!!\n????").totalAmount).toBeNull();
  });

  it("reste rapide sur des entrées hostiles (ReDoS)", () => {
    const hostile = ("1,".repeat(20000) + "\n" + "a ".repeat(30000) + "\n" + "9".repeat(50000) + "%").slice(0, 200000);
    const start = Date.now();
    parseInvoiceText(hostile);
    parseInvoiceText("facture ".repeat(10000));
    expect(Date.now() - start).toBeLessThan(1500);
  });
});

describe("extractAmounts / findDate", () => {
  it("ignore les pourcentages et gère les séparateurs", () => {
    expect(extractAmounts("TVQ 9,975 % 24,94").map((a) => a.value)).toEqual([24.94]);
    expect(extractAmounts("Total 1,234.56").map((a) => a.value)).toEqual([1234.56]);
    expect(extractAmounts("Total 1 234,56").map((a) => a.value)).toEqual([1234.56]);
  });
  it("valide les dates", () => {
    expect(findDate("date 2026-02-30", false)).toBeNull();
    expect(findDate("le 1er mars 2026", false)).toBe("2026-03-01");
    expect(findDate("dec 5, 2026", true)).toBe("2026-12-05");
    expect(findDate("25/12/2026", true)).toBe("2026-12-25");
  });
});
