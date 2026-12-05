/**
 * Identifiers carried on the HPay browser return.
 * The query string is not a payment receipt. The server confirms with
 * POST /checkout/ action=retrieve (or a signed webhook).
 */

const CHECKOUTS = new Set(["hpay_return", "hpay_success"]);
const ORDER_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_ID = /^cs_[A-Za-z0-9]+_[A-Za-z0-9]+$/;

export type PendingWallet = { orderId?: string; method?: string } | null;

export type HpayBrowserReturn = {
  orderId: string | null;
  sessionId: string | null;
  guestToken: string | null;
  reportedStatus: string | null;
};

export function readHpayBrowserReturn(
  params: URLSearchParams,
  pending: PendingWallet,
  guestToken: string | null,
): HpayBrowserReturn | null {
  const checkout = params.get("checkout");
  if (!checkout || !CHECKOUTS.has(checkout)) return null;

  const queryOrder = params.get("order_id") || params.get("transaction_id");
  const pendingOrder = pending?.method === "hpay" ? pending.orderId ?? null : null;
  const orderId = [queryOrder, pendingOrder].find((value) =>
    typeof value === "string" && ORDER_UUID.test(value)
  ) ?? null;

  const rawSession = params.get("session_id") || params.get("s");
  const sessionId = rawSession && SESSION_ID.test(rawSession.trim())
    ? rawSession.trim()
    : null;
  const reportedStatus = params.get("status")?.trim() || null;

  return { orderId, sessionId, guestToken, reportedStatus };
}
