import { createServer, type IncomingMessage } from "node:http";
import { createPublicClient, createWalletClient, http, isAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc, bscTestnet } from "viem/chains";
import { dirname, join } from "node:path";
import { BSC_USD, DEPLOYED_IN, EARLIER_PAYMENTS, FALLBACK_DELAY_SECONDS, LINK_BOOKS } from "@jaunt/sdk";
import { createExecutor, parseAction } from "./executor.ts";
import { createPayments } from "./payments.ts";
import { FileStore } from "./store.ts";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let s = "";
  for await (const chunk of req) {
    s += chunk;
    if (s.length > 64_000) throw new Error("body too large");
  }
  return JSON.parse(s) as Record<string, unknown>;
}

const chain = env("CHAIN_ID") === "97" ? bscTestnet : bsc;
const transport = http(env("RPC_URL"));
const account = privateKeyToAccount(env("EXECUTOR_PRIVATE_KEY") as Hex);
const factory = env("FACTORY_ADDRESS") as Address;
const storePath = process.env.STORE_PATH ?? "intents.json";
const store = new FileStore(storePath);
await store.all(); // fail at start, not mid-request, if the store file is damaged
const invoiceBook = process.env.INVOICE_BOOK && isAddress(process.env.INVOICE_BOOK) ? (process.env.INVOICE_BOOK as Address) : undefined;
if (!invoiceBook && process.env.ALLOW_ANY_ACTION !== "true") throw new Error("set INVOICE_BOOK (or ALLOW_ANY_ACTION=true to run any action)");
// Known for each network, so a server that was set up earlier picks it up when it updates. Set LINK_BOOK= (empty) to switch link invoices off.
const linkEnv = process.env.LINK_BOOK ?? LINK_BOOKS[chain.id] ?? "";
const linkBook = isAddress(linkEnv) ? (linkEnv as Address) : undefined;
const tokenEnv = process.env.INVOICE_TOKEN ?? (chain.id === 56 ? BSC_USD : "");
const token = isAddress(tokenEnv) ? (tokenEnv as Address) : undefined;
const minTip = BigInt(process.env.MIN_RELAY_TIP ?? "10000000000000000");

/** The app forwards everyone's requests from a few addresses and limits each visitor itself, so this only stops floods. */
const postLimit = Number(process.env.POST_LIMIT ?? 200);

/** Per-IP limit so one visitor can't flood registrations or relays. */
const hits = new Map<string, number[]>();
function limited(req: IncomingMessage, max: number, windowMs: number): boolean {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0].trim();
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 50_000) hits.clear();
  return list.length > max;
}
const executor = createExecutor({
  publicClient: createPublicClient({ chain, transport }),
  walletClient: createWalletClient({ chain, transport, account }),
  factory,
  store,
  invoiceBook,
  linkBook: invoiceBook && linkBook,
  token,
  minTip: invoiceBook && minTip,
  acceptLegacyRule: chain.id === 97,
  maxWaiting: Number(process.env.MAX_WAITING ?? 5000),
  log: (m) => console.log(new Date().toISOString(), m),
});

const bookAt = (address?: Address) => address && { address, from: DEPLOYED_IN[`${chain.id}:${address.toLowerCase()}`] ?? 0n };
const urls = (v: string) => v.split(",").filter(Boolean);
const local = /^http:\/\/(127\.0\.0\.1|localhost)\b/.test(env("RPC_URL"));
// Not RPC_URL: the nodes that are best for sending refuse to search. The first one searches; the others still have older blocks.
const logNodes = urls(
  process.env.LOGS_RPC_URLS ??
    (local ? env("RPC_URL") : chain.id === 56 ? "https://bsc-rpc.publicnode.com,https://bsc-dataseed.bnbchain.org,https://1rpc.io/bnb,https://bsc.drpc.org" : "https://bsc-testnet-rpc.publicnode.com,https://bsc-testnet.drpc.org"),
).map((u) => createPublicClient({ chain, transport: http(u, { retryCount: 1, timeout: 10_000 }) }));
/** Which transaction paid each invoice, for receipts opened long afterwards. */
const payments = createPayments({
  publicClient: logNodes[0],
  older: logNodes.slice(1),
  invoiceBook: bookAt(invoiceBook),
  linkBook: bookAt(linkBook),
  path: process.env.PAYMENTS_PATH ?? join(dirname(storePath), "payments.json"),
  known: EARLIER_PAYMENTS[chain.id],
  log: (m) => console.log(new Date().toISOString(), m),
});

