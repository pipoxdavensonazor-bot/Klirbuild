import { describe, expect, it } from "vitest";
import { invoiceEmailHtml, invoiceEmailText } from "@/lib/email/templates";
import {
  buildHowToPay,
  EMPTY_PAYMENT_SETTINGS,
  howToPayHtml,
  howToPayText,
  isManualPaymentMethod,
  isValidEmail,
  parsePaymentSettingsInput,
  paymentMethodLabel,
  type PaymentSettingsDto,
} from "@/lib/payments/payment-details";

function ok(input: unknown) {
  const r = parsePaymentSettingsInput(input);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}
function errors(input: unknown) {
  const r = parsePaymentSettingsInput(input);
  if (r.ok) throw new Error("validation attendue en échec");
  return r.errors;
}

describe("validation des coordonnées de paiement", () => {
  it("accepte un corps vide (rien de renseigné)", () => {
    expect(ok({})).toEqual(EMPTY_PAYMENT_SETTINGS);
    expect(ok(null)).toEqual(EMPTY_PAYMENT_SETTINGS);
  });

  it("valide le courriel Interac", () => {
    expect(ok({ interacEmail: " Paiements@Mon-Entreprise.CA " }).interacEmail).toBe(
      "paiements@mon-entreprise.ca"
    );
    for (const bad of ["pas-un-courriel", "a@b", "a@@b.ca", "a b@c.ca", "@c.ca", "a@.ca", "a@c..ca"]) {
      expect(errors({ interacEmail: bad }).interacEmail, bad).toBeTruthy();
      expect(isValidEmail(bad), bad).toBe(false);
    }
    expect(errors({ interacEmail: "a".repeat(250) + "@x.ca" }).interacEmail).toBeTruthy();
  });

  it("dépôt automatique : efface la question/réponse", () => {
    const v = ok({
      interacEmail: "a@b.ca",
      interacAutodeposit: true,
      interacQuestion: "Q ?",
      interacAnswer: "R",
    });
    expect(v.interacAutodeposit).toBe(true);
    expect(v.interacQuestion).toBeNull();
    expect(v.interacAnswer).toBeNull();
  });

  it("question et réponse vont ensemble, et exigent le courriel", () => {
    expect(errors({ interacEmail: "a@b.ca", interacQuestion: "Q ?" }).interacQuestion).toBeTruthy();
    expect(errors({ interacQuestion: "Q ?", interacAnswer: "R" }).interacEmail).toBeTruthy();
    expect(errors({ interacAutodeposit: true }).interacEmail).toBeTruthy();
    expect(errors({ interacEmail: "a@b.ca", interacAutodeposit: "oui" }).interacAutodeposit).toBeTruthy();
  });

  it("virement : institution 3 chiffres, transit 5 chiffres, compte 7–12 chiffres", () => {
    const v = ok({
      bankBeneficiary: "Mon Entreprise inc.",
      bankInstitutionName: "Banque Nationale",
      bankInstitutionNumber: "006",
      bankTransitNumber: "123-45",
      bankAccountNumber: "1234 5678",
    });
    expect(v.bankTransitNumber).toBe("12345");
    expect(v.bankAccountNumber).toBe("12345678");

    const base = { bankInstitutionNumber: "006", bankTransitNumber: "12345", bankAccountNumber: "1234567" };
    expect(errors({ ...base, bankInstitutionNumber: "06" }).bankInstitutionNumber).toBeTruthy();
    expect(errors({ ...base, bankInstitutionNumber: "0066" }).bankInstitutionNumber).toBeTruthy();
    expect(errors({ ...base, bankTransitNumber: "1234" }).bankTransitNumber).toBeTruthy();
    expect(errors({ ...base, bankTransitNumber: "1234a" }).bankTransitNumber).toBeTruthy();
    expect(errors({ ...base, bankAccountNumber: "123456" }).bankAccountNumber).toBeTruthy();
    expect(errors({ ...base, bankAccountNumber: "1234567890123" }).bankAccountNumber).toBeTruthy();
    expect(ok({ ...base, bankAccountNumber: "123456789012" }).bankAccountNumber).toBe("123456789012");
  });

  it("virement : les trois numéros sont requis ensemble", () => {
    const e = errors({ bankInstitutionNumber: "006" });
    expect(e.bankTransitNumber).toBeTruthy();
    expect(e.bankAccountNumber).toBeTruthy();
    expect(errors({ bankBeneficiary: "X" }).bankAccountNumber).toBeTruthy();
  });

  it("limite les longueurs et rejette les types invalides", () => {
    expect(errors({ bankBeneficiary: "x".repeat(101) }).bankBeneficiary).toBeTruthy();
    expect(errors({ paymentInstructions: "x".repeat(501) }).paymentInstructions).toBeTruthy();
    expect(errors({ interacEmail: "a@b.ca", interacQuestion: "x".repeat(41), interacAnswer: "r" }).interacQuestion).toBeTruthy();
    expect(errors({ paymentInstructions: 42 }).paymentInstructions).toBeTruthy();
    expect(ok({ paymentInstructions: "x".repeat(500) }).paymentInstructions).toHaveLength(500);
  });

  it("ignore companyId et toute clé inconnue", () => {
    const v = ok({ companyId: "autre", id: "x", stripeConnectAccountId: "acct_1", paymentInstructions: "Chèque" });
    expect(Object.keys(v)).not.toContain("companyId");
    expect(Object.keys(v)).not.toContain("stripeConnectAccountId");
  });

  it("nettoie les caractères de contrôle", () => {
    expect(ok({ paymentInstructions: "A\u0000B\r\nC" }).paymentInstructions).toBe("AB\nC");
  });
});

