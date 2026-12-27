import { isAddress, type Address } from "viem";
import { zecToBscQuoteBody } from "@jaunt/sdk";
import { CHAINS, isDeployed } from "@/lib/chains";
import { isInvoiceRef, planInvoicePayment, readInvoice, vaultCodeHash } from "@/lib/invoice";
import { bad, clientKey, json, limited, NotConfidential, quoteSwap, ruleFrom } from "@/lib/server";

/**
 * Builds a real 1Click EXACT_OUTPUT quote that pays the payer's Jaunt vault on BNB Smart Chain.
 * The server recomputes the vault from the invoice and the payer's public key addresses,
 * so a tampered client can't point the swap anywhere else.
 */
export async function POST(req: Request) {
  if (limited(`quote:${clientKey(req)}`, 20, 60_000)) return bad("Too many quotes. Wait a minute.", 429);
  const b = (await req.json().catch(() => null)) as Record<string, string> | null;
  if (!b) return bad("Send JSON.");
  const c = CHAINS[56];
  if (!isDeployed(c)) return bad("Jaunt isn't deployed on BNB Smart Chain yet.", 503);
  if (!isInvoiceRef(b.invoiceId)) return bad("invoiceId must be an invoice number or a link's code.");
  if (!isAddress(b.reclaimKey ?? "") || !isAddress(b.receiptKey ?? "")) return bad("reclaimKey and receiptKey must be addresses.");
  const rule = ruleFrom(b.rule, c.id);
  if (!rule) return bad("This pay code can't be used on this network.");
  const refundTo = String(b.refundTo ?? "").trim();
  if (!/^(u1|t1|t3)[0-9a-zA-Z]{20,}$/.test(refundTo)) return bad("refundTo must be a Zcash address (u1… or t1…).");

  const invoice = await readInvoice(c, b.invoiceId).catch(() => null);
  if (!invoice) return bad("No such invoice.", 404);
  if (invoice.paid) return bad("This invoice is already paid.", 409);
  const now = BigInt(Math.floor(Date.now() / 1000));
  // A swap takes about 8 minutes and can run late; leave room so the money never lands after the due time.
  if (invoice.expiry <= now + 3600n) return bad("This invoice is due in under an hour, too soon to pay safely. Ask the merchant for a new one.", 409);
  if (invoice.token.toLowerCase() !== c.token.toLowerCase()) return bad("This invoice isn't priced in BSC-USD.", 409);

  const plan = planInvoicePayment({
    factory: c.factory,
    codeHash: await vaultCodeHash(c, c.factory),
    invoice,
    keys: { reclaimKey: b.reclaimKey as Address, receiptKey: b.receiptKey as Address, rule },
  });
  // 1Click refunds on Zcash if the swap can't complete before this time.
  const deadline = new Date(Math.min(Date.now() + 2 * 3600_000, Number(invoice.expiry) * 1000 - 45 * 60_000));
  try {
    const q = await quoteSwap(zecToBscQuoteBody({ vault: plan.vault, amountOut: plan.fundAmount, refundTo, deadline, dry: b.dry === "true" }), b.confidential === "true");
    if (q.quote.amountOut !== plan.fundAmount.toString()) return bad("1Click returned a different amount. Try again.", 502);
    // If a withdrawal fee were taken from the delivery and exceeded the tip margin, the vault would land
    // short of the invoice and never run. Refuse such a quote rather than risk it.
    const withdrawFee = BigInt((q.quote as { withdrawFee?: string }).withdrawFee ?? "0");
    if (withdrawFee > plan.fundAmount - invoice.amount) return bad("Network fees are unusually high right now. Try again in a few minutes.", 503);
    return json({ vault: plan.vault, action: plan.action, fundAmount: plan.fundAmount, signed: q, quote: q.quote, deadline: deadline.toISOString() });
  } catch (e) {
    if (e instanceof NotConfidential) {
      console.error(`no confidential quote: ${e.message.slice(0, 200)}`);
      return json({ error: "NEAR Intents didn't give a confidential quote.", code: "not-confidential" }, { status: 503 });
    }
    return bad(`Couldn't get a quote: ${(e as Error).message.slice(0, 200)}`, 502);
  }
}
