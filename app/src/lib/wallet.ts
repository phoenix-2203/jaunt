"use client";
import { createWalletClient, custom, type Address, type EIP1193Provider, type WalletClient } from "viem";
import type { JauntChain } from "./chains";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export function hasWallet(): boolean {
  return typeof window !== "undefined" && Boolean(window.ethereum);
}

/**
 * Connects the injected wallet and switches it to `c`. Wallets sometimes swallow the reply
 * (after an unlock screen, say), so accounts are polled for up to 60 s rather than trusted once.
 */
export async function connect(c: JauntChain): Promise<{ wallet: WalletClient; account: Address }> {
  const eth = window.ethereum;
  if (!eth) throw new Error("No browser wallet found. Install one that supports BNB Smart Chain.");
  const req = eth.request({ method: "eth_requestAccounts" }).catch(() => []) as Promise<Address[]>;
  let accounts: Address[] = [];
  const until = Date.now() + 60_000;
  while (!accounts.length && Date.now() < until) {
    accounts = await Promise.race([req, new Promise<Address[]>((r) => setTimeout(() => r([]), 1500))]);
    if (!accounts.length) accounts = ((await eth.request({ method: "eth_accounts" }).catch(() => [])) as Address[]) ?? [];
  }
  if (!accounts.length) throw new Error("The wallet didn't connect. Unlock it and try again.");
  const hexId = `0x${c.id.toString(16)}` as const;
  const current = (await eth.request({ method: "eth_chainId" })) as string;
  if (current.toLowerCase() !== hexId) {
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
    } catch {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: hexId,
            chainName: c.chain.name,
            nativeCurrency: c.chain.nativeCurrency,
            rpcUrls: [c.rpcUrl],
            blockExplorerUrls: [c.explorer],
          },
        ],
      });
    }
  }
  return { wallet: createWalletClient({ chain: c.chain, transport: custom(eth), account: accounts[0] }), account: accounts[0] };
}
