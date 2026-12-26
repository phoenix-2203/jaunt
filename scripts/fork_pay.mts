// Pays one invoice on a local fork of BNB Chain mainnet, the way a real payment goes:
// invoice in real BSC-USD -> pay code -> executor registers the Jaunt address -> exactly
// invoice + tip of BSC-USD arrives (here from an impersonated holder, standing in for NEAR Intents)
// -> the executor pays the invoice. Prints gas and what each side ended with.
// Usage (from app/): RPC_URL=http://127.0.0.1:8547 FACTORY=… BOOK=… EXECUTOR_URL=… node --experimental-strip-types ../scripts/fork_pay.mts
import { writeFileSync } from "node:fs";
import { createPublicClient, createTestClient, createWalletClient, http, parseAbi, parseEther, formatEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { BSC_USD, DEFAULT_MAX_TIP, invoiceBookAbi, invoicePayment, jauntFactoryViewAbi, newPayKeys, predictVault } from "@jaunt/sdk";

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`set ${k}`);
  return v;
};
const transport = http(env("RPC_URL"));
const chain = { ...bsc, rpcUrls: { default: { http: [env("RPC_URL")] } } };
const pc = createPublicClient({ chain, transport });
const test = createTestClient({ chain, transport, mode: "hardhat" });
const factory = env("FACTORY") as Address;
const book = env("BOOK") as Address;
const executorUrl = env("EXECUTOR_URL");
// Hardhat's well-known account #2 (local fork only) creates the invoice as the merchant's tool would.
const creator = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
const wc = createWalletClient({ chain, transport, account: creator });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);

const amount = parseEther("25");
const merchant = `0x${"5e11e7".padEnd(40, "0")}` as Address;
const block = await pc.getBlock();
const expiry = block.timestamp + 3n * 86400n;
const createHash = await wc.writeContract({ address: book, abi: invoiceBookAbi, functionName: "create", args: [BSC_USD, amount, merchant, expiry, `0x${"00".repeat(32)}` as Hex] });
const createRcpt = await pc.waitForTransactionReceipt({ hash: createHash });
const count = (await pc.readContract({ address: book, abi: invoiceBookAbi, functionName: "count" })) as bigint;
const invoiceId = count - 1n;

const keys = newPayKeys();
const action = invoicePayment({ book, invoice: { id: invoiceId, token: BSC_USD, payee: merchant, amount, expiry }, receiptKey: keys.receiptKey, rule: keys.rule });
const codeHash = (await pc.readContract({ address: factory, abi: jauntFactoryViewAbi, functionName: "vaultCodeHash" })) as Hex;
const vault = predictVault(factory, codeHash, action, keys.reclaimKey);
const ser = (a: typeof action) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v]));
const reg = await fetch(`${executorUrl}/intents`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: ser(action), reclaimKey: keys.reclaimKey, vault }) });
if (!reg.ok) throw new Error(`executor refused the intent: ${await reg.text()}`);

// Stand-in for the NEAR Intents delivery: a large BSC-USD holder sends exactly invoice + tip.
const holders: Address[] = ["0xF977814e90dA44bFA03b6295A0616a897441aceC", "0x8894E0a0c962CB723c1976a4421c95949bE2D4E3", "0x4B16c5dE96EB2117bBE5fd171E4d203624B014aa"];
const need = amount + DEFAULT_MAX_TIP;
let holder: Address | undefined;
for (const h of holders) if (((await pc.readContract({ address: BSC_USD, abi: erc20, functionName: "balanceOf", args: [h] })) as bigint) >= need) { holder = h; break; }
if (!holder) throw new Error("no BSC-USD holder with enough balance on this fork");
await test.impersonateAccount({ address: holder });
await test.setBalance({ address: holder, value: parseEther("1") });
const hw = createWalletClient({ chain, transport, account: holder });
const deliveryTx = await hw.writeContract({ address: BSC_USD, abi: erc20, functionName: "transfer", args: [vault, need] });
await pc.waitForTransactionReceipt({ hash: deliveryTx });
await test.stopImpersonatingAccount({ address: holder });

const health = await (await fetch(`${executorUrl}/health`)).json();
const executorAddr = health.executor as Address;
const bnbBefore = await pc.getBalance({ address: executorAddr });
const started = Date.now();
let paid = false;
while (Date.now() - started < 120_000) {
  const inv = (await pc.readContract({ address: book, abi: invoiceBookAbi, functionName: "invoice", args: [invoiceId] })) as { paid: boolean };
  if (inv.paid) { paid = true; break; }
  await new Promise((r) => setTimeout(r, 1000));
}
if (!paid) throw new Error("the executor did not pay the invoice within 2 minutes");
const intent = await (await fetch(`${executorUrl}/intents/${vault}`)).json();
const execHash = (intent.txHash) as Hex | undefined;
const execGas = execHash ? (await pc.getTransactionReceipt({ hash: execHash })).gasUsed : undefined;
const bal = async (a: Address) => (await pc.readContract({ address: BSC_USD, abi: erc20, functionName: "balanceOf", args: [a] })) as bigint;
const out = {
  chainId: await pc.getChainId(),
  forkBlock: block.number.toString(),
  invoiceId: invoiceId.toString(),
  createInvoiceGas: createRcpt.gasUsed.toString(),
  executeGas: execGas?.toString() ?? "see executor log",
  vault,
  merchantReceived: formatEther(await bal(merchant)),
  executorTip: formatEther(await bal(executorAddr)),
  vaultLeft: formatEther(await bal(vault)),
  executorBnbSpent: formatEther(bnbBefore - (await pc.getBalance({ address: executorAddr }))),
  secondsToPaid: Math.round((Date.now() - started) / 1000),
};
console.log(JSON.stringify(out, null, 2));
// Evidence in the same shape as proof/mainnet.json, so verify-mainnet.mts can be rehearsed on the fork.
if (process.env.EVIDENCE_OUT && execHash) {
  const evidence = { chainId: out.chainId, factory, book, token: BSC_USD, payments: [{ label: "Fork rehearsal", invoiceId: Number(invoiceId), deliveryTx, payTx: execHash }] };
  writeFileSync(process.env.EVIDENCE_OUT, JSON.stringify(evidence, null, 2));
}
if (out.merchantReceived !== "25" || out.vaultLeft !== "0") throw new Error("wrong amounts");
