/**
 * E-mails acheteur du parcours retours (KLI-11) : demande reçue, approuvée, refusée,
 * colis reçu, remboursé. Module pur (aucune dépendance Deno) : testé par vitest
 * (src/lib/returns.test.ts). Texte simple + HTML minimal échappé.
 */

export type ReturnEmailKind = "requested" | "approved" | "rejected" | "received" | "refunded";

export type ReturnEmailInput = {
  kind: ReturnEmailKind;
  rma: string;
  orderId: string;
  buyerName?: string | null;
  items?: { name: string; quantity: number }[];
  addressLabel?: string | null;
  address?: string | null;
  instructions?: string | null;
  returnMethod?: "office_drop" | "taxi" | "courier" | null;
  decisionNote?: string | null;
  refundAmountHtg?: number | null;
  refundPartial?: boolean;
  refundMethod?: string | null;
  siteUrl?: string;
};

const WHATSAPP = "+1 514 416 8735";

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortOrderCode(orderId: string): string {
  return orderId.replace(/-/g, "").slice(0, 8).toUpperCase();
}

function formatHtg(n: number): string {
  return `${Math.round(n * 100) / 100}`.replace(".", ",") + " HTG";
}

const METHOD_FR: Record<string, string> = {
  office_drop: "dépôt au bureau",
  taxi: "envoi par taxi",
  courier: "collecte par un livreur",
};

const REFUND_METHOD_FR: Record<string, string> = {
  stripe: "sur votre carte bancaire (Stripe)",
  hpay: "sur votre compte HPay",
  manual_cash: "en espèces",
  manual_transfer: "par virement",
  manual_wallet: "sur votre portefeuille mobile",
};

export function buildReturnEmail(input: ReturnEmailInput): { subject: string; text: string; html: string } {
  const site = (input.siteUrl ?? "https://klirline.com").replace(/\/$/, "");
  const code = shortOrderCode(input.orderId);
  const hello = input.buyerName?.trim() ? `Bonjour ${input.buyerName.trim()},` : "Bonjour,";
  const lines: string[] = [hello, ""];
  let subject = "";

  switch (input.kind) {
    case "requested":
      subject = `Demande de retour ${input.rma} reçue — KlirMarket`;
      lines.push(
        `Nous avons bien reçu votre demande de retour ${input.rma} pour la commande n° ${code}.`,
        "Le vendeur ou l'équipe KlirMarket va l'examiner. Vous recevrez un e-mail dès qu'elle sera approuvée ou refusée.",
        "N'envoyez pas encore le colis.",
      );
      break;
    case "approved":
      subject = `Retour ${input.rma} approuvé — KlirMarket`;
      lines.push(
        `Votre retour ${input.rma} (commande n° ${code}) est approuvé.`,
        `Mode choisi : ${METHOD_FR[input.returnMethod ?? ""] ?? "à confirmer"}.`,
        "1. Ouvrez « Mes commandes » sur klirline.com et imprimez le ticket de retour (ou recopiez le numéro).",
        "2. Collez-le sur le colis, bien visible.",
      );
      if (input.returnMethod === "courier") lines.push("3. Un livreur vous contactera pour récupérer le colis et vous fera signer.");
      else lines.push("3. Déposez ou envoyez le colis à l'adresse ci-dessous, puis indiquez-le dans « Mes commandes ».");
      if (input.address?.trim()) {
        lines.push("", `Adresse de retour : ${[input.addressLabel?.trim(), input.address.trim()].filter(Boolean).join(" — ")}`);
      }
      if (input.instructions?.trim()) lines.push(`Instructions : ${input.instructions.trim().slice(0, 300)}`);
      if (input.returnMethod === "taxi" || input.returnMethod === "courier") {
        lines.push("Les frais de taxi ou de livreur pour renvoyer le colis sont toujours à votre charge et ne sont jamais remboursés. Seul le prix des articles retournés est remboursé.");
      }
      break;
    case "rejected":
      subject = `Retour ${input.rma} refusé — KlirMarket`;
      lines.push(`Votre demande de retour ${input.rma} (commande n° ${code}) n'a pas été acceptée.`);
      if (input.decisionNote?.trim()) lines.push(`Motif : ${input.decisionNote.trim().slice(0, 300)}`);
      lines.push(`Vous pouvez contester cette décision en répondant sur WhatsApp au ${WHATSAPP}.`);
      break;
    case "received":
      subject = `Colis retour ${input.rma} reçu — KlirMarket`;
      lines.push(
        `Nous avons reçu votre colis retour ${input.rma} (commande n° ${code}).`,
        "Le remboursement est en cours de vérification. Vous recevrez un e-mail quand il sera effectué.",
      );
      break;
    case "refunded": {
      const amount = typeof input.refundAmountHtg === "number" && Number.isFinite(input.refundAmountHtg)
        ? formatHtg(input.refundAmountHtg) : null;
      subject = `Retour ${input.rma} remboursé — KlirMarket`;
      lines.push(
        `Votre retour ${input.rma} (commande n° ${code}) est ${input.refundPartial ? "partiellement remboursé" : "remboursé"}${amount ? ` : ${amount}` : ""}.`,
      );
      const how = REFUND_METHOD_FR[input.refundMethod ?? ""];
      if (how) lines.push(`Le remboursement est fait ${how}.`);
      if (input.refundMethod === "stripe") lines.push("Selon votre banque, il peut apparaître sous 5 à 10 jours ouvrés.");
      break;
    }
  }

  if (input.items?.length) {
    lines.push("", "Articles : " + input.items.map((i) => `${i.name} × ${i.quantity}`).join(", "));
  }
  lines.push("", `Suivi : ${site} › Mes commandes`, `Une question ? WhatsApp ${WHATSAPP}.`, "", "KlirMarket");
  const text = lines.join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#0f172a">${
    lines.map((l) => (l === "" ? "<br>" : `<p style="margin:0 0 6px">${escapeHtml(l)}</p>`)).join("")
  }</div>`;
  return { subject, text, html };
}
