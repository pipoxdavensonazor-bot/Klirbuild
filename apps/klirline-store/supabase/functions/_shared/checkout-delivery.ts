/**
 * Checkout v2 — mode de livraison et moyens de paiement (règles serveur pures).
 * Utilisé par checkout-create et testé par Vitest. Aucun secret, aucun réseau.
 *
 * - delivery_method "shipping" (défaut, compat frontend actuel) : adresse
 *   complète + département obligatoires, frais selon le département.
 * - delivery_method "pickup" : retrait en boutique, frais 0, adresse facultative
 *   (nom + téléphone restent obligatoires pour remettre la commande).
 * - Les frais ne viennent jamais du client.
 */

/** Keep in sync with apps/klirline-store/src/lib/commerce.ts */
export const SHIPPING_FEES_HTG: Record<string, number> = {
  Ouest: 250,
  Nord: 400,
  "Nord-Est": 450,
  "Nord-Ouest": 450,
  Artibonite: 350,
  Centre: 350,
  Sud: 400,
  "Sud-Est": 400,
  "Grand'Anse": 500,
  Nippes: 450,
};
export const DEFAULT_SHIPPING_FEE_HTG = 350;

/** Moyens acceptés à la création. moncash / natcash : compat (commandes et frontend existants). */
export const CHECKOUT_PAYMENT_METHODS = ["hpay", "stripe", "cash", "moncash", "natcash"] as const;
export type CheckoutPaymentMethod = typeof CHECKOUT_PAYMENT_METHODS[number];
/** Moyens proposés par l'interface v2, dans l'ordre d'affichage. */
export const OFFERED_PAYMENT_METHODS = ["hpay", "stripe", "cash"] as const;

export const DELIVERY_METHODS = ["shipping", "pickup"] as const;
export type DeliveryMethod = typeof DELIVERY_METHODS[number];

export type ShipFields = {
  shipping_full_name: string;
  shipping_phone: string;
  shipping_street: string;
  shipping_city: string;
  shipping_department: string;
};

export function getShippingFee(department: string): number {
  return SHIPPING_FEES_HTG[department] ?? DEFAULT_SHIPPING_FEE_HTG;
}

export function isCheckoutPaymentMethod(v: unknown): v is CheckoutPaymentMethod {
  return typeof v === "string" && (CHECKOUT_PAYMENT_METHODS as readonly string[]).includes(v);
}

function clip(v: unknown, max: number): string {
  return String(v ?? "").trim().slice(0, max);
}

export function readShipFields(body: Record<string, unknown>): ShipFields {
  return {
    shipping_full_name: clip(body.shipping_full_name, 200),
    shipping_phone: clip(body.shipping_phone, 40),
    shipping_street: clip(body.shipping_street, 300),
    shipping_city: clip(body.shipping_city, 120),
    shipping_department: clip(body.shipping_department, 80),
  };
}

export type DeliveryDecision =
  | {
    ok: true;
    deliveryMethod: DeliveryMethod;
    shippingFee: number;
    /** Valeurs à écrire sur orders (null pour un champ vide en retrait). */
    ship: { [K in keyof ShipFields]: string | null };
  }
  | { ok: false; error: string };

export function resolveDelivery(
  rawMethod: unknown,
  ship: ShipFields,
): DeliveryDecision {
  const method = rawMethod == null || rawMethod === "" ? "shipping" : rawMethod;
  if (method !== "shipping" && method !== "pickup") {
    return { ok: false, error: "Mode de livraison invalide" };
  }
  if (method === "pickup") {
    if (!ship.shipping_full_name || !ship.shipping_phone) {
      return { ok: false, error: "Nom et téléphone obligatoires pour le retrait" };
    }
    if (ship.shipping_department && !(ship.shipping_department in SHIPPING_FEES_HTG)) {
      return { ok: false, error: "Département invalide" };
    }
    return {
      ok: true,
      deliveryMethod: "pickup",
      shippingFee: 0,
      ship: {
        shipping_full_name: ship.shipping_full_name,
        shipping_phone: ship.shipping_phone,
        shipping_street: ship.shipping_street || null,
        shipping_city: ship.shipping_city || null,
        shipping_department: ship.shipping_department || null,
      },
    };
  }
  if (
    !ship.shipping_full_name || !ship.shipping_phone || !ship.shipping_street ||
    !ship.shipping_city || !ship.shipping_department
  ) {
    return { ok: false, error: "Adresse de livraison incomplète" };
  }
  if (!(ship.shipping_department in SHIPPING_FEES_HTG)) {
    return { ok: false, error: "Département de livraison invalide" };
  }
  return {
    ok: true,
    deliveryMethod: "shipping",
    shippingFee: getShippingFee(ship.shipping_department),
    ship: { ...ship },
  };
}

/**
 * Retrait en boutique et Cash : un seul vendeur par commande
 * (une boutique où retirer, une personne qui encaisse les espèces).
 */
export function requiresSingleSeller(
  paymentMethod: string,
  deliveryMethod: DeliveryMethod,
): boolean {
  return paymentMethod === "cash" || deliveryMethod === "pickup";
}

export function singleSellerError(
  paymentMethod: string,
  deliveryMethod: DeliveryMethod,
  sellerIds: Iterable<string>,
): string | null {
  if (!requiresSingleSeller(paymentMethod, deliveryMethod)) return null;
  if (new Set(sellerIds).size <= 1) return null;
  return deliveryMethod === "pickup"
    ? "Le retrait en boutique se fait chez un seul vendeur : passez une commande par boutique."
    : "Le paiement en espèces se fait avec un seul vendeur : passez une commande par boutique.";
}