const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));

createServer(async (req, res) => {
  res.setHeader("access-control-allow-origin", process.env.ALLOW_ORIGIN ?? "*");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") return void res.writeHead(204).end();
  try {
    if (req.method === "POST" && limited(req, postLimit, 600_000)) {
      return void res.writeHead(429, { "content-type": "application/json" }).end(json({ error: "too many requests" }));
    }
    if (req.method === "POST" && req.url === "/intents") {
      const b = await body(req);
      const reclaimKey = String(b.reclaimKey);
      if (!isAddress(reclaimKey)) throw new Error("reclaimKey is not an address");
      const claimed = b.vault ? (String(b.vault) as Address) : undefined;
      const intent = await executor.register(parseAction(b.action as Record<string, unknown>), reclaimKey, claimed);
      return void res.writeHead(200, { "content-type": "application/json" }).end(json(intent));
    }
    if (req.method === "POST" && req.url === "/reclaim") {
      const b = await body(req);
      const reclaimKey = String(b.reclaimKey);
      if (!isAddress(reclaimKey)) throw new Error("reclaimKey is not an address");
      const sig = String(b.sig);
      if (!/^0x[0-9a-fA-F]{130}$/.test(sig)) throw new Error("sig must be a 65-byte signature");
      const hash = await executor.relayReclaim(
        parseAction(b.action as Record<string, unknown>),
        reclaimKey,
        parseAction(b.next as Record<string, unknown>),
        sig as Hex,
        minTip,
      );
      return void res.writeHead(200, { "content-type": "application/json" }).end(json({ hash }));
    }
    const m = req.url?.match(/^\/intents\/(0x[0-9a-fA-F]{40})$/);
    if (req.method === "GET" && m) {
      const intent = await store.get(m[1] as Address);
      if (!intent) return void res.writeHead(404).end("{}");
      return void res.writeHead(200, { "content-type": "application/json" }).end(json(intent));
    }
    const pm = req.url?.match(/^\/payments\/(0x[0-9a-fA-F]{40})\/(\d{1,78})$/);
    if (req.method === "GET" && pm) {
      const p = await payments.get(pm[1], pm[2]);
      return void res.writeHead(p ? 200 : 404, { "content-type": "application/json" }).end(json(p ?? {}));
    }
    if (req.method === "GET" && req.url === "/health") {
      return void res.writeHead(200, { "content-type": "application/json" }).end(json({ ok: true, chainId: chain.id, factory, invoiceBook: invoiceBook ?? null, linkBook: linkBook ?? null, executor: account.address, fallbackDelaySeconds: Number(FALLBACK_DELAY_SECONDS), payments: await payments.status().catch(() => null) }));
    }
    res.writeHead(404).end();
  } catch (e) {
    res.writeHead(400, { "content-type": "application/json" }).end(json({ error: (e as Error).message }));
  }
}).listen(Number(process.env.PORT ?? 8787));

const interval = Number(process.env.POLL_MS ?? 15_000);
setInterval(() => void executor.tick().catch((e) => console.error(e)), interval);
// Kept apart from paying invoices: if reading history fails, payments still go out.
const readPayments = () => void payments.tick().catch((e) => console.error("reading payments:", (e as Error).message.split("\n")[0]));
if (invoiceBook || linkBook) {
  readPayments();
  setInterval(readPayments, Math.max(interval, 5_000));
}
console.log(`Jaunt executor ${account.address} on chain ${chain.id}, factory ${factory}, port ${process.env.PORT ?? 8787}`);
