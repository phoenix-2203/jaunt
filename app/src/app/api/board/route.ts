import { CHAINS, isDeployed } from "@/lib/chains";
import { publicClient, readInvoice } from "@/lib/invoice";
import { getRate } from "@/lib/rate";
import { invoiceBookAbi } from "@jaunt/sdk";
import { json } from "@/lib/server";

export type BoardRow = { kind: "quote" | "invoice"; from: string; to: string; amount: string; eta: string; status: "LIVE" | "PAID" | "OPEN" | "EXPIRED"; chain: string; href?: string };

let cached: { at: number; body: unknown } | undefined;

/** The departure board: a live NEAR Intents quote and the latest real invoices on chain. Cached 30 s. */
export async function GET() {
  if (cached && Date.now() - cached.at < 30_000) return json(cached.body, { maxAge: 30 });
  const rows: BoardRow[] = [];
  const quote = await getRate(25).catch(() => undefined);
  if (quote) rows.push({ kind: "quote", from: "ZEC", to: "QUOTE LIVE", amount: Number(quote.zecIn).toFixed(4), eta: `${Math.max(1, Math.round(quote.seconds / 60))}M`, status: "LIVE", chain: "mainnet" });
  let invoices = 0;
  for (const c of [CHAINS[56], CHAINS[97]]) {
    if (!isDeployed(c)) continue;
    const n = await publicClient(c).readContract({ address: c.book, abi: invoiceBookAbi, functionName: "count" }).catch(() => 0n);
    invoices += Number(n);
    const now = BigInt(Math.floor(Date.now() / 1000));
    for (let i = n - 1n; i >= 0n && i >= n - 5n; i--) {
      const inv = await readInvoice(c, c.book, i).catch(() => undefined);
      if (!inv) continue;
      const whole = Number(inv.amount / 10n ** 16n) / 100;
      rows.push({
        kind: "invoice",
        from: "ZEC",
        to: `INV #${i} ${c.live ? "BNB" : "TEST"}`,
        amount: whole.toFixed(2),
        eta: "",
        status: inv.paid ? "PAID" : inv.expiry < now ? "EXPIRED" : "OPEN",
        chain: c.key,
        href: `/pay/${c.key}/${i}`,
      });
    }
  }
  const body = { rows: rows.slice(0, 5), quote, invoices, at: new Date().toISOString() };
  cached = { at: Date.now(), body };
  return json(body, { maxAge: 30 });
}
