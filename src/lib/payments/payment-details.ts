/**
 * Coordonnées de paiement d'une entreprise (Interac, virement bancaire,
 * instructions libres) : validation, normalisation et bloc « Comment payer ».
 *
 * Module pur (aucun accès base de données) pour rester facile à tester.
 * Aucune expression régulière sur du texte libre : uniquement des opérations
 * sur chaînes (évite les ReDoS signalés par CodeQL).
 */

export const PAYMENT_LIMITS = {
  email: 254,
  interacQuestion: 40,
  interacAnswer: 25,
  bankBeneficiary: 100,
  bankInstitutionName: 100,
  paymentInstructions: 500,
} as const;

export type PaymentSettingsDto = {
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

export const EMPTY_PAYMENT_SETTINGS: PaymentSettingsDto = {
  interacEmail: null,
  interacAutodeposit: false,
  interacQuestion: null,
  interacAnswer: null,
  bankBeneficiary: null,
  bankInstitutionName: null,
  bankInstitutionNumber: null,
  bankTransitNumber: null,
  bankAccountNumber: null,
  paymentInstructions: null,
};

export type PaymentSettingsParseResult =
  | { ok: true; value: PaymentSettingsDto }
  | { ok: false; errors: Record<string, string> };

function isDigit(ch: string) {
  return ch >= "0" && ch <= "9";
}

function onlyDigits(value: string) {
  if (!value) return false;
  for (const ch of value) if (!isDigit(ch)) return false;
  return true;
}

/** Retire espaces, tirets et espaces insécables d'un numéro bancaire saisi à la main. */
function compactNumber(value: string) {
  let out = "";
  for (const ch of value) {
    if (ch === " " || ch === "-" || ch === "\u00a0" || ch === "\u202f") continue;
    out += ch;
  }
  return out;
}

/** Supprime les caractères de contrôle ; garde les retours à la ligne si demandé. */
function stripControl(value: string, keepNewlines: boolean) {
  let out = "";
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code === 13) {
      if (!keepNewlines) out += " ";
      continue;
    }
    if (code === 10) {
      out += keepNewlines ? "\n" : " ";
      continue;
    }
    if (code < 32 || code === 127) continue;
    out += ch;
  }
  return out;
}

export function isValidEmail(value: string): boolean {
  if (!value || value.length > PAYMENT_LIMITS.email) return false;
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code <= 32 || code === 127 || ch === "<" || ch === ">" || ch === ",") return false;
  }
  const at = value.indexOf("@");
  if (at < 1 || at !== value.lastIndexOf("@")) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length > 64 || local.startsWith(".") || local.endsWith(".")) return false;
  if (domain.length < 3 || domain.startsWith(".") || domain.endsWith(".")) return false;
  if (domain.startsWith("-") || domain.endsWith("-") || domain.includes("..")) return false;
  const dot = domain.lastIndexOf(".");
  if (dot < 1 || domain.length - dot - 1 < 2) return false;
  return true;
}

export function isValidInstitutionNumber(value: string) {
  return value.length === 3 && onlyDigits(value);
}
export function isValidTransitNumber(value: string) {
  return value.length === 5 && onlyDigits(value);
}
export function isValidAccountNumber(value: string) {
  return value.length >= 7 && value.length <= 12 && onlyDigits(value);
}

function readText(
  body: Record<string, unknown>,
  key: string,
  max: number,
  errors: Record<string, string>,
  label: string,
  keepNewlines = false
): string | null {
  const raw = body[key];
  if (raw == null) return null;
  if (typeof raw !== "string") {
    errors[key] = `${label} : texte attendu.`;
    return null;
  }
  const cleaned = stripControl(raw, keepNewlines).trim();
  if (!cleaned) return null;
  if (cleaned.length > max) {
    errors[key] = `${label} : ${max} caractères maximum.`;
    return null;
  }
  return cleaned;
}

/**
 * Valide et normalise le corps d'une requête de mise à jour. Les champs vides
 * deviennent null. Les clés inconnues sont ignorées (jamais de companyId ici).
 */
