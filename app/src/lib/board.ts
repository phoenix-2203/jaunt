import "server-only";
import { invoiceBookAbi, linkBookAbi } from "@jaunt/sdk";
import { CHAINS, isDeployed } from "./chains";
import { publicClient, readInvoice } from "./invoice";
import { getRate, type Rate } from "./rate";

export type BoardRow = { kind: "quote" | "invoice"; from: string; to: string; amount: string; eta: string; status: "LIVE" | "PAID" | "OPEN" | "EXPIRED"; chain: string; href?: string };
export type BoardData = { rows: BoardRow[]; quote?: Rate; invoices: number; /** Paid invoices per network. */ paid: { mainnet: number; testnet: number }; at: string };

let cached: { at: number; body: BoardData } | undefined;

/** A live NEAR Intents quote and the latest real invoices on chain. Cached 30 s. */
export async function getBoard(): Promise<BoardData> {
  if (cached && Date.now() - cached.at < 30_000) return cached.body;
  const rows: BoardRow[] = [];
  const quote = await getRate(25).catch(() => undefined);
  let invoices = 0;
  const paid = { mainnet: 0, testnet: 0 };
  for (const c of [CHAINS[56], CHAINS[97]]) {
    if (!isDeployed(c)) continue;
    const n = await publicClient(c).readContract({ address: c.book, abi: invoiceBookAbi, functionName: "count" }).catch(() => 0n);
    invoices += Number(n);
    if (c.linkBook) {
      const settled = Number(await publicClient(c).readContract({ address: c.linkBook, abi: linkBookAbi, functionName: "paidCount" }).catch(() => 0n));
      invoices += settled;
      paid[c.live ? "mainnet" : "testnet"] += settled;
    }
    const now = BigInt(Math.floor(Date.now() / 1000));
    for (let i = n - 1n; i >= 0n; i--) {
      const inv = await readInvoice(c, String(i)).catch(() => undefined);
      if (!inv) continue;
      if (inv.paid) paid[c.live ? "mainnet" : "testnet"]++;
      if (rows.length >= 5) continue;
      rows.push({
        kind: "invoice",
        from: "ZEC",
        to: `INV #${i} ${c.live ? "BNB" : "TEST"}`,
        amount: (Number(inv.amount / 10n ** 16n) / 100).toFixed(2),
        eta: "",
        status: inv.paid ? "PAID" : inv.expiry < now ? "EXPIRED" : "OPEN",
        chain: c.key,
        href: `/pay/${c.key}/${i}`,
      });
      if (n - i > 40n) break; // keep the scan bounded as invoices grow
    }
  }
  const body: BoardData = { rows, quote, invoices, paid, at: new Date().toISOString() };
  cached = { at: Date.now(), body };
  return body;
}
