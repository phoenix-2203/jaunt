// Checks every leg of Jaunt's real payments on BNB Chain mainnet. Read-only: no keys, no transactions.
//   npm run verify:mainnet
// Each payment in proof/mainnet.json is checked against public data:
//   1. Zcash: the payer's transaction sent ZEC to NEAR Intents' deposit address, with no transparent inputs
//      (read from a Zcash explorer).
//   2. NEAR Intents: the swap finished and delivered on BNB Chain in the listed transaction.
//   3. BNB Chain: that delivery put the USDT into the payment's one-time Jaunt address.
//   4. BNB Chain: one transaction (the executor's, or anyone's) deployed that address and paid the invoice from it.
//   5. BNB Chain: the invoice reads as paid, and its receipt commitment matches the Paid event.
// Each rescue is a duplicate payment taken back: it landed after the invoice was settled, the payer's signed
// reclaim sent it to NEAR Intents, and it came back as shielded ZEC.
// Env (optional): RPC_URL (default public BSC nodes that keep old receipts), EVIDENCE (default proof/mainnet.json),
// ONE_CLICK_URL, CHAIN_ID (56; a fork may use another RPC with the same id).
import { readFileSync } from "node:fs";
import { createPublicClient, decodeEventLog, fallback, formatUnits, getAddress, http, parseAbiItem, type Address, type Hex } from "viem";
import { bsc } from "viem/chains";
import { decodeLinkRef, invoiceBookAbi, jauntFactoryViewAbi, linkBookAbi, linkInvoiceId, linkName, OneClickClient, ONE_CLICK_ASSETS, ONE_CLICK_URL, type OneClickStatusResponse } from "@jaunt/sdk";

type Payment = {
  label: string;
  /** A number for an invoice stored in InvoiceBook, or the terms from the link for one settled by LinkBook. */
  invoiceId: number | string;
  /** NEAR Intents (1Click) deposit address on Zcash. Leave out for a fork run with no real swap. */
  depositAddress?: string;
  /** Zcash transaction that paid the deposit address. */
  zcashTx?: string;
  /** BNB Chain transaction that delivered USDT into the one-time Jaunt address. */
  deliveryTx: Hex;
  /** BNB Chain transaction in which the executor paid the invoice. */
  payTx: Hex;
  /** Settled as a confidential swap: NEAR Intents tells nobody else about it. */
  confidential?: boolean;
};
/** A second payment for an invoice somebody else had already settled, taken back as ZEC. */
type Rescue = {
  label: string;
  invoiceId: number | string;
  depositAddress: string;
  zcashTx: string;
  deliveryTx: Hex;
  /** BNB Chain transaction that ran the payer's signed reclaim. */
  reclaimTx: Hex;
  /** NEAR Intents (1Click) deposit address on BNB Chain that the reclaim paid. */
  returnDepositAddress: Address;
  /** Zcash transaction that delivered the ZEC back. */
  returnZcashTx: string;
  /** Both swaps were confidential. */
  confidential?: boolean;
};
type Evidence = { chainId: number; factory: Address; book: Address; linkBook?: Address; token: Address; payments: Payment[]; rescues?: Rescue[] };

const evidencePath = process.env.EVIDENCE ?? new URL("../proof/mainnet.json", import.meta.url).pathname;
const ev = JSON.parse(readFileSync(evidencePath, "utf8")) as Evidence;
// Some public nodes drop receipts after a few hours, so the defaults are ones that keep them, tried in order.
const rpcs = process.env.RPC_URL
  ? [process.env.RPC_URL]
  : ["https://bsc-dataseed.bnbchain.org", "https://bsc-dataseed1.defibit.io", "https://1rpc.io/bnb"];
const pc = createPublicClient({ chain: bsc, transport: fallback(rpcs.map((u) => http(u))) });
const oneClick = new OneClickClient({ baseUrl: process.env.ONE_CLICK_URL ?? ONE_CLICK_URL });
const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");

let failed = 0;
let warned = 0;
const line = (tag: "PASS" | "FAIL" | "WARN" | "SKIP", what: string, detail = "") => {
  console.log(`  ${tag} ${what}${detail ? `: ${detail}` : ""}`);
  if (tag === "FAIL") failed++;
  if (tag === "WARN") warned++;
};
const check = (good: boolean, what: string, detail = "") => line(good ? "PASS" : "FAIL", what, detail);
const same = (a?: string, b?: string) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

