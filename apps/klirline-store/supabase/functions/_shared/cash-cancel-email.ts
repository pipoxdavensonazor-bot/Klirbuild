/**
 * E-mail acheteur : annulation d'une commande Cash jamais retirée.
 * Module pur (aucune dépendance Deno) : testé par vitest (src/lib/cash-admin.test.ts).
 * Pas de gabarit d'annulation existant : texte simple + HTML minimal.
 */

export type CashCancelEmailInput = {
  orderId: string;
  buyerName?: string | null;
  shopName?: string | null;
  productNames?: string | null;
  totalHtg?: number | null;
  reason?: string | null;
  cancelledBy: "admin" | "seller";
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function shortOrderCode(orderId: string): string {
  return orderId.replace(/-/g, "").slice(0, 8).toUpperCase();
}

function formatHtg(n: number): string {
  return `${Math.round(n).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} HTG`;
}

export function buildCashCancelEmail(input: CashCancelEmailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const code = shortOrderCode(input.orderId);
  const hello = input.buyerName?.trim() ? `Bonjour ${input.buyerName.trim()},` : "Bonjour,";
  const who = input.cancelledBy === "seller"
    ? (input.shopName?.trim() ? `la boutique ${input.shopName.trim()}` : "le vendeur")
    : "l'équipe KlirMarket";
  const lines: string[] = [
    hello,
    "",
    `Votre commande n° ${code}, payable en espèces, a été annulée par ${who} : elle n'a pas été retirée ni payée.`,
  ];
  if (input.productNames?.trim()) lines.push(`Articles : ${input.productNames.trim()}`);
  if (typeof input.totalHtg === "number" && Number.isFinite(input.totalHtg)) {
    lines.push(`Montant : ${formatHtg(input.totalHtg)}`);
  }
  if (input.reason?.trim()) lines.push(`Motif : ${input.reason.trim().slice(0, 300)}`);
  lines.push(
    "",
    "Aucun montant ne vous a été prélevé. Si vous souhaitez toujours ces articles, vous pouvez repasser commande sur https://klirline.com.",
    "Une question ? Écrivez-nous sur WhatsApp au +1 514 416 8735.",
    "",
    "KlirMarket",
  );
  const text = lines.join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#0f172a">${
    lines.map((l) => (l === "" ? "<br>" : `<p style="margin:0 0 6px">${escapeHtml(l)}</p>`)).join("")
  }</div>`;
  return { subject: `Commande ${code} annulée — KlirMarket`, text, html };
}
