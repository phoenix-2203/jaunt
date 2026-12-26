// Checks every leg of Jaunt's real payments on BNB Chain mainnet. Read-only: no keys, no transactions.
//   npm run verify:mainnet
// Each payment in proof/mainnet.json is checked against public data:
//   1. Zcash: the payer's transaction sent ZEC to NEAR Intents' deposit address, with no transparent inputs
//      (read from a Zcash explorer).
//   2. NEAR Intents: the swap finished and delivered on BNB Chain in the listed transaction.
//   3. BNB Chain: that delivery put the USDT into the payment's one-time Jaunt address.
//   4. BNB Chain: one transaction (the executor's, or anyone's) deployed that address and paid the invoice from it.
//   5. BNB Chain: the invoice reads as paid, and its receipt commitment matches the Paid event.
// Env (optional): RPC_URL (default a public BSC node), EVIDENCE (default proof/mainnet.json),
// ONE_CLICK_URL, CHAIN_ID (56; a fork may use another RPC with the same id).
import { readFileSync } from "node:fs";
import { createPublicClient, decodeEventLog, formatUnits, getAddress, http, parseAbiItem, type Address, type Hex } from "viem";
import { bsc } from "viem/chains";
import { invoiceBookAbi, jauntFactoryViewAbi, OneClickClient, ONE_CLICK_URL } from "@jaunt/sdk";

type Payment = {
  label: string;
  invoiceId: number;
  /** NEAR Intents (1Click) deposit address on Zcash. Leave out for a fork run with no real swap. */
  depositAddress?: string;
  /** Zcash transaction that paid the deposit address. */
  zcashTx?: string;
  /** BNB Chain transaction that delivered USDT into the one-time Jaunt address. */
  deliveryTx: Hex;
  /** BNB Chain transaction in which the executor paid the invoice. */
  payTx: Hex;
};
type Evidence = { chainId: number; factory: Address; book: Address; token: Address; payments: Payment[] };

const evidencePath = process.env.EVIDENCE ?? new URL("../proof/mainnet.json", import.meta.url).pathname;
const ev = JSON.parse(readFileSync(evidencePath, "utf8")) as Evidence;
const pc = createPublicClient({ chain: bsc, transport: http(process.env.RPC_URL ?? "https://bsc-rpc.publicnode.com") });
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

console.log(`Jaunt mainnet evidence: ${ev.payments.length} payment(s) from ${evidencePath}`);
check((await pc.getChainId()) === ev.chainId, "RPC is on the evidence's chain", String(ev.chainId));

for (const p of ev.payments) {
  console.log(`\n${p.label} (invoice #${p.invoiceId})`);
  const inv = (await pc.readContract({ address: ev.book, abi: invoiceBookAbi, functionName: "invoice", args: [BigInt(p.invoiceId)] })) as {
    token: Address; payee: Address; amount: bigint; paid: boolean; receipt: Hex;
  };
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
        if (d.eventName === "Executed" && same((d.args as { target: Address }).target, ev.book)) vault = getAddress((d.args as { vault: Address }).vault);
      } catch {}
    }
    if (same(log.address, ev.book)) {
      try {
        const d = decodeEventLog({ abi: invoiceBookAbi, ...log });
        const a = d.args as { id: bigint; receipt: Hex };
        if (d.eventName === "InvoicePaid" && a.id === BigInt(p.invoiceId)) paidReceipt = a.receipt;
      } catch {}
    }
  }
  check(Boolean(vault), "the factory executed a one-time Jaunt address against the invoice book", vault ?? "no Executed event");
  check(Boolean(paidReceipt), `the invoice book emitted Paid for #${p.invoiceId}`);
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
  const st = await oneClick.status(p.depositAddress);
  check(st.status === "SUCCESS", "NEAR Intents reports the swap finished", `${st.status} for ${p.depositAddress}`);
  const dest = (st.swapDetails.destinationChainTxHashes ?? []).map((h) => h.hash);
  check(dest.some((h) => same(h, p.deliveryTx)), "NEAR Intents' delivery is the listed BNB Chain transaction", dest.join(", ") || "none");
  check(same(st.quoteResponse.quoteRequest.recipient as string, vault), "the swap's recipient was the one-time Jaunt address", String(st.quoteResponse.quoteRequest.recipient));
  // 1Click may leave the Zcash transaction out of its status, so the link is checked on a Zcash explorer:
  // the listed transaction must pay this deposit address the amount 1Click says it received.
  const details = st.swapDetails as typeof st.swapDetails & { depositedAmount?: string };
  const origin = (details.originChainTxHashes ?? []).map((h) => h.hash);
  if (origin.length) check(origin.some((h) => same(h, p.zcashTx)), "NEAR Intents lists the Zcash transaction as the deposit", origin.join(", "));
  try {
    const r = await fetch(`https://api.blockchair.com/zcash/dashboards/transaction/${p.zcashTx}`, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as { data?: Record<string, { transaction?: { input_count: number }; outputs?: { recipient: string; value: number }[] }> };
    const tx = j.data?.[p.zcashTx!];
    if (!tx?.transaction) throw new Error("the explorer doesn't have this transaction yet");
    const hit = (tx.outputs ?? []).find((o) => o.recipient === p.depositAddress);
    check(Boolean(hit) && String(hit!.value) === details.depositedAmount, "the Zcash transaction paid that deposit address exactly what NEAR Intents received", hit ? `${formatUnits(BigInt(hit.value), 8)} ZEC` : "no matching output");
    check(tx.transaction.input_count === 0, "the ZEC came from the shielded pool", `${tx.transaction.input_count} transparent inputs`);
  } catch (e) {
    line("WARN", "couldn't check the Zcash transaction on an explorer just now", (e as Error).message);
  }
  console.log(`       https://blockchair.com/zcash/transaction/${p.zcashTx}`);
}

if (ev.payments.length === 0 && failed === 0) {
  console.log("\nNothing to verify yet.");
  process.exit(0);
}
console.log(`\n${failed === 0 ? "All checks passed" : `${failed} check(s) failed`}${warned ? ` (${warned} warning(s))` : ""}.`);
process.exit(failed === 0 ? 0 : 1);