/**
 * 1Click may leave the Zcash transaction out of its status, so the link is checked on a Zcash explorer: the
 * listed transaction must pay this deposit address the amount 1Click says it received, from the shielded pool.
 */
async function checkZcashDeposit(st: OneClickStatusResponse, depositAddress: string, zcashTx: string) {
  const details = st.swapDetails as typeof st.swapDetails & { depositedAmount?: string };
  const origin = (details.originChainTxHashes ?? []).map((h) => h.hash);
  if (origin.length) check(origin.some((h) => same(h, zcashTx)), "NEAR Intents lists the Zcash transaction as the deposit", origin.join(", "));
  const tx = await zcashTransaction(zcashTx);
  if (!tx) return;
  const hit = tx.outputs.find((o) => o.recipient === depositAddress);
  check(Boolean(hit) && String(hit!.value) === details.depositedAmount, "the Zcash transaction paid that deposit address exactly what NEAR Intents received", hit ? `${formatUnits(BigInt(hit.value), 8)} ZEC` : "no matching output");
  check(tx.transparentInputs === 0, "the ZEC came from the shielded pool", `${tx.transparentInputs} transparent inputs`);
}

const nameOf = (id: number | string) => `#${typeof id === "string" ? linkName(id) : id}`;

/** An invoice from either book. A link carries its own terms, and its id is recomputed from them here. */
async function readInvoice(ref: number | string) {
  if (typeof ref === "number") {
    const inv = (await pc.readContract({ address: ev.book, abi: invoiceBookAbi, functionName: "invoice", args: [BigInt(ref)] })) as {
      token: Address; payee: Address; amount: bigint; paid: boolean; receipt: Hex;
    };
    return { ...inv, id: BigInt(ref), book: ev.book };
  }
  const terms = decodeLinkRef(BigInt(ev.chainId), ev.linkBook!, ev.token, ref);
  if (!terms) throw new Error(`the link of ${nameOf(ref)} doesn't decode`);
  const id = linkInvoiceId(BigInt(ev.chainId), ev.linkBook!, terms);
  const receipt = await pc.readContract({ address: ev.linkBook!, abi: linkBookAbi, functionName: "receiptOf", args: [id] });
  return { ...terms, id, receipt, paid: BigInt(receipt) !== 0n, book: ev.linkBook! };
}

/** Nobody without the partner key should be able to look a confidential swap up. */
async function checkConfidential(depositAddress: string) {
  const answer = await oneClick.status(depositAddress).then((s) => `it answered: ${s.status}`, (e: Error) => e.message);
  check(/^1Click 404/.test(answer), "a stranger who looks up this deposit address at NEAR Intents finds nothing", answer.slice(0, 80));
}

