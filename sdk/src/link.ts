import { encodeAbiParameters, getAddress, hexToBytes, isAddress, keccak256, stringToHex, toHex, type Address, type Hex } from "viem";

/**
 * Invoices that need no transaction to create (LinkBook). The link carries the terms, and the invoice's id is
 * the hash of those terms, so nobody can change one without making a different invoice.
 */
export type LinkTerms = { token: Address; payee: Address; amount: bigint; expiry: bigint; memo: Hex };

export const LINK_TERMS_TUPLE = {
  type: "tuple",
  components: [
    { name: "token", type: "address" },
    { name: "payee", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "expiry", type: "uint64" },
    { name: "memo", type: "bytes32" },
  ],
} as const;

/** uint256(keccak256(abi.encode(chainId, book, terms))), as `LinkBook.idOf`. */
export function linkInvoiceId(chainId: bigint, book: Address, t: LinkTerms): bigint {
  return BigInt(keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }, LINK_TERMS_TUPLE], [chainId, book, t])));
}

/** 16 random bytes kept in the link's fragment. They keep a short note from being guessed from its hash, and make each invoice unique. */
export function newLinkSecret(): Hex {
  return toHex(crypto.getRandomValues(new Uint8Array(16)));
}

export function linkMemo(secret: Hex, note: string): Hex {
  if (!/^0x[0-9a-f]{32}$/i.test(secret)) throw new Error("the link's secret must be 16 bytes");
  return keccak256(encodeAbiParameters([{ type: "bytes16" }, { type: "string" }], [secret, note.trim()]));
}

/** Amounts in a link are in cents, so the link stays short. Both of Jaunt's tokens have 18 decimals. */
const CENT = 10n ** 16n;
const MAX_CENTS = 2n ** 48n - 1n;
const MAX_TIME = 2n ** 40n - 1n;

const b64 = {
  to: (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_"),
  from: (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
};

const checksum = (chainId: bigint, book: Address, body: Uint8Array) =>
  hexToBytes(keccak256(encodeAbiParameters([{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "bytes" }], ["JAUNT_LINK_V1", chainId, book, toHex(body)]))).slice(0, 3);

/** 88 characters that fit in a URL path: payee (20 bytes), cents (6), due time (5), memo (32), checksum (3). */
export const LINK_REF = /^[A-Za-z0-9_-]{88}$/;

export function encodeLinkRef(chainId: bigint, book: Address, t: LinkTerms): string {
  if (t.amount <= 0n || t.amount % CENT !== 0n || t.amount / CENT > MAX_CENTS) throw new Error("the amount must be in whole cents");
  if (t.expiry <= 0n || t.expiry > MAX_TIME) throw new Error("the due date is out of range");
  const body = hexToBytes(`${t.payee}${(t.amount / CENT).toString(16).padStart(12, "0")}${t.expiry.toString(16).padStart(10, "0")}${t.memo.slice(2)}` as Hex);
  return b64.to(new Uint8Array([...body, ...checksum(chainId, book, body)]));
}

/** Reads a link's terms. A link that was cut short, mistyped or made for another network gives undefined, never a different payee. */
export function decodeLinkRef(chainId: bigint, book: Address, token: Address, ref: string): LinkTerms | undefined {
  if (!LINK_REF.test(ref)) return undefined;
  const all = b64.from(ref);
  const body = all.slice(0, 63);
  if (toHex(checksum(chainId, book, body)) !== toHex(all.slice(63))) return undefined;
  const hex = toHex(body).slice(2);
  const payee = `0x${hex.slice(0, 40)}`;
  if (!isAddress(payee) || /^0x0{40}$/.test(payee)) return undefined;
  const amount = BigInt(`0x${hex.slice(40, 52)}`) * CENT;
  if (amount === 0n) return undefined;
  return { token, payee: getAddress(payee), amount, expiry: BigInt(`0x${hex.slice(52, 62)}`), memo: `0x${hex.slice(62)}` };
}

/** A short name people can read out, such as K7F3-92QD. Only a label: the link itself is what's checked. */
export function linkName(ref: string): string {
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // no 0/O, 1/I/L
  let n = BigInt(keccak256(stringToHex(ref)));
  let out = "";
  for (let i = 0; i < 8; i++, n /= 31n) out += alphabet[Number(n % 31n)];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}
