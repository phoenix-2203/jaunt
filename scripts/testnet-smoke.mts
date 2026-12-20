// A real end-to-end run on BNB testnet with real transactions, printed as explorer links.
// The simulator key plays merchant and NEAR Intents (minting valueless TestUSD); the executor key executes.
// Usage (from app/): SIM_KEY=0x… EXEC_KEY=0x… FACTORY=… BOOK=… TOKEN=… node --experimental-strip-types ../scripts/testnet-smoke.mts
import { createPublicClient, createWalletClient, http, keccak256, parseEventLogs, parseUnits, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { DEFAULT_MAX_TIP, hashAction, invoiceAction, invoiceBookAbi, newPayKeys, receiptFor, receiptProofInnerHash, reclaimInnerHash, transferAction } from "@jaunt/sdk";
import { createExecutor, MemoryStore } from "@jaunt/executor";

const e = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`set ${k}`);
  return v;
};
const rpc = process.env.RPC_URL ?? "https://bsc-testnet-rpc.publicnode.com";
const [factory, book, token] = [e("FACTORY"), e("BOOK"), e("TOKEN")] as Address[];
const transport = http(rpc);
const pc = createPublicClient({ chain: bscTestnet, transport });
const sim = createWalletClient({ chain: bscTestnet, transport, account: privateKeyToAccount(e("SIM_KEY") as Hex) });
const exe = createWalletClient({ chain: bscTestnet, transport, account: privateKeyToAccount(e("EXEC_KEY") as Hex) });
const tx = (label: string, h: Hex) => console.log(`${label.padEnd(34)} https://testnet.bscscan.com/tx/${h}`);
const mintAbi = [{ type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [] }] as const;
const balAbi = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] }] as const;
const wait = (h: Hex) => pc.waitForTransactionReceipt({ hash: h, timeout: 120_000 });

const ex = createExecutor({ publicClient: pc as never, walletClient: exe, factory, store: new MemoryStore(), invoiceBook: book, retryMs: 0 });
const price = parseUnits("25", 18);

// 1. Merchant creates an invoice.
const now = (await pc.getBlock()).timestamp;
const expiry = now + 3n * 86_400n;
let h = await sim.writeContract({ address: book, abi: invoiceBookAbi, functionName: "create", args: [token, price, sim.account.address, expiry, keccak256(stringToHex("Jaunt testnet smoke run"))] });
const created = await wait(h);
const id = parseEventLogs({ abi: invoiceBookAbi, eventName: "InvoiceCreated", logs: created.logs })[0].args.id;
tx(`1. invoice #${id} created (25 tUSDT)`, h);

// 2. Payer makes a pay code; the Jaunt address is registered with the executor.
const payer = newPayKeys();
const a = invoiceAction({ book, invoiceId: id, token, amount: price, maxTip: DEFAULT_MAX_TIP, receiptKey: payer.receiptKey, fallbackTo: sim.account.address, expiry });
const intent = await ex.register(a, payer.reclaimKey);
console.log(`2. Jaunt address                     https://testnet.bscscan.com/address/${intent.vault}`);

// 3. Funding lands, as NEAR Intents would deliver it.
h = await sim.writeContract({ address: token, abi: mintAbi, functionName: "mint", args: [intent.vault, price + DEFAULT_MAX_TIP] });
await wait(h);
tx("3. 25.02 tUSDT delivered", h);

// 4. Executor pays the invoice.
const [done] = await ex.tick();
if (done.status !== "executed") throw new Error(`expected executed, got ${done.status}: ${done.lastError}`);
tx("4. executed: invoice paid", done.txHash!);
const inv = await pc.readContract({ address: book, abi: invoiceBookAbi, functionName: "invoice", args: [id] });
if (!inv.paid || inv.receipt !== receiptFor(id, payer.receiptKey)) throw new Error("invoice not paid with the payer's receipt");

// 5. Payer proves the receipt; a wrong key fails.
const challenge = keccak256(stringToHex("smoke check"));
const proof = await privateKeyToAccount(payer.receiptPrivateKey).signMessage({ message: { raw: receiptProofInnerHash(97n, book, id, challenge) } });
const valid = await pc.readContract({ address: book, abi: invoiceBookAbi, functionName: "verifyReceipt", args: [id, challenge, proof] });
const forged = await privateKeyToAccount(newPayKeys().receiptPrivateKey).signMessage({ message: { raw: receiptProofInnerHash(97n, book, id, challenge) } });
const forgedOk = await pc.readContract({ address: book, abi: invoiceBookAbi, functionName: "verifyReceipt", args: [id, challenge, forged] });
if (!valid || forgedOk) throw new Error("receipt proof check failed");
console.log("5. receipt proof valid on chain; a forged proof is rejected");

// 6. A second payer funds the same (now paid) invoice; the executor refuses, and the payer reclaims through the relay.
const p2 = newPayKeys();
const a2 = invoiceAction({ book, invoiceId: id, token, amount: price, maxTip: DEFAULT_MAX_TIP, receiptKey: p2.receiptKey, fallbackTo: sim.account.address, expiry });
const v2 = (await import("@jaunt/sdk")).predictVault(factory, await ex.vaultCodeHash(), a2, p2.reclaimKey);
h = await sim.writeContract({ address: token, abi: mintAbi, functionName: "mint", args: [v2, parseUnits("7", 18)] });
await wait(h);
tx("6. 7 tUSDT sent to a 2nd address", h);
const refundTo = privateKeyToAccount(newPayKeys().reclaimPrivateKey).address;
const tip = parseUnits("0.02", 18);
const next = transferAction({ token, to: refundTo, amount: parseUnits("7", 18) - tip, maxTip: tip, ref: keccak256(stringToHex("smoke reclaim")), expiry: now + 7200n });
const sig = await privateKeyToAccount(p2.reclaimPrivateKey).signMessage({ message: { raw: reclaimInnerHash(97n, factory, v2, 0n, hashAction(next)) } });
h = await ex.relayReclaim(a2, p2.reclaimKey, next, sig, parseUnits("0.01", 18));
tx("7. reclaimed via relay (no BNB)", h);
const got = await pc.readContract({ address: token, abi: balAbi, functionName: "balanceOf", args: [refundTo] });
if (got !== parseUnits("6.98", 18)) throw new Error(`refund got ${got}`);
console.log(`   payer's refund address received 6.98 tUSDT`);
console.log("\ntestnet smoke run passed");