/** Reads a transaction from a public Zcash explorer. Warns, rather than fails, when it can't be reached. */
async function zcashTransaction(hash: string) {
  try {
    const r = await fetch(`https://api.blockchair.com/zcash/dashboards/transaction/${hash}`, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as { data?: Record<string, { transaction?: { input_count: number; shielded_value_delta: number }; outputs?: { recipient: string; value: number }[] }> };
    const tx = j.data?.[hash];
    if (!tx?.transaction) throw new Error("the explorer doesn't have this transaction yet");
    return { transparentInputs: tx.transaction.input_count, intoShielded: tx.transaction.shielded_value_delta, outputs: tx.outputs ?? [] };
  } catch (e) {
    line("WARN", "couldn't check the Zcash transaction on an explorer just now", (e as Error).message);
    return undefined;
  }
}

console.log(`Jaunt mainnet evidence: ${ev.payments.length} payment(s) and ${ev.rescues?.length ?? 0} rescue(s) from ${evidencePath}`);
check((await pc.getChainId()) === ev.chainId, "RPC is on the evidence's chain", String(ev.chainId));

for (const p of ev.payments) {
  console.log(`\n${p.label} (invoice ${nameOf(p.invoiceId)})`);
  const inv = await readInvoice(p.invoiceId);
  const usd = `${formatUnits(inv.amount, 18)} BSC-USD to ${inv.payee}`;

  // Legs 4 and 5: the pay transaction.
  const payRcpt = await pc.getTransactionReceipt({ hash: p.payTx });
  check(payRcpt.status === "success", "the transaction that paid the invoice succeeded", p.payTx);
  let vault: Address | undefined;
  let paidReceipt: Hex | undefined;
  for (const log of payRcpt.logs) {
    if (same(log.address, ev.factory)) {
      try {
        const d = decodeEventLog({ abi: jauntFactoryViewAbi, ...log });
        if (d.eventName === "Executed" && same((d.args as { target: Address }).target, inv.book)) vault = getAddress((d.args as { vault: Address }).vault);
      } catch {}
    }
    if (same(log.address, inv.book)) {
      try {
        const d = decodeEventLog({ abi: typeof p.invoiceId === "string" ? linkBookAbi : invoiceBookAbi, ...log });
        const a = d.args as { id: bigint; receipt: Hex };
        if (d.eventName === "InvoicePaid" && a.id === inv.id) paidReceipt = a.receipt;
      } catch {}
    }
  }
  check(Boolean(vault), "the factory executed a one-time Jaunt address against the invoice book", vault ?? "no Executed event");
  check(Boolean(paidReceipt), `the invoice book emitted Paid for ${nameOf(p.invoiceId)}`);
  check(inv.paid, "the invoice reads as paid on chain", usd);
  check(same(inv.receipt, paidReceipt), "the stored receipt commitment matches the Paid event", inv.receipt);
  check(same(inv.token, ev.token), "the invoice is in BSC-USD", inv.token);

  // Leg 3: the delivery put the USDT into that same address.
  const delRcpt = await pc.getTransactionReceipt({ hash: p.deliveryTx });
  let delivered = 0n;
  for (const log of delRcpt.logs) {
    if (!same(log.address, ev.token)) continue;
    try {
      const d = decodeEventLog({ abi: [transfer], ...log });
      if (vault && same(d.args.to, vault)) delivered += d.args.value;
    } catch {}
  }
  check(delivered >= inv.amount, "the delivery put at least the invoice amount into that address", `${formatUnits(delivered, 18)} BSC-USD in ${p.deliveryTx}`);
  check(delRcpt.blockNumber <= payRcpt.blockNumber, "the delivery came before the payment", `blocks ${delRcpt.blockNumber} then ${payRcpt.blockNumber}`);

  // Legs 1 and 2: NEAR Intents and Zcash.
  if (!p.depositAddress) {
    line("SKIP", "NEAR Intents and Zcash legs", "no deposit address recorded (fork run)");
    continue;
  }
  if (p.confidential) {
    await checkConfidential(p.depositAddress);
    const tx = await zcashTransaction(p.zcashTx!);
    if (tx) {
      check(tx.outputs.some((o) => o.recipient === p.depositAddress), "the Zcash transaction paid the listed deposit address", p.zcashTx!);
      check(tx.transparentInputs === 0, "the ZEC came from the shielded pool", `${tx.transparentInputs} transparent inputs`);
    }
    line("SKIP", "that this deposit led to this delivery", "a confidential swap can't be checked from outside, which is the point; the link is the builder's word");
    continue;
  }
  const st = await oneClick.status(p.depositAddress);
  check(st.status === "SUCCESS", "NEAR Intents reports the swap finished", `${st.status} for ${p.depositAddress}`);
  const dest = (st.swapDetails.destinationChainTxHashes ?? []).map((h) => h.hash);
  check(dest.some((h) => same(h, p.deliveryTx)), "NEAR Intents' delivery is the listed BNB Chain transaction", dest.join(", ") || "none");
  check(same(st.quoteResponse.quoteRequest.recipient as string, vault), "the swap's recipient was the one-time Jaunt address", String(st.quoteResponse.quoteRequest.recipient));
  await checkZcashDeposit(st, p.depositAddress, p.zcashTx!);
  console.log(`       https://blockchair.com/zcash/transaction/${p.zcashTx}`);
}

for (const r of ev.rescues ?? []) {
  console.log(`\n${r.label} (invoice ${nameOf(r.invoiceId)})`);
  const inv = await readInvoice(r.invoiceId);
  const [reclaim, reclaimTx, delivery] = await Promise.all([pc.getTransactionReceipt({ hash: r.reclaimTx }), pc.getTransaction({ hash: r.reclaimTx }), pc.getTransactionReceipt({ hash: r.deliveryTx })]);
  let vault: Address | undefined;
  for (const log of reclaim.logs) {
    if (!same(log.address, ev.factory)) continue;
    try {
      const d = decodeEventLog({ abi: jauntFactoryViewAbi, ...log });
      if (d.eventName === "Reclaimed") vault = getAddress((d.args as { vault: Address }).vault);
    } catch {}
  }
  const moved = (logs: typeof reclaim.logs, from: string | undefined, to: string | undefined) => {
    let sum = 0n;
    for (const log of logs) {
      if (!same(log.address, ev.token)) continue;
      try {
        const d = decodeEventLog({ abi: [transfer], ...log });
        if ((!from || same(d.args.from, from)) && same(d.args.to, to)) sum += d.args.value;
      } catch {}
    }
    return sum;
  };
  const settled = ev.payments.find((p) => p.invoiceId === r.invoiceId);
  check(inv.paid && Boolean(settled) && delivery.blockNumber > (await pc.getTransactionReceipt({ hash: settled!.payTx })).blockNumber, "the invoice was already paid by another payment when this money landed");
  check(Boolean(vault), "the factory ran a signed reclaim for this payment's own address", vault ?? "no Reclaimed event");
  const landed = moved(delivery.logs, undefined, vault);
  check(landed >= inv.amount, "the duplicate had landed at that address", `${formatUnits(landed, 18)} BSC-USD`);
  const back = moved(reclaim.logs, vault, r.returnDepositAddress);
  const tip = landed - back;
  check(back > 0n && tip <= 20_000_000_000_000_000n, "all of it but the 0.02 relay fee went to the return swap", `${formatUnits(back, 18)} BSC-USD, fee ${formatUnits(tip, 18)}`);
  check(!same(reclaimTx.from, vault), "somebody else sent the transaction, so the payer needed no BNB", reclaimTx.from);
  if (r.confidential) {
    await checkConfidential(r.depositAddress);
    await checkConfidential(r.returnDepositAddress);
    const [paid, ret] = [await zcashTransaction(r.zcashTx), await zcashTransaction(r.returnZcashTx)];
    if (paid) check(paid.outputs.some((o) => o.recipient === r.depositAddress) && paid.transparentInputs === 0, "the duplicate's ZEC came from the shielded pool and paid the listed deposit address", r.zcashTx);
    if (ret) check(ret.intoShielded > 0, "the listed return transaction put ZEC into the shielded pool", `${formatUnits(BigInt(ret.intoShielded), 8)} ZEC in ${r.returnZcashTx}`);
    line("SKIP", "that these deposits led to these payouts", "confidential swaps can't be checked from outside, which is the point; the link is the builder's word");
    console.log(`       https://bscscan.com/tx/${r.reclaimTx}`);
    continue;
  }
  const inSt = await oneClick.status(r.depositAddress);
  check(inSt.status === "SUCCESS" && same(inSt.quoteResponse.quoteRequest.recipient as string, vault), "NEAR Intents delivered the duplicate to that address", inSt.status);
  await checkZcashDeposit(inSt, r.depositAddress, r.zcashTx);
  const outSt = await oneClick.status(r.returnDepositAddress);
  const q = outSt.quoteResponse.quoteRequest;
  check(outSt.status === "SUCCESS" && q.destinationAsset === ONE_CLICK_ASSETS.ZEC, "NEAR Intents swapped it back to ZEC", `${outSt.swapDetails.amountOut ? formatUnits(BigInt(outSt.swapDetails.amountOut), 8) : "?"} ZEC`);
  check(String(q.recipient).startsWith("u1") && (outSt.swapDetails.destinationChainTxHashes ?? []).some((h) => same(h.hash, r.returnZcashTx)), "the listed Zcash transaction sent it to a shielded address", String(q.recipient).slice(0, 16) + "…");
  const ret = await zcashTransaction(r.returnZcashTx);
  if (ret) check(ret.intoShielded >= Number(outSt.swapDetails.amountOut), "at least that much ZEC entered the shielded pool in it (the amount is public, the receiver isn't shown on Zcash)", `${formatUnits(BigInt(ret.intoShielded), 8)} ZEC`);
  console.log(`       https://bscscan.com/tx/${r.reclaimTx}\n       https://blockchair.com/zcash/transaction/${r.returnZcashTx}`);
}

if (ev.payments.length === 0 && failed === 0) {
  console.log("\nNothing to verify yet.");
  process.exit(0);
}
console.log(`\n${failed === 0 ? "All checks passed" : `${failed} check(s) failed`}${warned ? ` (${warned} warning(s))` : ""}.`);
process.exit(failed === 0 ? 0 : 1);
