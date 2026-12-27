/** Browser side of a swap: whether to ask for a confidential one, and how to follow it. */

const FLAG = "jaunt:confidential";

/** Confidential swaps are being tried out: only a page opened with ?confidential=1 asks for one, and its tab remembers. */
export function wantsConfidential(): boolean {
  try {
    if (new URLSearchParams(window.location.search).get("confidential") === "1") window.sessionStorage.setItem(FLAG, "1");
    return window.sessionStorage.getItem(FLAG) === "1";
  } catch {
    return false;
  }
}

export type SwapStatus = { status?: string; swapDetails?: { destinationChainTxHashes?: { hash: string }[] } };

/** The payer's own Zcash address for this swap is what proves the question comes from them. Swaps started before Dec 27, 2026 didn't keep it. */
export async function swapStatus(depositAddress: string, zcashAddress?: string): Promise<SwapStatus | undefined> {
  const r = await (zcashAddress
    ? fetch("/api/status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ depositAddress, zcashAddress }) })
    : fetch(`/api/status?depositAddress=${encodeURIComponent(depositAddress)}`));
  return r.ok ? ((await r.json()) as SwapStatus) : undefined;
}
