import { bytesToHex, concat, hexToBytes, keccak256, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CURRENT_RULE, type FallbackRule } from "./payment.ts";

/**
 * A pay code is the one secret a payer keeps. Two keys are derived from it:
 * - the reclaim key, which can redirect an unexecuted Jaunt vault (refund or re-route);
 * - the receipt key, which proves later that this payer paid a given invoice.
 * Nothing about the payer goes on chain except the addresses of these two keys,
 * hashed inside the vault salt and the receipt commitment.
 *
 * The number in the prefix is the payment's fallback rule (see payment.ts), so a code always leads back to
 * the address it was made for. "jaunt1" codes from before the 90-day rule keep working.
 */
const PREFIX: Record<FallbackRule, string> = { 1: "jaunt1", 2: "jaunt2" };

export type PayKeys = {
  code: string;
  /** When stuck money may go to the merchant. Part of the payment's address. */
  rule: FallbackRule;
  reclaimPrivateKey: Hex;
  reclaimKey: Address;
  receiptPrivateKey: Hex;
  receiptKey: Address;
};

function derive(secret: Hex, label: string): Hex {
  return keccak256(concat([stringToHex(`JAUNT_${label}_V1`), secret]));
}

/** Builds the readable code for a 32-byte secret: prefix + 64 hex chars in groups of 8. */
export function formatPayCode(secret: Hex, rule: FallbackRule = CURRENT_RULE): string {
  const body = secret.slice(2).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(body)) throw new Error("pay code secret must be 32 bytes");
  return `${PREFIX[rule]}-${body.match(/.{8}/g)!.join("-")}`;
}

/** Parses a pay code back to its secret and rule. Accepts any spacing, dashes and case. */
export function parsePayCode(code: string): { secret: Hex; rule: FallbackRule } {
  const clean = code.trim().toLowerCase().replace(/[\s-]/g, "");
  const rule = ([1, 2] as const).find((r) => clean.startsWith(PREFIX[r]));
  if (!rule) throw new Error("not a Jaunt pay code");
  const body = clean.slice(PREFIX[rule].length);
  if (!/^[0-9a-f]{64}$/.test(body)) throw new Error("pay code is damaged: expected 64 hex characters");
  return { secret: `0x${body}`, rule };
}

export function payKeysFromSecret(secret: Hex, rule: FallbackRule = CURRENT_RULE): PayKeys {
  if (hexToBytes(secret).length !== 32) throw new Error("pay code secret must be 32 bytes");
  const reclaimPrivateKey = derive(secret, "RECLAIM");
  const receiptPrivateKey = derive(secret, "RECEIPT");
  return {
    code: formatPayCode(secret, rule),
    rule,
    reclaimPrivateKey,
    reclaimKey: privateKeyToAccount(reclaimPrivateKey).address,
    receiptPrivateKey,
    receiptKey: privateKeyToAccount(receiptPrivateKey).address,
  };
}

export function payKeysFromCode(code: string): PayKeys {
  const { secret, rule } = parsePayCode(code);
  return payKeysFromSecret(secret, rule);
}

/** A fresh pay code from the platform's secure random source. */
export function newPayKeys(rule: FallbackRule = CURRENT_RULE): PayKeys {
  const secret = new Uint8Array(32);
  globalThis.crypto.getRandomValues(secret);
  return payKeysFromSecret(bytesToHex(secret), rule);
}
