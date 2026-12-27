import { parseAbiItem, type Hex } from "viem";
import type { JauntChain } from "./chains";
import { publicClient, type Invoice } from "./invoice";

/** The transaction that paid an invoice, and when. */
export type Settlement = { tx: Hex; time: number };

const LINK_PAID = parseAbiItem("event InvoicePaid(uint256 indexed id, address indexed payee, address token, uint256 amount, uint64 expiry, bytes32 memo, bytes32 receipt)");
const OLD_PAID = parseAbiItem("event InvoicePaid(uint256 indexed id, bytes32 receipt)");
// Public nodes only search recent blocks for free: about 35 minutes of BNB Chain. So the answer is kept here once found.
const WINDOW = 4_900n;
const key = (c: JauntChain, ref: string) => `jaunt:settled:${c.id}:${ref}`;
const tried = new Map<string, number>();

function kept(c: JauntChain, ref: string): Settlement | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(key(c, ref)) ?? "null") as Settlement | null;
    return v && /^0x[0-9a-f]{64}$/i.test(v.tx) && Number.isFinite(v.time) ? v : undefined;
  } catch {
    return undefined;
  }
}

export async function settlementOf(c: JauntChain, ref: string, inv: Invoice): Promise<Settlement | undefined> {
  const known = kept(c, ref);
  if (known || !inv.paid || Date.now() - (tried.get(key(c, ref)) ?? 0) < 60_000) return known;
  try {
    const pc = publicClient(c);
    const latest = await pc.getBlockNumber();
    const range = { address: inv.book, args: { id: inv.id }, fromBlock: latest > WINDOW ? latest - WINDOW : 0n, toBlock: latest };
    const [log] = inv.link ? await pc.getLogs({ ...range, event: LINK_PAID }) : await pc.getLogs({ ...range, event: OLD_PAID });
    if (!log) tried.set(key(c, ref), Date.now());
    if (!log) return undefined;
    const found = { tx: log.transactionHash, time: Number((await pc.getBlock({ blockNumber: log.blockNumber })).timestamp) };
    try {
      localStorage.setItem(key(c, ref), JSON.stringify(found));
    } catch {
      /* storage blocked: it's still on this receipt */
    }
    return found;
  } catch {
    return undefined;
  }
}
