import { linkPaidEvent, storedPaidEvent } from "@jaunt/sdk";
import type { Hex } from "viem";
import type { JauntChain } from "./chains";
import { publicClient, type Invoice } from "./invoice";

/** The transaction that paid an invoice, and when. */
export type Settlement = { tx: Hex; time: number };

// The browser searches recent blocks itself: about 35 minutes of BNB Chain. Public nodes don't search older ones for free.
const WINDOW = 4_900n;
const key = (c: JauntChain, ref: string) => `jaunt:settled:${c.id}:${ref}`;
const tried = new Map<string, number>();
/** For a receipt whose payment couldn't be found: say so, never leave it out. */
export const NOT_FOUND = "Payment date and transaction not available";

function kept(c: JauntChain, ref: string): Settlement | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(key(c, ref)) ?? "null") as Settlement | null;
    return v && /^0x[0-9a-f]{64}$/i.test(v.tx) && Number.isFinite(v.time) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** From the browser's own search of recent blocks. The event must come from this invoice's contract and name this invoice. */
async function recent(c: JauntChain, inv: Invoice): Promise<Settlement | undefined> {
  try {
    const pc = publicClient(c);
    const latest = await pc.getBlockNumber();
    const range = { address: inv.book, args: { id: inv.id }, fromBlock: latest > WINDOW ? latest - WINDOW : 0n, toBlock: latest };
    const [log] = inv.link ? await pc.getLogs({ ...range, event: linkPaidEvent }) : await pc.getLogs({ ...range, event: storedPaidEvent });
    return log && { tx: log.transactionHash, time: Number((await pc.getBlock({ blockNumber: log.blockNumber })).timestamp) };
  } catch {
    return undefined;
  }
}

/** From Jaunt's record of every payment, which the server checks against the chain before answering. */
async function older(c: JauntChain, ref: string): Promise<Settlement | undefined> {
  try {
    const r = await fetch(`/api/payment?chain=${c.key}&id=${ref}`);
    return r.ok ? ((await r.json()) as Settlement) : undefined;
  } catch {
    return undefined;
  }
}

const looking = new Map<string, Promise<Settlement | undefined>>();

/** Kept in this browser once found. `again` looks right away, even if a search a moment ago found nothing. */
export async function settlementOf(c: JauntChain, ref: string, inv: Invoice, again = false): Promise<Settlement | undefined> {
  const k = key(c, ref);
  const known = kept(c, ref);
  if (known || !inv.paid) return known;
  if (!again && Date.now() - (tried.get(k) ?? 0) < 60_000) return undefined;
  const job =
    looking.get(k) ??
    (async () => {
      const found = (await recent(c, inv)) ?? (await older(c, ref));
      if (!found) tried.set(k, Date.now());
      try {
        if (found) localStorage.setItem(k, JSON.stringify(found));
      } catch {
        /* storage blocked: it's still on this receipt */
      }
      return found;
    })().finally(() => looking.delete(k));
  looking.set(k, job);
  return job;
}
