// Payments that go wrong, on BNB testnet, through the live executor and relay: too little, too much, too late.
// The simulator key plays merchant and NEAR Intents (valueless TestUSD). Each payer holds only a pay code, and no BNB.
// Usage: SIM_KEY=0x… APP_URL=https://jauntpay.vercel.app node --experimental-strip-types scripts/testnet-mistakes.mts
import { createPublicClient, createWalletClient, formatUnits, http, keccak256, parseEventLogs, parseUnits, stringToHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { DEFAULT_MAX_TIP, hashAction, invoiceBookAbi, invoicePayment, jauntFactoryViewAbi, newPayKeys, predictVault, reclaimInnerHash, transferAction, type Action, type PayKeys } from "../sdk/src/index.ts";

const APP = process.env.APP_URL ?? "https://jauntpay.vercel.app";
const factory: Address = "0x29Fb927cb37689d3A28765fD656F152c96a5AFa0";
const book: Address = "0x1983b2FC083B3991E6AdF269adbC8b3C7CEd5CBF";
const token: Address = "0x885bdD9950805CB24e858319c6adAC0b6d07cb9f";
const transport = http(process.env.RPC_URL ?? "https://bsc-testnet-rpc.publicnode.com");
const pc = createPublicClient({ chain: bscTestnet, transport });
const sim = createWalletClient({ chain: bscTestnet, transport, account: privateKeyToAccount(process.env.SIM_KEY as Hex) });
const erc20 = [
  { type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
] as const;
const usd = (s: string) => parseUnits(s, 18);
const show = (label: string, h: Hex) => console.log(`  ${label.padEnd(30)} https://testnet.bscscan.com/tx/${h}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const balance = (a: Address) => pc.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [a] });
const invoiceOf = (id: bigint) => pc.readContract({ address: book, abi: invoiceBookAbi, functionName: "invoice", args: [id] });
const codeHash = await pc.readContract({ address: factory, abi: jauntFactoryViewAbi, functionName: "vaultCodeHash" });
const same = (got: bigint, want: bigint, what: string) => {
  if (got !== want) throw new Error(`${what}: ${formatUnits(got, 18)}, expected ${formatUnits(want, 18)}`);
};
const post = async (path: string, body: unknown) => {
  const r = await fetch(APP + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)) });
  const b = (await r.json()) as { error?: string; hash?: Hex };
  if (!r.ok) throw new Error(`${path}: ${b.error}`);
  return b;
};

async function open(seconds: number): Promise<{ id: bigint; expiry: bigint; keys: PayKeys; action: Action; vault: Address }> {
  const expiry = (await pc.getBlock()).timestamp + BigInt(seconds);
  const hash = await sim.writeContract({ address: book, abi: invoiceBookAbi, functionName: "create", args: [token, usd("25"), sim.account.address, expiry, `0x${"00".repeat(32)}`] });
  const id = parseEventLogs({ abi: invoiceBookAbi, eventName: "InvoiceCreated", logs: (await pc.waitForTransactionReceipt({ hash })).logs })[0].args.id;
  const keys = newPayKeys();
  const action = invoicePayment({ book, invoice: { id, token, payee: sim.account.address, amount: usd("25"), expiry }, receiptKey: keys.receiptKey, rule: keys.rule });
  const vault = predictVault(factory, codeHash, action, keys.reclaimKey);
  await post("/api/register", { chainId: 97, action, reclaimKey: keys.reclaimKey, vault });
  return { id, expiry, keys, action, vault };
}
async function deliver(to: Address, amount: string) {
  const hash = await sim.writeContract({ address: token, abi: erc20, functionName: "mint", args: [to, usd(amount)] });
  await pc.waitForTransactionReceipt({ hash });
  show(`${amount} tUSDT arrives`, hash);
}
async function takeBack(p: { keys: PayKeys; action: Action; vault: Address }) {
  const amount = (await balance(p.vault)) - DEFAULT_MAX_TIP;
  const to = privateKeyToAccount(generatePrivateKey()).address;
  const nonce = await pc.readContract({ address: factory, abi: jauntFactoryViewAbi, functionName: "reclaimNonce", args: [p.vault] });
  const next = transferAction({ token, to, amount, maxTip: DEFAULT_MAX_TIP, ref: keccak256(stringToHex(`mistake ${p.vault}`)), expiry: BigInt(Math.floor(Date.now() / 1000) + 3600) });
  const sig = await privateKeyToAccount(p.keys.reclaimPrivateKey).signMessage({ message: { raw: reclaimInnerHash(97n, factory, p.vault, nonce, hashAction(next)) } });
  const { hash } = await post("/api/reclaim", { chainId: 97, action: p.action, reclaimKey: p.keys.reclaimKey, next, sig });
  await pc.waitForTransactionReceipt({ hash: hash! });
  same(await balance(to), amount, "taken back");
  same(await balance(p.vault), 0n, "left behind");
  show(`${formatUnits(amount, 18)} tUSDT taken back`, hash!);
}

const short = await open(3 * 86_400);
console.log(`Too little, invoice #${short.id}`);
await deliver(short.vault, "10");
await sleep(20_000);
if ((await invoiceOf(short.id)).paid) throw new Error("a short payment settled the invoice");
await takeBack(short);

const over = await open(3 * 86_400);
console.log(`Too much, invoice #${over.id}`);
const before = await balance(sim.account.address);
await deliver(over.vault, "30");
for (let i = 0; i < 60 && !(await invoiceOf(over.id)).paid; i++) await sleep(3000);
if (!(await invoiceOf(over.id)).paid) throw new Error("the executor didn't pay the invoice");
same((await balance(sim.account.address)) - before, usd("25"), "merchant");
console.log("  the merchant got exactly 25 tUSDT");
await takeBack(over);

const late = await open(45);
console.log(`Too late, invoice #${late.id}`);
while ((await pc.getBlock()).timestamp <= late.expiry) await sleep(3000);
await deliver(late.vault, "25.02");
await sleep(20_000);
if ((await invoiceOf(late.id)).paid) throw new Error("a late payment settled the invoice");
await takeBack(late);
console.log("\nall three came back with the pay code alone");