const full: PaymentSettingsDto = {
  interacEmail: "paie@exemple.ca",
  interacAutodeposit: false,
  interacQuestion: "Couleur ?",
  interacAnswer: "bleu",
  bankBeneficiary: "Exemple inc.",
  bankInstitutionName: "Banque X",
  bankInstitutionNumber: "006",
  bankTransitNumber: "12345",
  bankAccountNumber: "1234567",
  paymentInstructions: "Chèque à l'ordre de Exemple inc.",
};

describe("bloc « Comment payer »", () => {
  it("n'affiche que les méthodes renseignées", () => {
    expect(buildHowToPay(EMPTY_PAYMENT_SETTINGS, "F-1")).toBeNull();
    expect(buildHowToPay(null, "F-1")).toBeNull();
    const interacOnly = buildHowToPay({ ...EMPTY_PAYMENT_SETTINGS, interacEmail: "a@b.ca", interacAutodeposit: true }, "F-1");
    expect(interacOnly?.methods.map((m) => m.id)).toEqual(["interac"]);
    const all = buildHowToPay(full, "F-1");
    expect(all?.methods.map((m) => m.id)).toEqual(["interac", "virement", "instructions"]);
  });

  it("indique le numéro de facture comme référence (HTML et texte)", () => {
    const info = buildHowToPay(full, "FAC-2026-0042");
    expect(howToPayHtml(info)).toContain("FAC-2026-0042");
    expect(howToPayHtml(info)).toContain("1234567");
    expect(howToPayText(info)).toContain("FAC-2026-0042");
    expect(howToPayText(info)).toContain("paie@exemple.ca");
    expect(howToPayHtml(null)).toBe("");
    expect(howToPayText(null)).toBe("");
  });

  it("échappe le HTML des valeurs saisies", () => {
    const info = buildHowToPay({ ...EMPTY_PAYMENT_SETTINGS, paymentInstructions: "<script>alert(1)</script>" }, "F-1");
    expect(howToPayHtml(info)).not.toContain("<script>");
    expect(howToPayHtml(info)).toContain("&lt;script&gt;");
  });

  it("est inséré dans le courriel de facture", () => {
    const info = buildHowToPay(full, "F-9");
    const args = {
      companyName: "Exemple inc.",
      clientName: "Client",
      invoiceNumber: "F-9",
      total: 100,
      currency: "CAD",
      dueDate: "2026-12-31",
      appUrl: "https://klirline.app",
    };
    expect(invoiceEmailHtml({ ...args, howToPayHtml: howToPayHtml(info) })).toContain("Comment payer");
    expect(invoiceEmailText({ ...args, howToPayText: howToPayText(info) })).toContain("Comment payer");
    expect(invoiceEmailHtml(args)).not.toContain("Comment payer");
    expect(invoiceEmailText(args)).not.toContain("Comment payer");
  });
});

describe("modes de paiement manuels", () => {
  it("accepte Interac, virement, chèque, comptant, autre", () => {
    for (const m of ["interac", "virement", "cheque", "comptant", "autre"]) {
      expect(isManualPaymentMethod(m)).toBe(true);
    }
    expect(isManualPaymentMethod("bitcoin")).toBe(false);
    expect(isManualPaymentMethod(undefined)).toBe(false);
  });

  it("garde des libellés pour les anciennes valeurs", () => {
    expect(paymentMethodLabel("interac")).toBe("Interac");
    expect(paymentMethodLabel("virement")).toBe("Virement bancaire");
    expect(paymentMethodLabel("stripe")).toBe("Carte (Stripe)");
    expect(paymentMethodLabel("carte")).toBe("Carte");
    expect(paymentMethodLabel(null)).toBe("Manuel");
  });
});