export function parsePaymentSettingsInput(input: unknown): PaymentSettingsParseResult {
  const body: Record<string, unknown> =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const errors: Record<string, string> = {};

  let interacEmail = readText(body, "interacEmail", PAYMENT_LIMITS.email, errors, "Courriel Interac");
  if (interacEmail) {
    interacEmail = interacEmail.toLowerCase();
    if (!isValidEmail(interacEmail)) errors.interacEmail = "Courriel Interac invalide.";
  }

  const autoRaw = body.interacAutodeposit;
  if (autoRaw != null && typeof autoRaw !== "boolean") {
    errors.interacAutodeposit = "Dépôt automatique : vrai ou faux attendu.";
  }
  const interacAutodeposit = autoRaw === true;

  let interacQuestion = readText(
    body,
    "interacQuestion",
    PAYMENT_LIMITS.interacQuestion,
    errors,
    "Question de sécurité"
  );
  let interacAnswer = readText(
    body,
    "interacAnswer",
    PAYMENT_LIMITS.interacAnswer,
    errors,
    "Réponse de sécurité"
  );
  if (interacAutodeposit) {
    interacQuestion = null;
    interacAnswer = null;
  } else if (Boolean(interacQuestion) !== Boolean(interacAnswer)) {
    errors.interacQuestion = "Indiquez la question ET la réponse de sécurité, ou aucune des deux.";
  }
  if ((interacAutodeposit || interacQuestion || interacAnswer) && !interacEmail) {
    errors.interacEmail = "Le courriel Interac est requis.";
  }

  const bankBeneficiary = readText(
    body,
    "bankBeneficiary",
    PAYMENT_LIMITS.bankBeneficiary,
    errors,
    "Bénéficiaire"
  );
  const bankInstitutionName = readText(
    body,
    "bankInstitutionName",
    PAYMENT_LIMITS.bankInstitutionName,
    errors,
    "Institution"
  );

  const numberFields: Array<{
    key: "bankInstitutionNumber" | "bankTransitNumber" | "bankAccountNumber";
    label: string;
    valid: (v: string) => boolean;
    hint: string;
  }> = [
    { key: "bankInstitutionNumber", label: "N° d'institution", valid: isValidInstitutionNumber, hint: "3 chiffres" },
    { key: "bankTransitNumber", label: "N° de transit", valid: isValidTransitNumber, hint: "5 chiffres" },
    { key: "bankAccountNumber", label: "N° de compte", valid: isValidAccountNumber, hint: "7 à 12 chiffres" },
  ];
  const numbers: Record<string, string | null> = {};
  for (const f of numberFields) {
    const raw = body[f.key];
    if (raw == null) {
      numbers[f.key] = null;
      continue;
    }
    if (typeof raw !== "string" && typeof raw !== "number") {
      errors[f.key] = `${f.label} : ${f.hint} attendus.`;
      numbers[f.key] = null;
      continue;
    }
    const compact = compactNumber(String(raw).trim());
    if (!compact) {
      numbers[f.key] = null;
      continue;
    }
    if (!f.valid(compact)) errors[f.key] = `${f.label} invalide : ${f.hint}.`;
    numbers[f.key] = compact;
  }
  const anyNumber = numberFields.some((f) => numbers[f.key]);
  if (anyNumber) {
    for (const f of numberFields) {
      if (!numbers[f.key] && !errors[f.key]) {
        errors[f.key] = `${f.label} requis pour un virement bancaire.`;
      }
    }
  } else if (bankBeneficiary || bankInstitutionName) {
    for (const f of numberFields) errors[f.key] = errors[f.key] ?? `${f.label} requis pour un virement bancaire.`;
  }

  const paymentInstructions = readText(
    body,
    "paymentInstructions",
    PAYMENT_LIMITS.paymentInstructions,
    errors,
    "Instructions",
    true
  );

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      interacEmail,
      interacAutodeposit,
      interacQuestion,
      interacAnswer,
      bankBeneficiary,
      bankInstitutionName,
      bankInstitutionNumber: numbers.bankInstitutionNumber,
      bankTransitNumber: numbers.bankTransitNumber,
      bankAccountNumber: numbers.bankAccountNumber,
      paymentInstructions,
    },
  };
}

// ── Bloc « Comment payer » ────────────────────────────────────────────────

export type HowToPayMethod = {
  id: "interac" | "virement" | "instructions";
  title: string;
  lines: Array<{ label: string; value: string }>;
  note?: string;
};

export type HowToPay = {
  /** Référence à indiquer avec le paiement (numéro de facture). */
  reference: string;
  methods: HowToPayMethod[];
};

export function hasBankTransfer(s: PaymentSettingsDto) {
  return Boolean(s.bankInstitutionNumber && s.bankTransitNumber && s.bankAccountNumber);
}

export function hasInterac(s: PaymentSettingsDto) {
  return Boolean(s.interacEmail);
}

