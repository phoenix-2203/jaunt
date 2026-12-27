import type { OneClickClient } from "@jaunt/sdk";
import { bad, clientKey, json, limited, partnerOneClick, publicOneClick } from "@/lib/server";

const ADDRESS = /^[0-9a-zA-Z]{20,120}$/;
const ZCASH = /^(u1|t1|t3)[0-9a-zA-Z]{20,400}$/;
// The same answer for a swap that doesn't exist and for somebody else's confidential one.
const unknown = () => bad("No swap to show for this deposit address.", 404);

async function read(client: OneClickClient, depositAddress: string, zcashAddress?: string) {
  const s = await client.status(depositAddress).catch((e: Error) => {
    if (/^1Click 404/.test(e.message)) return undefined;
    throw e;
  });
  if (!s) return unknown();
  const q = s.quoteResponse?.quoteRequest ?? {};
  // A confidential swap's two ends are only shown to someone who knows its Zcash address: the payer.
  if (q.confidentiality !== "public" && zcashAddress !== q.refundTo && zcashAddress !== q.recipient) return unknown();
  return json({ status: s.status, updatedAt: s.updatedAt, swapDetails: s.swapDetails });
}

const failed = (e: unknown) => bad(`Status unavailable: ${(e as Error).message.slice(0, 160)}`, 502);

/** Public swaps only, asked without Jaunt's key: exactly what anyone can already look up at 1Click. */
export async function GET(req: Request) {
  if (limited(`st:${clientKey(req)}`, 60, 60_000)) return bad("Too many status checks. Slow down.", 429);
  const depositAddress = new URL(req.url).searchParams.get("depositAddress") ?? "";
  if (!ADDRESS.test(depositAddress)) return bad("depositAddress is required.");
  return read(publicOneClick, depositAddress).catch(failed);
}

/** For the payer, whose swap may be confidential. Their Zcash address goes in the body, so it stays out of request logs. */
export async function POST(req: Request) {
  if (limited(`st:${clientKey(req)}`, 60, 60_000)) return bad("Too many status checks. Slow down.", 429);
  const b = (await req.json().catch(() => null)) as { depositAddress?: unknown; zcashAddress?: unknown } | null;
  if (typeof b?.depositAddress !== "string" || !ADDRESS.test(b.depositAddress)) return bad("depositAddress is required.");
  if (typeof b.zcashAddress !== "string" || !ZCASH.test(b.zcashAddress)) return bad("zcashAddress must be a Zcash address.");
  return read(partnerOneClick ?? publicOneClick, b.depositAddress, b.zcashAddress).catch(failed);
}
