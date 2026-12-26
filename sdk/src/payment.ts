import type { Address } from "viem";
import { invoiceAction, type Action } from "./action.ts";
import { DEFAULT_MAX_TIP, FALLBACK_DELAY_SECONDS } from "./constants.ts";

/**
 * When stuck money may go to the merchant. The rule is part of the committed action, so it changes the
 * payment's address: everyone who computes that address must use the same one. A pay code carries its rule.
 *   2: 90 days after the invoice's due date. Codes that start with "jaunt2".
 *   1: right after the due date. Only for "jaunt1" codes made on testnet before the change.
 */
export type FallbackRule = 1 | 2;
export const CURRENT_RULE: FallbackRule = 2;

const UINT64_MAX = 2n ** 64n - 1n;

/** The last second at which only the payer can move the money. After it, anyone can send it to the merchant. */
export function fallbackDate(invoiceExpiry: bigint, rule: FallbackRule = CURRENT_RULE): bigint {
  if (rule === 1) return invoiceExpiry;
  const at = invoiceExpiry + FALLBACK_DELAY_SECONDS;
  return at > UINT64_MAX ? UINT64_MAX : at;
}

/**
 * The one way to build an invoice payment. The app, the server's quotes, the executor, the reclaim page and
 * the scripts all use it, because any difference gives a different address.
 * A payment still can't run after the due date: InvoiceBook refuses it.
 */
export function invoicePayment(p: {
  book: Address;
  invoice: { id: bigint; token: Address; payee: Address; amount: bigint; expiry: bigint };
  receiptKey: Address;
  rule: FallbackRule;
  maxTip?: bigint;
}): Action {
  return invoiceAction({
    book: p.book,
    invoiceId: p.invoice.id,
    token: p.invoice.token,
    amount: p.invoice.amount,
    maxTip: p.maxTip ?? DEFAULT_MAX_TIP,
    receiptKey: p.receiptKey,
    fallbackTo: p.invoice.payee,
    expiry: fallbackDate(p.invoice.expiry, p.rule),
  });
}
