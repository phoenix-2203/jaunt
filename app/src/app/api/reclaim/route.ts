import { isAddress } from "viem";
import { CHAINS } from "@/lib/chains";
import { bad, clientKey, json, limited } from "@/lib/server";

/** Forwards a payer's signed reclaim to the executor's relay, so the executor never sees the payer's IP. */
export async function POST(req: Request) {
  if (limited(`rec:${clientKey(req)}`, 10, 600_000)) return bad("Too many requests. Wait a few minutes.", 429);
  const b = (await req.json().catch(() => null)) as { chainId?: number; action?: unknown; next?: unknown; reclaimKey?: string; sig?: string } | null;
  if (!b || (b.chainId !== 56 && b.chainId !== 97)) return bad("chainId must be 56 or 97.");
  if (!isAddress(b.reclaimKey ?? "")) return bad("reclaimKey must be an address.");
  if (!/^0x[0-9a-fA-F]{130}$/.test(b.sig ?? "")) return bad("sig must be a 65-byte signature.");
  const url = CHAINS[b.chainId].executorUrl;
  if (!url) return bad("No relay is configured for this network.", 503);
  const r = await fetch(`${url}/reclaim`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: b.action, next: b.next, reclaimKey: b.reclaimKey, sig: b.sig }),
    signal: AbortSignal.timeout(90_000),
  }).catch(() => undefined);
  if (!r) return bad("The relay didn't answer.", 502);
  const body = (await r.json().catch(() => ({}))) as { hash?: string; error?: string };
  if (!r.ok) return bad(body.error ?? "The relay didn't accept it, so nothing has moved. Try again.", 422);
  return json({ hash: body.hash });
}
