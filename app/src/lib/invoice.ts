import { createPublicClient, http, keccak256, stringToHex, type Address, type Hex, type PublicClient } from "viem";
import { DEFAULT_MAX_TIP, holdAction, invoiceAction, invoiceBookAbi, jauntFactoryViewAbi, predictVault, type Action, type PayKeys } from "@jaunt/sdk";
import type { JauntChain } from "./chains";

export type Invoice = {
  id: bigint;
  token: Address;
  payee: Address;
  amount: bigint;
  expiry: bigint;
  paid: boolean;
  memo: Hex;
  receipt: Hex;
};

const clients = new Map<number, PublicClient>();
export function publicClient(c: JauntChain): PublicClient {
  let pc = clients.get(c.id);
  if (!pc) {
    pc = createPublicClient({ chain: c.chain, transport: http(c.rpcUrl) }) as PublicClient;
    clients.set(c.id, pc);
  }
  return pc;
}

export async function readInvoice(c: JauntChain, book: Address, id: bigint): Promise<Invoice> {
  const r = await publicClient(c).readContract({ address: book, abi: invoiceBookAbi, functionName: "invoice", args: [id] });
  return { id, ...r };
}

/** The memo stored on chain is a hash of the merchant's note; the note itself travels in the link. */
export function memoHash(note: string): Hex {
  return note.trim() ? keccak256(stringToHex(note.trim())) : `0x${"00".repeat(32)}`;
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
  book: Address;
  invoice: Invoice;
  keys: Pick<PayKeys, "reclaimKey" | "receiptKey">;
  maxTip?: bigint;
}): PayPlan {
  const maxTip = p.maxTip ?? DEFAULT_MAX_TIP;
  const action = invoiceAction({
    book: p.book,
    invoiceId: p.invoice.id,
    token: p.invoice.token,
    amount: p.invoice.amount,
    maxTip,
    receiptKey: p.keys.receiptKey,
    // If the vault is never executed or reclaimed, the money still reaches the merchant after expiry.
    fallbackTo: p.invoice.payee,
    expiry: p.invoice.expiry,
  });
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
