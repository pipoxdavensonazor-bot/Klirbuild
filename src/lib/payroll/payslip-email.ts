import { logEmail, sendEmail } from "@/lib/email/email-service";
import {
  buildPayslipPdf,
  payslipFilename,
  type PayslipPdfModel,
} from "@/lib/payroll/payslip-pdf";

export type PayslipEmailInput = PayslipPdfModel & {
  companyId: string;
  to: string;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function oneLine(value: string, max: number) {
  return value.replace(/[\r\n\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function isPlausibleEmail(value: string) {
  const email = value.trim();
  if (email.length < 3 || email.length > 254) return false;
  if (email.includes(" ") || email.includes("\n") || email.includes("\r")) return false;
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@")) return false;
  const domain = email.slice(at + 1);
  return domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".");
}

export function publicEmailError(message: string) {
  const clean = oneLine(message, 180);
  if (!clean || /api[_-]?key|bearer|token|secret|password/i.test(clean)) {
    return "Envoi du courriel échoué.";
  }
  return clean;
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function periodLabel(model: PayslipPdfModel) {
  return `${model.periodStart.slice(0, 10)} - ${model.periodEnd.slice(0, 10)}`;
}

function emailCopy(model: PayslipPdfModel) {
  const paid = model.paidAt ? model.paidAt.slice(0, 10) : "-";
  const net = `${model.netPay.toFixed(2)} ${model.currency || "CAD"}`;
  return {
    subject: oneLine(`Fiche de paie ${periodLabel(model)}`, 140),
    text: [
      `Bonjour ${oneLine(model.employeeName, 120)},`,
      "",
      `${oneLine(model.companyName, 120)} vous transmet votre fiche de paie pour la période du ${periodLabel(model)}.`,
      `Net à payer : ${net}.`,
      `Date de paiement : ${paid}.`,
      "",
      "Le PDF est joint à ce message.",
    ].join("\n"),
    html: [
      `<p>Bonjour ${escapeHtml(oneLine(model.employeeName, 120))},</p>`,
      `<p>${escapeHtml(oneLine(model.companyName, 120))} vous transmet votre fiche de paie pour la période du ${escapeHtml(periodLabel(model))}.</p>`,
      `<p>Net à payer : <strong>${escapeHtml(net)}</strong><br/>Date de paiement : ${escapeHtml(paid)}</p>`,
      `<p>Le PDF est joint à ce message.</p>`,
    ].join(""),
  };
}

export async function sendPayslipPdfEmail(input: PayslipEmailInput) {
  const to = input.to.trim();
  if (!isPlausibleEmail(to)) {
    return { ok: false as const, error: "Adresse courriel de l'employé manquante." };
  }

  const pdf = await buildPayslipPdf(input);
  const filename = payslipFilename(input.employeeName, input.periodEnd);
  const copy = emailCopy(input);
  const sent = await sendEmail({
    companyId: input.companyId,
    to,
    subject: copy.subject,
    html: copy.html,
    text: copy.text,
    attachments: [
      {
        filename,
        content: bytesToBase64(pdf),
        contentType: "application/pdf",
      },
    ],
  });

  if ("error" in sent && sent.error) {
    return { ok: false as const, error: publicEmailError(sent.error) };
  }

  const simulated = "simulated" in sent && sent.simulated === true;
  try {
    await logEmail({
      companyId: input.companyId,
      direction: "outbound",
      fromEmail: sent.emailContext?.logicalFrom || "paie@klirline.ca",
      toEmail: to,
      subject: copy.subject,
      bodyText: copy.text,
      bodyHtml: copy.html,
      providerId: "providerId" in sent ? sent.providerId : undefined,
    });
  } catch {
    // The message was already accepted. A log failure must not undo payment.
  }

  return {
    ok: true as const,
    simulated,
    providerId: "providerId" in sent ? sent.providerId : undefined,
  };
}
