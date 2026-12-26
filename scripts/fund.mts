// Funds Jaunt's mainnet tests from one address. You run it on your own computer, and it asks before it sends.
//   npm run fund new           makes a wallet on this computer and prints the one address to fund
//   npm run fund check         shows what has arrived
//   npm run fund go u1…        sends 0.002 BNB to Jaunt's executor and swaps the USDT to ZEC, delivered to u1…
//   npm run fund back 0x…      sends whatever is left to your own address
// The key stays in .secrets/funding-wallet.json on this computer (gitignored). Never share that file.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { createPublicClient, createWalletClient, erc20Abi, formatEther, http, isAddress, parseEther, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { assertQuote, bscToZecQuoteBody, BSC_USD, ONE_CLICK_ASSETS, OneClickClient } from "@jaunt/sdk";

const EXECUTOR: Address = "0xb77E6195F7B300E2983E85C741e08C421b07A14C";
const FOR_EXECUTOR = parseEther("0.002");
const GAS_RESERVE = parseEther("0.0003");
const MIN_USDT = parseEther("2");

const dir = fileURLToPath(new URL("../.secrets/", import.meta.url));
const file = `${dir}funding-wallet.json`;
type State = { address: Address; key: Hex; deposit?: string };
const save = (s: State) => {
  writeFileSync(file, JSON.stringify(s, null, 2), { mode: 0o600 });
  chmodSync(file, 0o600);
};

const transport = http(process.env.RPC_URL ?? "https://bsc-rpc.publicnode.com");
const pc = createPublicClient({ chain: bsc, transport });
const oneClick = new OneClickClient();
const usdtOf = (a: Address) => pc.readContract({ address: BSC_USD, abi: erc20Abi, functionName: "balanceOf", args: [a] });
const stop = (m: string): never => {
  console.error(`\n${m}`);
  process.exit(1);
};
async function confirm(question: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = (await rl.question(`\n${question} Type yes to continue: `)).trim().toLowerCase();
  rl.close();
  if (a !== "yes") stop("Stopped. Nothing more was sent.");
}
async function done(hash: Hex, what: string) {
  const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") stop(`${what} failed: https://bscscan.com/tx/${hash}`);
  console.log(`${what}: https://bscscan.com/tx/${hash}`);
}

// One readable line instead of a stack trace.
const readable = (e: unknown) => stop(`Something went wrong: ${((e as { shortMessage?: string })?.shortMessage ?? (e as Error)?.message ?? String(e)).split("\n")[0]}\nRun "npm run fund check" to see what this wallet holds before trying again.`);
process.on("uncaughtException", readable);
process.on("unhandledRejection", readable);

const [cmd, arg] = process.argv.slice(2);
if (!["new", "check", "go", "back"].includes(cmd ?? "")) stop("Use one of: new, check, go <your u1 address>, back <your 0x address>");
if ((await pc.getChainId()) !== 56) stop("The RPC isn't BNB Smart Chain.");

if (cmd === "new" && !existsSync(file)) {
  mkdirSync(dir, { recursive: true });
  const key = generatePrivateKey();
  save({ address: privateKeyToAccount(key).address, key });
}
if (!existsSync(file)) stop("Run this first: npm run fund new");
const state = JSON.parse(readFileSync(file, "utf8")) as State;
const account = privateKeyToAccount(state.key);
const wc = createWalletClient({ account, chain: bsc, transport });
const [bnb, usdt] = await Promise.all([pc.getBalance({ address: account.address }), usdtOf(account.address)]);

