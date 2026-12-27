/** Browser side of a swap: whether to ask for a confidential one, and how to follow it. */
import { useSyncExternalStore } from "react";

// Payments are confidential unless the payer picks normal mode in this tab, which the page only offers when
// NEAR Intents won't give a confidential quote.
const NORMAL = "jaunt:normal";
let normalHere = false; // for browsers that block storage
const listeners = new Set<() => void>();

export function wantsConfidential(): boolean {
  if (normalHere) return false;
  try {
    return window.sessionStorage.getItem(NORMAL) !== "1";
  } catch {
    return true;
  }
}

export function setNormalMode(on: boolean): void {
  normalHere = on;
  try {
    if (on) window.sessionStorage.setItem(NORMAL, "1");
    else window.sessionStorage.removeItem(NORMAL);
  } catch {
    /* remembered for this page only */
  }
  listeners.forEach((f) => f());
}

export function useConfidential(): boolean {
  return useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), wantsConfidential, () => true);
}

/** NEAR Intents didn't give a confidential quote. Nothing was sent; the payer decides what to do. */
export class NoConfidentialQuote extends Error {}

/** Taking money back as ZEC goes the normal way, which is what has run with real money. ?confidential=1 tries the other. */
export function wantsConfidentialRescue(): boolean {
  return new URLSearchParams(window.location.search).get("confidential") === "1";
}

export type SwapStatus = { status?: string; swapDetails?: { destinationChainTxHashes?: { hash: string }[] } };

/** The payer's own Zcash address for this swap is what proves the question comes from them. Swaps started before Dec 27, 2026 didn't keep it. */
export async function swapStatus(depositAddress: string, zcashAddress?: string): Promise<SwapStatus | undefined> {
  const r = await (zcashAddress
    ? fetch("/api/status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ depositAddress, zcashAddress }) })
    : fetch(`/api/status?depositAddress=${encodeURIComponent(depositAddress)}`));
  return r.ok ? ((await r.json()) as SwapStatus) : undefined;
}
