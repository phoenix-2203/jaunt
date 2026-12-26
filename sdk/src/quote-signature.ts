import { ed25519 } from "@noble/curves/ed25519";
import { base58 } from "@scure/base";
import { sha256, stringToBytes } from "viem";
import type { OneClickQuoteResponse } from "./oneclick.ts";

/** 1Click's quote-signing key, as published in its own SDK (@defuse-protocol/one-click-sdk-typescript 0.1.26). */
export const ONE_CLICK_SIGNING_KEY = "reYaWhvwu8Jzo3WUM3zhn6VrhuMEF4eADL17qtRVifc";

const REQUEST_FIELDS = [
  "dry", "swapType", "slippageTolerance", "originAsset", "depositType", "destinationAsset", "amount",
  "refundTo", "refundType", "recipient", "recipientType", "deadline",
] as const;
// Signed only when they are set.
const REQUEST_OPTIONAL = ["quoteWaitingTimeMs", "referral", "virtualChainRecipient", "virtualChainRefundRecipient", "customRecipientMsg"] as const;
const QUOTE_FIELDS = [
  "amountIn", "amountInFormatted", "amountInUsd", "minAmountIn", "amountOut", "amountOutFormatted", "amountOutUsd", "minAmountOut",
] as const;
const QUOTE_OPTIONAL = ["depositAddress", "depositMemo", "deadline", "timeWhenInactive", "timeEstimate", "refundFee", "withdrawFee"] as const;

/** The exact text 1Click signs: request and quote fields merged, keys sorted, empty ones left out. */
export function signedQuoteText(r: OneClickQuoteResponse): string {
  const req = r.quoteRequest;
  const quote = r.quote as unknown as Record<string, unknown>;
  const all: Record<string, unknown> = {};
  for (const k of REQUEST_FIELDS) all[k] = req[k];
  for (const k of REQUEST_OPTIONAL) if (req[k]) all[k] = req[k];
  for (const k of QUOTE_FIELDS) all[k] = quote[k];
  if (!req.dry) {
    // The quote's own deadline replaces the request's, as in 1Click's SDK.
    for (const k of QUOTE_OPTIONAL) all[k] = quote[k] || undefined;
  }
  all.timestamp = r.timestamp;
  return JSON.stringify(Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]])));
}

/** True only if 1Click signed this quote, including its deposit address. `appFees` isn't covered by the signature. */
export function verifyQuoteSignature(r: OneClickQuoteResponse, signingKey = ONE_CLICK_SIGNING_KEY): boolean {
  try {
    const sig = base58.decode((r.signature ?? "").replace(/^ed25519:/, ""));
    const digest = base58.encode(sha256(stringToBytes(signedQuoteText(r)), "bytes"));
    return ed25519.verify(sig, stringToBytes(digest), base58.decode(signingKey), { zip215: false });
  } catch {
    return false;
  }
}

/** Throws unless 1Click signed the quote, it is a real one, and every expected request field matches. */
export function assertQuote(r: OneClickQuoteResponse, expected: Record<string, string | number>): void {
  if (!verifyQuoteSignature(r)) throw new Error("1Click's signature on this quote doesn't check out. Not using it.");
  if (r.quoteRequest.dry || !r.quote.depositAddress) throw new Error("This is a practice quote, not a real one.");
  if (r.quote.depositMemo) throw new Error("This quote needs a memo Jaunt doesn't send. Not using it.");
  if (Array.isArray(r.quoteRequest.appFees) && r.quoteRequest.appFees.length) throw new Error("This quote carries an extra fee. Not using it.");
  for (const [k, v] of Object.entries(expected)) {
    if (String(r.quoteRequest[k]).toLowerCase() !== String(v).toLowerCase()) throw new Error(`This quote has a different ${k}. Not using it.`);
  }
}
