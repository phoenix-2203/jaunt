import { base64 } from "@scure/base";
import { entropyToMnemonic, mnemonicToSeedSync } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { concat, hexToBytes, keccak256, stringToHex, type Hex } from "viem";
import { parsePayCode } from "./paycode.ts";

/**
 * A one-time Zcash wallet made from a pay code. 1Click publishes a swap's refund address, so giving it
 * the payer's own address would tie all of that payer's payments together. This address belongs to one
 * payment only. The phrase restores it in a Zcash wallet, in the first account.
 */
export type RefundWallet = {
  /** Mainnet unified address with an Orchard receiver only: a refund can only arrive shielded. */
  address: string;
  /** 24-word BIP 39 phrase. Anyone who has it can spend what the address receives. */
  phrase: string;
};

type AddressModule = { memory: WebAssembly.Memory; buffer(): number; derive(len: number): number };
let loading: Promise<AddressModule> | undefined;

function load(): Promise<AddressModule> {
  // Loaded on first use, so pages that never need a Zcash address don't download it.
  loading ??= import("./zcash-address-wasm.ts")
    .then(({ ZCASH_ADDRESS_WASM }) => WebAssembly.instantiate(base64.decode(ZCASH_ADDRESS_WASM) as BufferSource))
    .then((r) => (r as unknown as WebAssembly.WebAssemblyInstantiatedSource).instance.exports as unknown as AddressModule);
  loading.catch(() => (loading = undefined));
  return loading;
}

/** The first shielded address of a 64-byte wallet seed (ZIP 32, account 0). */
export async function zcashAddressFromSeed(seed: Uint8Array): Promise<string> {
  if (seed.length !== 64) throw new Error("a Zcash wallet seed is 64 bytes");
  const m = await load();
  const at = m.buffer();
  new Uint8Array(m.memory.buffer, at, 64).set(seed);
  const len = m.derive(64);
  if (len === 0) throw new Error("this seed can't make a Zcash address");
  return new TextDecoder().decode(new Uint8Array(m.memory.buffer, at, len).slice());
}

export function refundPhraseFromSecret(secret: Hex): string {
  if (hexToBytes(secret).length !== 32) throw new Error("pay code secret must be 32 bytes");
  return entropyToMnemonic(hexToBytes(keccak256(concat([stringToHex("JAUNT_ZCASH_REFUND_V1"), secret]))), wordlist);
}

export async function refundWalletFromCode(code: string): Promise<RefundWallet> {
  const phrase = refundPhraseFromSecret(parsePayCode(code).secret);
  return { phrase, address: await zcashAddressFromSeed(mnemonicToSeedSync(phrase)) };
}
