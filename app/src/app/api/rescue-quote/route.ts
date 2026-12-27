import { isAddress, type Address } from "viem";
import { bscToZecQuoteBody } from "@jaunt/sdk";
import { CHAINS, isDeployed } from "@/lib/chains";
import { erc20Abi, planHold, planInvoicePayment, publicClient, readInvoice, RELAY_TIP, vaultCodeHash } from "@/lib/invoice";
import { bad, clientKey, json, limited, quoteSwap, ruleFrom } from "@/lib/server";

/**
 * Quotes the swap that turns stuck BSC-USD back into ZEC for the payer. The amount is what the payment's
 * one-time address holds, less the relay's 0.02. The browser checks 1Click's signature on the answer
 * before the pay code signs anything.
 */
export async function POST(req: Request) {
  if (limited(`resc:${clientKey(req)}`, 20, 60_000)) return bad("Too many quotes. Wait a minute.", 429);
  const b = (await req.json().catch(() => null)) as Record<string, string> | null;
  if (!b) return bad("Send JSON.");
  const c = CHAINS[56];
  if (!isDeployed(c)) return bad("Jaunt isn't deployed on BNB Smart Chain yet.", 503);
  if (!/^\d{1,12}$/.test(String(b.invoiceId ?? ""))) return bad("invoiceId must be a number.");
  if (!isAddress(b.reclaimKey ?? "") || !isAddress(b.receiptKey ?? "")) return bad("reclaimKey and receiptKey must be addresses.");
  const rule = ruleFrom(b.rule, c.id);
  if (!rule) return bad("This pay code can't be used on this network.");
  if (b.from !== "payment" && b.from !== "hold") return bad("from must be payment or hold.");
  const zcashAddress = String(b.zcashAddress ?? "").trim();
  if (!/^u1[02-9ac-hj-np-z]{40,400}$/.test(zcashAddress)) return bad("zcashAddress must be a shielded Zcash address (u1…).");

  const invoice = await readInvoice(c, c.book, BigInt(b.invoiceId)).catch(() => null);
  if (!invoice) return bad("No such invoice.", 404);
  if (invoice.token.toLowerCase() !== c.token.toLowerCase()) return bad("This invoice isn't priced in BSC-USD.", 409);
  try {
    const codeHash = await vaultCodeHash(c, c.factory);
    const keys = { reclaimKey: b.reclaimKey as Address, receiptKey: b.receiptKey as Address, rule };
    const hold = planHold({ factory: c.factory, codeHash, token: c.token, reclaimKey: keys.reclaimKey }).vault;
    const vault = b.from === "hold" ? hold : planInvoicePayment({ factory: c.factory, codeHash, book: c.book, invoice, keys }).vault;
    const balance = await publicClient(c).readContract({ address: c.token, abi: erc20Abi, functionName: "balanceOf", args: [vault] });
    if (balance <= RELAY_TIP) return bad("There isn't enough at this address to reclaim.", 409);
    const signed = await quoteSwap(
      bscToZecQuoteBody({ amountIn: balance - RELAY_TIP, zcashAddress, refundTo: hold, deadline: new Date(Date.now() + 60 * 60_000) }),
      b.confidential === "true",
    );
    return json({ signed });
  } catch (e) {
    const m = (e as Error).message;
    if (/too low/i.test(m)) return bad("This is too small to swap back to ZEC. Send it to a BNB Chain address instead.", 409);
    return bad(`Couldn't get a quote: ${m.slice(0, 200)}`, 502);
  }
}
