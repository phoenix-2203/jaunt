import { isAddress, type Address } from "viem";
import { CHAINS, isDeployed } from "@/lib/chains";
import { isInvoiceRef, erc20Abi, planInvoicePayment, publicClient, readInvoice, vaultCodeHash } from "@/lib/invoice";
import { simulatorWallet } from "@/lib/simulator";
import { bad, clientKey, json, limited, ruleFrom } from "@/lib/server";

/** Testnet only, whatever the request says: stands in for the swap landing by minting exactly the vault's funding amount in TestUSD. */
export async function POST(req: Request) {
  if (limited(`sim:${clientKey(req)}`, 6, 600_000)) return bad("Simulator limit reached. Try again in 10 minutes.", 429);
  const c = CHAINS[97];
  const w = simulatorWallet();
  if (!isDeployed(c) || !w) return bad("The testnet simulator isn't configured.", 503);
  const b = (await req.json().catch(() => null)) as Record<string, string> | null;
  if (!b || !isInvoiceRef(b.invoiceId)) return bad("invoiceId must be an invoice number or a link's code.");
  if (!isAddress(b.reclaimKey ?? "") || !isAddress(b.receiptKey ?? "")) return bad("reclaimKey and receiptKey must be addresses.");
  const rule = ruleFrom(b.rule, c.id);
  if (!rule) return bad("This pay code can't be used on this network.");
  const invoice = await readInvoice(c, b.invoiceId).catch(() => null);
  if (!invoice) return bad("No such invoice.", 404);
  // A paid invoice can be paid again here, to show what happens to the second payment: it lands at the second
  // payer's own address and can't reach the merchant. A tighter limit, per visitor and for everyone, since nothing settles it.
  if (invoice.paid && (limited(`again:${clientKey(req)}`, 5, 600_000) || limited("again:everyone", 120, 3_600_000)))
    return bad("The second-payment demo has been used a lot in the last few minutes. Try again in 10 minutes.", 429);
  const plan = planInvoicePayment({
    factory: c.factory,
    codeHash: await vaultCodeHash(c, c.factory),
    invoice,
    keys: { reclaimKey: b.reclaimKey as Address, receiptKey: b.receiptKey as Address, rule },
  });
  try {
    const pc = publicClient(c);
    const have = await pc.readContract({ address: c.token, abi: erc20Abi, functionName: "balanceOf", args: [plan.vault] });
    if (have >= plan.fundAmount) return json({ vault: plan.vault, hash: null, note: "Vault already funded." });
    const hash = await w.writeContract({ address: c.token, abi: erc20Abi, functionName: "mint", args: [plan.vault, plan.fundAmount - have] });
    return json({ vault: plan.vault, hash, amount: plan.fundAmount - have });
  } catch (e) {
    return bad(`Testnet transaction failed: ${(e as Error).message.split("\n")[0].slice(0, 160)}`, 502);
  }
}
