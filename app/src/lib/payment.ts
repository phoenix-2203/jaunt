import "server-only";
import { linkPaidEvent, storedPaidEvent } from "@jaunt/sdk";
import { createPublicClient, decodeEventLog, http, isAddressEqual, type Hex, type PublicClient } from "viem";
import type { JauntChain } from "./chains";
import { publicClient, type Invoice } from "./invoice";
import type { Settlement } from "./settlement";

// The usual node forgets transactions after about a day on mainnet. These free ones still have them.
const OLDER: Record<number, string[]> = { 56: ["https://bsc-dataseed.bnbchain.org", "https://1rpc.io/bnb"], 97: ["https://bsc-testnet.drpc.org"] };
const nodes = (c: JauntChain): PublicClient[] => [
  publicClient(c),
  ...(/^http:/.test(c.rpcUrl) ? [] : OLDER[c.id]).map((u) => createPublicClient({ chain: c.chain, transport: http(u, { retryCount: 1, timeout: 8000 }) }) as PublicClient),
];

/** When a transaction paid this very invoice, read from the event its own contract wrote. Undefined if it didn't, or no node has it. */
async function checked(c: JauntChain, inv: Invoice, tx: Hex): Promise<Settlement | undefined> {
  for (const node of nodes(c)) {
    try {
      const r = await node.getTransactionReceipt({ hash: tx });
      const paid =
        r.status === "success" &&
        r.logs.some((l) => {
          if (!isAddressEqual(l.address, inv.book)) return false;
          try {
            const e = decodeEventLog({ abi: [inv.link ? linkPaidEvent : storedPaidEvent], data: l.data, topics: l.topics });
            return (e.args as { id: bigint }).id === inv.id;
          } catch {
            return false;
          }
        });
      if (!paid) return undefined;
      return { tx, time: Number((await node.getBlock({ blockNumber: r.blockNumber })).timestamp) };
    } catch {
      /* this node doesn't have it: ask the next one */
    }
  }
  return undefined;
}

/**
 * The transaction that paid an invoice, however long ago. The executor keeps a record of every one, whoever ran it.
 * Its word isn't taken: the transaction must hold the invoice contract's own event for this invoice.
 */
export async function findPayment(c: JauntChain, inv: Invoice): Promise<Settlement | undefined> {
  if (!inv.paid || !c.executorUrl) return undefined;
  try {
    const r = await fetch(`${c.executorUrl}/payments/${inv.book}/${inv.id}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    const { tx } = (r.ok ? await r.json() : {}) as { tx?: string };
    return tx && /^0x[0-9a-f]{64}$/i.test(tx) ? await checked(c, inv, tx as Hex) : undefined;
  } catch {
    return undefined;
  }
}
