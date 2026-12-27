import { parseEventLogs, parseUnits } from "viem";
import { encodeLinkRef, invoiceBookAbi, linkMemo, newLinkSecret } from "@jaunt/sdk";
import { CHAINS, isDeployed } from "@/lib/chains";
import { memoHash, publicClient } from "@/lib/invoice";
import { simulatorWallet } from "@/lib/simulator";
import { bad, clientKey, json, limited, linksReady } from "@/lib/server";

/** Testnet only: an invoice to the demo merchant, so anyone can try Jaunt with no wallet. */
export async function POST(req: Request) {
  if (limited(`inv:${clientKey(req)}`, 5, 600_000)) return bad("Demo invoice limit reached. Try again in 10 minutes.", 429);
  const c = CHAINS[97];
  const w = simulatorWallet();
  if (!isDeployed(c) || !w) return bad("The testnet demo isn't configured.", 503);
  const b = ((await req.json().catch(() => null)) ?? {}) as { amount?: string; note?: string };
  const amount = Number(b.amount ?? "25");
  if (!Number.isFinite(amount) || amount < 1 || amount > 500) return bad("Amount must be between 1 and 500.");
  const note = String(b.note ?? "").slice(0, 140);
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 3 * 86_400);
  const units = parseUnits(amount.toFixed(2), 18);
  // The link is the invoice: nothing to send, nothing to pay for.
  if (c.linkBook && (await linksReady(c))) {
    const secret = newLinkSecret();
    const id = encodeLinkRef(97n, c.linkBook, { token: c.token, payee: w.account.address, amount: units, expiry, memo: linkMemo(secret, note) });
    return json({ id, secret: secret.slice(2), payee: w.account.address });
  }
  try {
    const hash = await w.writeContract({ address: c.book, abi: invoiceBookAbi, functionName: "create", args: [c.token, units, w.account.address, expiry, memoHash(note)] });
    const receipt = await publicClient(c).waitForTransactionReceipt({ hash, timeout: 60_000 });
    const [ev] = parseEventLogs({ abi: invoiceBookAbi, eventName: "InvoiceCreated", logs: receipt.logs });
    if (!ev) return bad("Invoice transaction didn't emit InvoiceCreated.", 502);
    return json({ id: ev.args.id.toString(), hash, payee: w.account.address });
  } catch (e) {
    return bad(`Testnet transaction failed: ${(e as Error).message.split("\n")[0].slice(0, 160)}`, 502);
  }
}
