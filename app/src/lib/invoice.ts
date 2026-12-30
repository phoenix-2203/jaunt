import { BaseError, ContractFunctionRevertedError, ContractFunctionZeroDataError, createPublicClient, fallback, http, keccak256, stringToHex, type Address, type Hex, type PublicClient } from "viem";
import { decodeLinkRef, DEFAULT_MAX_TIP, holdAction, invoiceBookAbi, invoicePayment, jauntFactoryViewAbi, LINK_REF, linkBookAbi, linkInvoiceId, linkMemo, linkName, predictVault, type Action, type PayKeys } from "@jaunt/sdk";
import type { JauntChain } from "./chains";

export type Invoice = {
  id: bigint;
  /** The contract that settles it: InvoiceBook, or LinkBook for an invoice whose terms are in its link. */
  book: Address;
  link?: boolean;
  token: Address;
  payee: Address;
  amount: bigint;
  expiry: bigint;
  paid: boolean;
  memo: Hex;
  receipt: Hex;
};

/** The first node that answers. If one refuses or is down, the next is asked. */
export const nodes = (c: JauntChain) => fallback(c.rpcUrls.map((u) => http(u, { retryCount: 1, timeout: 8_000 })), { retryCount: 1 });

const clients = new Map<number, PublicClient>();
export function publicClient(c: JauntChain): PublicClient {
  let pc = clients.get(c.id);
  if (!pc) {
    pc = createPublicClient({ chain: c.chain, transport: nodes(c) }) as PublicClient;
    clients.set(c.id, pc);
  }
  return pc;
}

class BadLink extends Error {}

/** Why an invoice couldn't be read. Only a bad link is the link's fault: a node that's down says nothing about it. */
export function whyUnread(e: unknown): "damaged" | "missing" | "unreachable" {
  if (e instanceof BadLink) return "damaged";
  const refused = e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError || x instanceof ContractFunctionZeroDataError);
  return refused ? "missing" : "unreachable";
}

/** What a link names an invoice by: a number for one stored on chain, or the terms themselves. */
export const isInvoiceRef = (s: unknown): s is string => typeof s === "string" && (/^\d{1,12}$/.test(s) || LINK_REF.test(s));

/** "#4", or a short name such as "#K7F3-92QD". */
export const invoiceName = (ref: string) => `#${LINK_REF.test(ref) ? linkName(ref) : ref}`;

export async function readInvoice(c: JauntChain, ref: string): Promise<Invoice> {
  if (LINK_REF.test(ref)) {
    const t = c.linkBook && c.token && decodeLinkRef(BigInt(c.id), c.linkBook, c.token, ref);
    if (!t || !c.linkBook) throw new BadLink("This link is incomplete or damaged.");
    const id = linkInvoiceId(BigInt(c.id), c.linkBook, t);
    const receipt = await publicClient(c).readContract({ address: c.linkBook, abi: linkBookAbi, functionName: "receiptOf", args: [id] });
    return { ...t, id, book: c.linkBook, link: true, receipt, paid: BigInt(receipt) !== 0n };
  }
  const r = await publicClient(c).readContract({ address: c.book!, abi: invoiceBookAbi, functionName: "invoice", args: [BigInt(ref)] });
  return { ...r, id: BigInt(ref), book: c.book! };
}

/** The memo stored on chain is a hash of the merchant's note; the note itself travels in the link. */
export function memoHash(note: string): Hex {
  return note.trim() ? keccak256(stringToHex(note.trim())) : `0x${"00".repeat(32)}`;
}

/** Whether the note in a link is the one this invoice was made with. */
export function noteMatches(inv: Invoice, note: string, secret: string): boolean {
  if (!inv.link) return memoHash(note) === inv.memo;
  return /^[0-9a-f]{32}$/i.test(secret) && linkMemo(`0x${secret}`, note) === inv.memo;
}

/** A pay link's path. The note and its secret ride after "#", which browsers never send to a server. */
export function payPath(chainKey: string, ref: string, note = "", secret = ""): string {
  const h = new URLSearchParams({ ...(note && { n: note }), ...(note && secret && { k: secret }) }).toString().replace(/\+/g, "%20");
  return `/pay/${chainKey}/${ref}${h ? `#${h}` : ""}`;
}

export type PayPlan = {
  action: Action;
  vault: Address;
  /** What the vault must receive: invoice amount plus the executor's capped tip. */
  fundAmount: bigint;
};

export async function vaultCodeHash(c: JauntChain, factory: Address): Promise<Hex> {
  return publicClient(c).readContract({ address: factory, abi: jauntFactoryViewAbi, functionName: "vaultCodeHash" });
}

export function planInvoicePayment(p: {
  factory: Address;
  codeHash: Hex;
  invoice: Invoice;
  keys: Pick<PayKeys, "reclaimKey" | "receiptKey" | "rule">;
  maxTip?: bigint;
}): PayPlan {
  const maxTip = p.maxTip ?? DEFAULT_MAX_TIP;
  const action = invoicePayment({ book: p.invoice.book, invoice: p.invoice, receiptKey: p.keys.receiptKey, rule: p.keys.rule, maxTip });
  return { action, vault: predictVault(p.factory, p.codeHash, action, p.keys.reclaimKey), fundAmount: p.invoice.amount + maxTip };
}

/** Where a failed swap back to ZEC returns the money: a one-time address only the payer's pay code can move. */
export function planHold(p: { factory: Address; codeHash: Hex; token: Address; reclaimKey: Address }): { action: Action; vault: Address } {
  const action = holdAction(p.token);
  return { action, vault: predictVault(p.factory, p.codeHash, action, p.reclaimKey) };
}

/** What the relay may keep from a reclaim: 0.02, the same cap as an execution tip. */
export const RELAY_TIP = DEFAULT_MAX_TIP;

export const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "v", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
  { type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [] },
] as const;