async function follow(deposit: string) {
  console.log("\nWaiting for the ZEC. This usually takes a few minutes. You can close this and run the same command again later.");
  let last = "";
  for (let i = 0; i < 180; i++) {
    const s = await oneClick.status(deposit).catch(() => undefined);
    if (s && s.status !== last) console.log(`  ${(last = s.status)}`);
    if (s?.status === "SUCCESS") {
      const z = s.swapDetails.destinationChainTxHashes?.[0]?.hash;
      console.log(`\nDone. The ZEC was sent to your address.${z ? ` https://mainnet.zcashexplorer.app/transactions/${z}` : ""}`);
      return;
    }
    if (s?.status === "REFUNDED") return console.log("\nThe swap didn't go through and the USDT came back to this wallet. Run the same command to try again.");
    await new Promise((r) => setTimeout(r, 10_000));
  }
  console.log("\nStill going. Run the same command again to keep watching.");
}

if (cmd === "new") {
  console.log(`\nSend about 11 USDT and 0.003 BNB to this address, both on BNB Smart Chain (BEP-20):\n\n  ${account.address}\n\nThen run: npm run fund check`);
} else if (cmd === "check") {
  console.log(`\n${account.address}\n  USDT ${formatEther(usdt)}\n  BNB  ${formatEther(bnb)}`);
  if (state.deposit) console.log(`  Last swap: ${(await oneClick.status(state.deposit).catch(() => undefined))?.status ?? "unknown"}`);
  else console.log(usdt >= MIN_USDT && bnb >= FOR_EXECUTOR + GAS_RESERVE ? "\nReady. Next: npm run fund go <your u1 address from Noir>" : "\nWaiting for about 11 USDT and 0.003 BNB.");
} else if (cmd === "go") {
  const zcash = (arg ?? "").trim();
  if (!/^u1[02-9ac-hj-np-z]{40,400}$/.test(zcash)) stop("Give your shielded Zcash address, copied from Noir. It starts with u1.");
  // Running this again only does what's still missing.
  const sendBnb = (await pc.getBalance({ address: EXECUTOR })) < parseEther("0.0015");
  if (bnb < (sendBnb ? FOR_EXECUTOR : 0n) + GAS_RESERVE && (sendBnb || usdt >= MIN_USDT)) stop(`Not enough BNB: this wallet has ${formatEther(bnb)}. Send it 0.003 BNB.`);
  if (sendBnb) {
    await confirm(`Send 0.002 BNB to Jaunt's executor, ${EXECUTOR}?`);
    await done(await wc.sendTransaction({ to: EXECUTOR, value: FOR_EXECUTOR }), "Sent 0.002 BNB");
  } else console.log("\nThe executor already has its BNB.");

  if (usdt < MIN_USDT) {
    if (!state.deposit) stop("There's no USDT in this wallet yet.");
    await follow(state.deposit!);
  } else {
    const signed = await oneClick.quote(bscToZecQuoteBody({ amountIn: usdt, zcashAddress: zcash, refundTo: account.address, deadline: new Date(Date.now() + 60 * 60_000) }));
    // Only a deposit address that 1Click signed for exactly this swap.
    assertQuote(signed, {
      swapType: "EXACT_INPUT", originAsset: ONE_CLICK_ASSETS.BSC_USDT, destinationAsset: ONE_CLICK_ASSETS.ZEC, amount: usdt.toString(),
      recipient: zcash, recipientType: "DESTINATION_CHAIN", refundTo: account.address, refundType: "ORIGIN_CHAIN", slippageTolerance: 100,
    });
    const q = signed.quote;
    if (!isAddress(q.depositAddress)) stop("The quote has no BNB Chain deposit address.");
    const [usdIn, usdOut] = [Number(q.amountInUsd), Number(q.amountOutUsd)];
    if (!(usdOut > usdIn * 0.85)) stop(`This rate is poor: $${usdIn.toFixed(2)} in, $${usdOut.toFixed(2)} out. Try again later.`);
    console.log(`\nSwap  ${formatEther(usdt)} USDT\nFor   about ${q.amountOutFormatted} ZEC ($${usdOut.toFixed(2)}; cost about $${(usdIn - usdOut).toFixed(2)})\nTo    ${zcash}\nIf it fails, the USDT comes back to ${account.address}`);
    await confirm("Check that the Zcash address is yours. Swap now?");
    if (Date.now() > new Date(signed.quoteRequest.deadline as string).getTime() - 20 * 60_000) stop("The rate is too old. Run the command again.");
    const hash = await wc.writeContract({ address: BSC_USD, abi: erc20Abi, functionName: "transfer", args: [q.depositAddress as Address, usdt] });
    save({ ...state, deposit: q.depositAddress });
    await done(hash, "Sent the USDT to NEAR Intents");
    await oneClick.submitDeposit(q.depositAddress, hash).catch(() => undefined);
    await follow(q.depositAddress);
  }
} else {
  if (!isAddress(arg ?? "")) stop("Give your own BNB Chain address. It starts with 0x.");
  const to = arg as Address;
  const gasPrice = await pc.getGasPrice();
  await confirm(`Send everything left (${formatEther(usdt)} USDT and about ${formatEther(bnb)} BNB) to ${to}?`);
  if (usdt > 0n) await done(await wc.writeContract({ address: BSC_USD, abi: erc20Abi, functionName: "transfer", args: [to, usdt] }), "Sent the USDT");
  const fee = 21_000n * gasPrice * 2n;
  const left = await pc.getBalance({ address: account.address });
  if (left > fee) await done(await wc.sendTransaction({ to, value: left - fee, gas: 21_000n, gasPrice: gasPrice * 2n }), "Sent the BNB");
}
