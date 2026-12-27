import { readFileSync } from "node:fs";
import { getAddress, isAddress, type Address } from "viem";
import { BSC_USD, LINK_BOOKS } from "@jaunt/sdk";

export type Network = {
  key: "bsc" | "bsc-testnet";
  id: 56 | 97;
  label: string;
  symbol: string;
  token: Address;
  linkBook: Address;
  rpcUrl: string;
  /** NEAR Intents won't deliver much less than this on mainnet. */
  min: number;
};

export const NETWORKS: Record<Network["key"], Network> = {
  bsc: { key: "bsc", id: 56, label: "BNB Smart Chain", symbol: "USDT", token: BSC_USD, linkBook: LINK_BOOKS[56]!, rpcUrl: "https://bsc-rpc.publicnode.com", min: 1.5 },
  "bsc-testnet": { key: "bsc-testnet", id: 97, label: "BNB testnet", symbol: "tUSDT", token: "0x885bdD9950805CB24e858319c6adAC0b6d07cb9f", linkBook: LINK_BOOKS[97]!, rpcUrl: "https://bsc-testnet-rpc.publicnode.com", min: 1 },
};

/** What the owner decides. The agent can't read a different file, and no tool takes any of these. */
export type Config = { network: Network; payee: Address; maxAmount: number; maxDueDays: number; site: string };

const KEYS = ["network", "payee", "max_amount", "max_due_days", "rpc_url", "site"];

export function parseConfig(raw: unknown): Config {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("the config must be a JSON object");
  const c = raw as Record<string, unknown>;
  for (const k of Object.keys(c)) {
    // Never echo the value: it may be a secret somebody pasted here by mistake.
    if (/priv|secret|seed|mnemonic|phrase|password|pay_?code|(^|_)key$/i.test(k)) throw new Error(`remove "${k}": this server must never hold a key or a secret. It only needs the address that gets paid`);
    if (!KEYS.includes(k)) throw new Error(`unknown setting "${k}". Allowed: ${KEYS.join(", ")}`);
  }
  if (c.network !== "bsc" && c.network !== "bsc-testnet") throw new Error('"network" must be "bsc" or "bsc-testnet"');
  const base = NETWORKS[c.network];

  // Wallets copy addresses with capitals that work as a checksum. Asking for them catches a mistyped address.
  if (typeof c.payee !== "string" || !isAddress(c.payee, { strict: false })) throw new Error('"payee" must be your own BNB Chain address');
  const payee = getAddress(c.payee);
  if (payee !== c.payee) throw new Error('"payee" doesn\'t match its checksum. Copy it from your wallet again, with its capital letters');
  if ([base.token, base.linkBook, `0x${"0".repeat(40)}`].some((a) => a.toLowerCase() === payee.toLowerCase())) throw new Error('"payee" is a contract, not your wallet');

  const max = c.max_amount;
  if (typeof max !== "number" || !Number.isFinite(max) || max < base.min || max > 100_000) throw new Error(`"max_amount" must be a number from ${base.min} to 100000`);
  const days = c.max_due_days ?? 30;
  if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 90) throw new Error('"max_due_days" must be a whole number from 1 to 90');

  const url = (k: string, fallback: string) => {
    if (c[k] === undefined) return fallback;
    const u = typeof c[k] === "string" && URL.canParse(c[k]) ? new URL(c[k]) : undefined;
    if (!u || !(u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname)))) throw new Error(`"${k}" must be an https address`);
    return u.href;
  };
  return {
    network: { ...base, rpcUrl: url("rpc_url", base.rpcUrl) },
    payee,
    maxAmount: max,
    maxDueDays: days,
    site: new URL(url("site", "https://jauntpay.vercel.app")).origin,
  };
}

export function loadConfig(path: string): Config {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error((e as NodeJS.ErrnoException).code === "ENOENT" ? `no config file at ${path}` : `${path} isn't valid JSON`);
  }
  return parseConfig(raw);
}
