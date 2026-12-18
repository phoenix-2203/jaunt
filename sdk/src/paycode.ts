import { bytesToHex, concat, hexToBytes, keccak256, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

/**
 * A pay code is the one secret a payer keeps. Two keys are derived from it:
 * - the reclaim key, which can redirect an unexecuted Jaunt vault (refund or re-route);
 * - the receipt key, which proves later that this payer paid a given invoice.
 * Nothing about the payer goes on chain except the addresses of these two keys,
 * hashed inside the vault salt and the receipt commitment.
 */
export const PAY_CODE_PREFIX = "jaunt1";

export type PayKeys = {
  code: string;
  reclaimPrivateKey: Hex;
  reclaimKey: Address;
  receiptPrivateKey: Hex;
  receiptKey: Address;
};

function derive(secret: Hex, label: string): Hex {
  return keccak256(concat([stringToHex(`JAUNT_${label}_V1`), secret]));
}

/** Builds the readable code for a 32-byte secret: prefix + 64 hex chars in groups of 8. */
export function formatPayCode(secret: Hex): string {
  const body = secret.slice(2).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(body)) throw new Error("pay code secret must be 32 bytes");
  return `${PAY_CODE_PREFIX}-${body.match(/.{8}/g)!.join("-")}`;
}

/** Parses a pay code back to its secret. Accepts any spacing, dashes and case. */
export function parsePayCode(code: string): Hex {
  const clean = code.trim().toLowerCase().replace(/[\s-]/g, "");
  if (!clean.startsWith(PAY_CODE_PREFIX)) throw new Error("not a Jaunt pay code");
  const body = clean.slice(PAY_CODE_PREFIX.length);
  if (!/^[0-9a-f]{64}$/.test(body)) throw new Error("pay code is damaged: expected 64 hex characters");
  return `0x${body}`;
}

export function payKeysFromSecret(secret: Hex): PayKeys {
  if (hexToBytes(secret).length !== 32) throw new Error("pay code secret must be 32 bytes");
  const reclaimPrivateKey = derive(secret, "RECLAIM");
  const receiptPrivateKey = derive(secret, "RECEIPT");
  return {
    code: formatPayCode(secret),
    reclaimPrivateKey,
    reclaimKey: privateKeyToAccount(reclaimPrivateKey).address,
    receiptPrivateKey,
    receiptKey: privateKeyToAccount(receiptPrivateKey).address,
  };
}

export function payKeysFromCode(code: string): PayKeys {
  return payKeysFromSecret(parsePayCode(code));
}

/** A fresh pay code from the platform's secure random source. */
export function newPayKeys(): PayKeys {
  const secret = new Uint8Array(32);
  globalThis.crypto.getRandomValues(secret);
  return payKeysFromSecret(bytesToHex(secret));
}
