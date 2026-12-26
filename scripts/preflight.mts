// Checks a live Jaunt setup before anyone pays through it. Read-only: sends no transactions.
// Build first with the deploy profile so the vault code hash compares like for like:
//   (cd contracts && npx hardhat build --build-profile production)
// Usage: CHAIN_ID=97 RPC_URL=… FACTORY=… BOOK=… TOKEN=… [EXECUTOR_URL=…] [SIMULATOR=0x…] node --experimental-strip-types scripts/preflight.mts
import { readFileSync } from "node:fs";
import { createPublicClient, formatEther, http, isAddress, type Address } from "viem";
import { bsc, bscTestnet } from "viem/chains";
import { FALLBACK_DELAY_SECONDS, invoiceBookAbi, jauntFactoryViewAbi, ONE_CLICK_URL } from "@jaunt/sdk";

const env = (k: string, required = true) => {
  const v = process.env[k] ?? "";
  if (required && !v) throw new Error(`set ${k}`);
  return v;
};
const chainId = Number(env("CHAIN_ID"));
const chain = chainId === 56 ? bsc : chainId === 97 ? bscTestnet : undefined;
if (!chain) throw new Error("CHAIN_ID must be 56 or 97");
const pc = createPublicClient({ chain, transport: http(env("RPC_URL")) });
const factory = env("FACTORY") as Address;
const book = env("BOOK") as Address;
const token = env("TOKEN") as Address;
let failed = 0;
const ok = (good: boolean, what: string, detail = "") => {
  console.log(`${good ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
  if (!good) failed++;
};

ok((await pc.getChainId()) === chainId, "RPC is on the expected chain", String(await pc.getChainId()));
for (const [name, a] of [["factory", factory], ["book", book], ["token", token]] as const) {
  ok(isAddress(a) && ((await pc.getCode({ address: a })) ?? "0x").length > 2, `${name} has code`, a);
}
// The deployed factory must be this repo's build. Compare its runtime code with the artifact,
// masking only the immutable slot (it holds the vault code hash, which is then trustworthy).
const fa = JSON.parse(readFileSync(new URL("../contracts/artifacts/contracts/JauntFactory.sol/JauntFactory.json", import.meta.url), "utf8"));
const live = ((await pc.getCode({ address: factory })) ?? "0x").slice(2);
let want: string = fa.deployedBytecode.slice(2);
let got = live;
for (const refs of Object.values(fa.immutableReferences ?? {}) as { start: number; length: number }[][]) {
  for (const { start, length } of refs) {
    const mask = "00".repeat(length);
    want = want.slice(0, start * 2) + mask + want.slice((start + length) * 2);
    got = got.slice(0, start * 2) + mask + got.slice((start + length) * 2);
  }
}
ok(got === want, "factory code matches this repo's build", got === want ? "" : "different build (build with --build-profile production?)");
const onChain = await pc.readContract({ address: factory, abi: jauntFactoryViewAbi, functionName: "vaultCodeHash" });
ok(live.includes(onChain.slice(2)), "vault code hash is the factory's own immutable", onChain);
const count = await pc.readContract({ address: book, abi: invoiceBookAbi, functionName: "count" });
ok(true, "invoice book readable", `${count} invoices`);

if (process.env.EXECUTOR_URL) {
  const h = (await fetch(`${process.env.EXECUTOR_URL}/health`).then((r) => r.json()).catch(() => null)) as { chainId?: number; factory?: string; invoiceBook?: string; executor?: Address; fallbackDelaySeconds?: number } | null;
  ok(Boolean(h), "executor answers /health");
  if (h) {
    ok(h.chainId === chainId, "executor on the same chain", String(h.chainId));
    ok(String(h.factory).toLowerCase() === factory.toLowerCase(), "executor uses this factory", String(h.factory));
    ok(String(h.invoiceBook).toLowerCase() === book.toLowerCase(), "executor only runs this invoice book", String(h.invoiceBook));
    ok(h.fallbackDelaySeconds === Number(FALLBACK_DELAY_SECONDS), "executor uses the 90-day fallback", String(h.fallbackDelaySeconds));
    const bal = await pc.getBalance({ address: h.executor! });
    ok(bal >= 1_000_000_000_000_000n, "executor has gas (at least 0.001 BNB)", `${formatEther(bal)} at ${h.executor}`);
  }
}
if (process.env.SIMULATOR) {
  const bal = await pc.getBalance({ address: process.env.SIMULATOR as Address });
  ok(bal >= 5_000_000_000_000_000n, "simulator has gas (at least 0.005 BNB)", formatEther(bal));
}
if (chainId === 56) {
  const r = await fetch(`${ONE_CLICK_URL}/v0/tokens`).catch(() => null);
  ok(Boolean(r?.ok), "1Click reachable");
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
