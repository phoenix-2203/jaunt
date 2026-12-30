import { bsc, bscTestnet } from "viem/chains";
import { BSC_USD, LINK_BOOKS } from "@jaunt/sdk";
import type { Address, Chain } from "viem";

export type JauntChain = {
  id: 56 | 97;
  key: "bsc" | "bsc-testnet";
  label: string;
  chain: Chain;
  rpcUrl: string;
  /** rpcUrl first, then the nodes to ask when it doesn't answer. */
  rpcUrls: string[];
  explorer: string;
  factory?: Address;
  book?: Address;
  /** Invoices made with no transaction (LinkBook). */
  linkBook?: Address;
  /** The stablecoin invoices are priced in. */
  token?: Address;
  tokenSymbol: string;
  tokenDecimals: number;
  /** Mainnet is paid from shielded ZEC through NEAR Intents; testnet uses the simulator. */
  live: boolean;
  /** Executor service for this chain (executor/). */
  executorUrl: string;
};
import { rpcNodes } from "./rpc";

const addr = (v: string | undefined) => (v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : undefined);

export const CHAINS: Record<56 | 97, JauntChain> = {
  56: {
    id: 56,
    key: "bsc",
    label: "BNB Smart Chain",
    chain: bsc,
    rpcUrl: rpcNodes(56, process.env.NEXT_PUBLIC_BSC_RPC_URL)[0],
    rpcUrls: rpcNodes(56, process.env.NEXT_PUBLIC_BSC_RPC_URL),
    explorer: "https://bscscan.com",
    // Deployed Dec 26, 2026. Set these to an empty value to switch mainnet off.
    factory: addr(process.env.NEXT_PUBLIC_BSC_FACTORY ?? "0x8914a780af469CbA642584FA70641474C4e24526"),
    book: addr(process.env.NEXT_PUBLIC_BSC_BOOK ?? "0xd5b568f29b84069B6A7AAEAD12b95db4D2340A65"),
    linkBook: addr(process.env.NEXT_PUBLIC_BSC_LINK_BOOK ?? LINK_BOOKS[56]),
    token: BSC_USD,
    tokenSymbol: "USDT",
    tokenDecimals: 18,
    live: true,
    executorUrl: process.env.NEXT_PUBLIC_BSC_EXECUTOR_URL ?? "https://jaunt-exec-bsc.104-251-218-80.sslip.io",
  },
  97: {
    id: 97,
    key: "bsc-testnet",
    label: "BNB testnet",
    chain: bscTestnet,
    rpcUrl: rpcNodes(97, process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL)[0],
    rpcUrls: rpcNodes(97, process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL),
    explorer: "https://testnet.bscscan.com",
    factory: addr(process.env.NEXT_PUBLIC_BSC_TESTNET_FACTORY),
    book: addr(process.env.NEXT_PUBLIC_BSC_TESTNET_BOOK),
    linkBook: addr(process.env.NEXT_PUBLIC_BSC_TESTNET_LINK_BOOK ?? LINK_BOOKS[97]),
    token: addr(process.env.NEXT_PUBLIC_BSC_TESTNET_TOKEN),
    tokenSymbol: "tUSDT",
    tokenDecimals: 18,
    live: false,
    executorUrl: process.env.NEXT_PUBLIC_BSC_TESTNET_EXECUTOR_URL || "",
  },
};

export function chainFromParam(p: string): JauntChain | undefined {
  if (p === "bsc" || p === "56") return CHAINS[56];
  if (p === "bsc-testnet" || p === "97") return CHAINS[97];
  return undefined;
}

export function isDeployed(c: JauntChain): c is JauntChain & { factory: Address; book: Address; token: Address } {
  return Boolean(c.factory && c.book && c.token);
}
