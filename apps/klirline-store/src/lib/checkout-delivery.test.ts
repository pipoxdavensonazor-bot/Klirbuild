import { describe, expect, it } from "vitest";
import {
  CHECKOUT_PAYMENT_METHODS,
  OFFERED_PAYMENT_METHODS,
  isCheckoutPaymentMethod,
  readShipFields,
  resolveDelivery,
  singleSellerError,
} from "../../supabase/functions/_shared/checkout-delivery.ts";
import { SHIPPING_FEES_HTG as CLIENT_FEES } from "./commerce";
import { SHIPPING_FEES_HTG as SERVER_FEES } from "../../supabase/functions/_shared/checkout-delivery.ts";

const FULL = {
  shipping_full_name: "Test Client",
  shipping_phone: "+50900000000",
  shipping_street: "Rue 1",
  shipping_city: "Port-au-Prince",
  shipping_department: "Ouest",
};

describe("payment methods", () => {
  it("offers exactly HPay, Stripe and Cash, in that order", () => {
    expect([...OFFERED_PAYMENT_METHODS]).toEqual(["hpay", "stripe", "cash"]);
  });
  it("still accepts MonCash / NatCash server-side for compatibility", () => {
    expect(isCheckoutPaymentMethod("cash")).toBe(true);
    expect(isCheckoutPaymentMethod("moncash")).toBe(true);
    expect(isCheckoutPaymentMethod("natcash")).toBe(true);
    expect(isCheckoutPaymentMethod("bitcoin")).toBe(false);
    expect(isCheckoutPaymentMethod(undefined)).toBe(false);
    expect(CHECKOUT_PAYMENT_METHODS).toContain("hpay");
  });
});

describe("resolveDelivery", () => {
  it("defaults to shipping (current frontend) with the department fee", () => {
    const d = resolveDelivery(undefined, readShipFields(FULL));
    expect(d).toMatchObject({ ok: true, deliveryMethod: "shipping", shippingFee: 250 });
    expect(resolveDelivery("shipping", readShipFields({ ...FULL, shipping_department: "Grand'Anse" })))
      .toMatchObject({ ok: true, shippingFee: 500 });
  });

  it("requires a full address and a valid department for shipping", () => {
    expect(resolveDelivery("shipping", readShipFields({ ...FULL, shipping_street: "" })))
      .toEqual({ ok: false, error: "Adresse de livraison incomplète" });
    expect(resolveDelivery("shipping", readShipFields({ ...FULL, shipping_department: "Paris" })))
      .toEqual({ ok: false, error: "Département de livraison invalide" });
  });

  it("pickup is free, address optional, name and phone required", () => {
    const d = resolveDelivery("pickup", readShipFields({
      shipping_full_name: "Test",
      shipping_phone: "+50900000000",
      shipping_department: "Ouest",
    }));
    expect(d).toEqual({
      ok: true,
      deliveryMethod: "pickup",
      shippingFee: 0,
      ship: {
        shipping_full_name: "Test",
        shipping_phone: "+50900000000",
        shipping_street: null,
        shipping_city: null,
        shipping_department: "Ouest",
      },
    });
    expect(resolveDelivery("pickup", readShipFields({ shipping_full_name: "Test" })).ok).toBe(false);
    expect(resolveDelivery("drone", readShipFields(FULL))).toEqual({
      ok: false,
      error: "Mode de livraison invalide",
    });
  });

  it("never reads a client fee", () => {
    const d = resolveDelivery("pickup", readShipFields({ ...FULL, shipping_fee: 9999 } as never));
    expect(d.ok && d.shippingFee).toBe(0);
  });

  it("keeps client and server fee tables in sync", () => {
    expect(SERVER_FEES).toEqual(CLIENT_FEES);
  });
});

describe("singleSellerError", () => {
  it("allows several sellers for online payment with shipping", () => {
    expect(singleSellerError("hpay", "shipping", ["a", "b"])).toBeNull();
    expect(singleSellerError("stripe", "shipping", ["a", "b"])).toBeNull();
  });
  it("requires one seller for pickup or cash", () => {
    expect(singleSellerError("cash", "pickup", ["a", "a"])).toBeNull();
    expect(singleSellerError("cash", "shipping", ["a", "b"])).toMatch(/espèces/);
    expect(singleSellerError("hpay", "pickup", ["a", "b"])).toMatch(/retrait/i);
  });
});
