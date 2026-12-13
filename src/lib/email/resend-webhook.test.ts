import crypto from "crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => false }));

import { verifyResendWebhookDetailed } from "@/lib/email/inbound-service";

const original = process.env.RESEND_WEBHOOK_SECRET;
afterEach(() => {
  if (original === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
  else process.env.RESEND_WEBHOOK_SECRET = original;
});

function sign(secretB64: string, id: string, ts: number, body: string) {
  const sig = crypto.createHmac("sha256", Buffer.from(secretB64, "base64")).update(`${id}.${ts}.${body}`).digest("base64");
  return `v1,${sig}`;
}

const keyA = Buffer.from("secret-a-0123456789").toString("base64");
const keyB = Buffer.from("secret-b-0123456789").toString("base64");
const body = JSON.stringify({ type: "email.received", data: { to: ["a@inbox.klirline.ca"] } });
const now = 1_800_000_000;

describe("verifyResendWebhookDetailed", () => {
  it("signature valide (whsec_)", () => {
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${keyA}`;
    expect(verifyResendWebhookDetailed(body, { "svix-id": "msg_1", "svix-timestamp": String(now), "svix-signature": sign(keyA, "msg_1", now, body) }, now)).toEqual({ ok: true });
  });
  it("rotation : plusieurs secrets, guillemets tolérés", () => {
    process.env.RESEND_WEBHOOK_SECRET = `"whsec_${keyA}", whsec_${keyB}`;
    expect(verifyResendWebhookDetailed(body, { "svix-id": "m", "svix-timestamp": String(now), "svix-signature": sign(keyB, "m", now, body) }, now).ok).toBe(true);
  });
  it("raisons d'échec", () => {
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${keyA}`;
    expect(verifyResendWebhookDetailed(body, { "svix-id": "m", "svix-timestamp": String(now), "svix-signature": sign(keyB, "m", now, body) }, now)).toEqual({ ok: false, reason: "signature_mismatch" });
    expect(verifyResendWebhookDetailed(body, { "svix-id": "m", "svix-timestamp": String(now - 1000), "svix-signature": sign(keyA, "m", now - 1000, body) }, now)).toEqual({ ok: false, reason: "stale_timestamp" });
    expect(verifyResendWebhookDetailed(body, {}, now)).toEqual({ ok: false, reason: "missing_headers" });
    delete process.env.RESEND_WEBHOOK_SECRET;
    expect(verifyResendWebhookDetailed(body, {}, now)).toEqual({ ok: false, reason: "no_secret" });
  });
});