/** Seules les méthodes renseignées apparaissent. Retourne null si rien n'est renseigné. */
export function buildHowToPay(
  settings: PaymentSettingsDto | null | undefined,
  reference: string
): HowToPay | null {
  if (!settings) return null;
  const methods: HowToPayMethod[] = [];

  if (hasInterac(settings)) {
    const lines = [{ label: "Courriel", value: settings.interacEmail as string }];
    let note: string | undefined;
    if (settings.interacAutodeposit) {
      note = "Dépôt automatique activé : aucune question de sécurité.";
    } else if (settings.interacQuestion && settings.interacAnswer) {
      lines.push({ label: "Question", value: settings.interacQuestion });
      lines.push({ label: "Réponse", value: settings.interacAnswer });
    }
    methods.push({ id: "interac", title: "Virement Interac", lines, note });
  }

  if (hasBankTransfer(settings)) {
    const lines: Array<{ label: string; value: string }> = [];
    if (settings.bankBeneficiary) lines.push({ label: "Bénéficiaire", value: settings.bankBeneficiary });
    if (settings.bankInstitutionName) lines.push({ label: "Institution", value: settings.bankInstitutionName });
    lines.push({ label: "N° d'institution", value: settings.bankInstitutionNumber as string });
    lines.push({ label: "N° de transit", value: settings.bankTransitNumber as string });
    lines.push({ label: "N° de compte", value: settings.bankAccountNumber as string });
    methods.push({ id: "virement", title: "Virement bancaire", lines });
  }

  if (settings.paymentInstructions) {
    methods.push({
      id: "instructions",
      title: "Autres instructions",
      lines: [{ label: "", value: settings.paymentInstructions }],
    });
  }

  if (methods.length === 0) return null;
  return { reference, methods };
}

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const REFERENCE_NOTE = (reference: string) =>
  `Indiquez le numéro de facture ${reference} comme référence de votre paiement.`;

export function howToPayHtml(info: HowToPay | null): string {
  if (!info) return "";
  const blocks = info.methods
    .map((m) => {
      const rows = m.lines
        .map((l) =>
          l.label
            ? `<tr><td style="padding:4px 8px;color:#64748b">${escapeHtml(l.label)}</td><td style="padding:4px 8px;font-weight:bold">${escapeHtml(l.value)}</td></tr>`
            : `<tr><td colspan="2" style="padding:4px 8px;white-space:pre-line">${escapeHtml(l.value)}</td></tr>`
        )
        .join("");
      const note = m.note
        ? `<p style="margin:4px 8px;font-size:12px;color:#64748b">${escapeHtml(m.note)}</p>`
        : "";
      return `<p style="margin:12px 0 4px;font-weight:bold">${escapeHtml(m.title)}</p><table style="border-collapse:collapse;font-size:14px">${rows}</table>${note}`;
    })
    .join("");
  return `<div style="margin:24px 0;padding:16px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc">
      <h3 style="margin:0 0 4px;color:#004F6E">Comment payer</h3>
      ${blocks}
      <p style="margin:12px 0 0;font-size:13px"><strong>${escapeHtml(REFERENCE_NOTE(info.reference))}</strong></p>
    </div>`;
}

export function howToPayText(info: HowToPay | null): string {
  if (!info) return "";
  const out: string[] = ["Comment payer"];
  for (const m of info.methods) {
    out.push("", m.title);
    for (const l of m.lines) out.push(l.label ? `  ${l.label} : ${l.value}` : `  ${l.value}`);
    if (m.note) out.push(`  (${m.note})`);
  }
  out.push("", REFERENCE_NOTE(info.reference));
  return out.join("\n");
}

// ── Modes de paiement enregistrables à la main ────────────────────────────

export const MANUAL_PAYMENT_METHODS = [
  { value: "interac", label: "Interac" },
  { value: "virement", label: "Virement bancaire" },
  { value: "cheque", label: "Chèque" },
  { value: "comptant", label: "Comptant" },
  { value: "autre", label: "Autre" },
] as const;

export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number]["value"];

export function isManualPaymentMethod(value: unknown): value is ManualPaymentMethod {
  return MANUAL_PAYMENT_METHODS.some((m) => m.value === value);
}

/** Libellé lisible, y compris pour les anciennes valeurs (carte, stripe, manual). */
export function paymentMethodLabel(method: string | null | undefined): string {
  const found = MANUAL_PAYMENT_METHODS.find((m) => m.value === method);
  if (found) return found.label;
  switch (method) {
    case "stripe":
      return "Carte (Stripe)";
    case "stripe_connect":
      return "Carte (Stripe Connect)";
    case "carte":
      return "Carte";
    case "manual":
    case "":
    case null:
    case undefined:
      return "Manuel";
    default:
      return method;
  }
}
