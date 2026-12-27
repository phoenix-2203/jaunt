import { CHAINS } from "@/lib/chains";

const c = CHAINS[56];

/** The Build page's sample. It runs as it is, once payLink is a real link: scripts/run-sample.mts does that. */
export const SNIPPET = `import { createPublicClient, http } from "viem";
import { bsc } from "viem/chains";
import {
  BSC_USD, DEFAULT_MAX_TIP, OneClickClient, assertQuote, decodeLinkRef, invoicePayment, jauntFactoryViewAbi,
  linkBookAbi, linkInvoiceId, newPayKeys, predictVault, refundWalletFromCode, zecToBscQuoteBody, zip321Uri,
} from "@jaunt/sdk";

// BNB Smart Chain. This is real money.
const FACTORY = "${c.factory ?? "0x…"}";
const BOOK = "${c.linkBook ?? "0x…"}";
const EXECUTOR = "${c.executorUrl || "https://…"}";
const chain = createPublicClient({ chain: bsc, transport: http("https://bsc-rpc.publicnode.com") });

// 1. The invoice is the link. Its terms are inside, so there's nothing to look up.
const payLink = "https://jauntpay.vercel.app/pay/bsc/…"; // the link the merchant sent
const terms = decodeLinkRef(56n, BOOK, BSC_USD, new URL(payLink).pathname.split("/")[3]);
if (!terms) throw new Error("This link is incomplete or was changed.");
const invoice = { ...terms, id: linkInvoiceId(56n, BOOK, terms), link: true };
const receipt = await chain.readContract({ address: BOOK, abi: linkBookAbi, functionName: "receiptOf", args: [invoice.id] });
if (BigInt(receipt) !== 0n) throw new Error("This invoice is already paid.");

// 2. Keys for this payment, made in the payer's browser. Show keys.code once: it gets the money back.
const keys = newPayKeys();

// 3. The one-time Jaunt address for this exact invoice and payer.
const action = invoicePayment({ book: BOOK, invoice, receiptKey: keys.receiptKey, rule: keys.rule });
const codeHash = await chain.readContract({ address: FACTORY, abi: jauntFactoryViewAbi, functionName: "vaultCodeHash" });
const vault = predictVault(FACTORY, codeHash, action, keys.reclaimKey);

// 4. Ask Jaunt's executor to pay the invoice when the money lands. Don't go on unless it says yes.
const ok = await fetch(EXECUTOR + "/intents", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ action, reclaimKey: keys.reclaimKey, vault }, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
});
if (!ok.ok) throw new Error("Don't send any money: " + (await ok.json()).error);

// 5. An exact-output NEAR Intents quote that delivers to that address.
// This is normal mode: anyone with the deposit address can look up where it paid.
// Jaunt's own site uses confidential mode, which needs a partner key from NEAR Intents.
const refund = await refundWalletFromCode(keys.code); // a one-time shielded address
const signed = await new OneClickClient().quote(zecToBscQuoteBody({
  vault, amountOut: invoice.amount + DEFAULT_MAX_TIP,
  refundTo: refund.address,
  deadline: new Date(Date.now() + 30 * 60_000),
}));
assertQuote(signed, { recipient: vault, refundTo: refund.address }); // 1Click signed it

// 6. Pay it with Noir, or show this as a QR code.
const uri = zip321Uri(signed.quote.depositAddress, BigInt(signed.quote.amountIn), "Jaunt payment");`;
