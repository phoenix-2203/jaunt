import { isAddress } from "viem";
import { CHAINS } from "@/lib/chains";
import { bad, clientKey, json, limited } from "@/lib/server";

/**
 * Forwards a payment to the executor for its chain. Going through the app means the executor
 * never sees the payer's IP address; only the action and the public reclaim-key address pass on.
 */
export async function POST(req: Request) {
  if (limited(`reg:${clientKey(req)}`, 20, 600_000)) return bad("Too many requests. Wait a few minutes.", 429);
  const b = (await req.json().catch(() => null)) as { chainId?: number; action?: unknown; reclaimKey?: string; vault?: string } | null;
  if (!b || (b.chainId !== 56 && b.chainId !== 97)) return bad("chainId must be 56 or 97.");
  if (!isAddress(b.reclaimKey ?? "") || !isAddress(b.vault ?? "")) return bad("reclaimKey and vault must be addresses.");
  const url = CHAINS[b.chainId].executorUrl;
  if (!url) return bad("No executor is configured for this network.", 503);
  const r = await fetch(`${url}/intents`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: b.action, reclaimKey: b.reclaimKey, vault: b.vault }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
  if (!r) return bad("The executor didn't answer.", 502);
  const body = (await r.json().catch(() => ({}))) as { status?: string; error?: string };
  if (!r.ok) return bad(body.error ?? "The executor refused this payment.", r.status === 429 ? 429 : 422);
  return json({ status: body.status });
}
