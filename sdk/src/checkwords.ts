import { wordlist } from "@scure/bip39/wordlists/english";
import type { Address } from "viem";

const ROUNDS = 600_000;

/**
 * Four words that stand for an address, the same every time. The person getting paid tells the payer their
 * words once, over a call or a chat the payer trusts. If someone swaps the address in a link, the words change.
 *
 * Making another address with the same four words takes about 2^44 tries, and each try is slowed down
 * 600,000 times, so it isn't practical. The words are public: they give no access to anything.
 */
export async function checkWords(address: Address): Promise<string[]> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(address.toLowerCase()), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("JAUNT_CHECK_WORDS_V1"), iterations: ROUNDS }, key, 64));
  let n = bits.reduce((a, b) => (a << 8n) | BigInt(b), 0n);
  return Array.from({ length: 4 }, () => {
    const w = wordlist[Number(n & 2047n)];
    n >>= 11n;
    return w;
  });
}
