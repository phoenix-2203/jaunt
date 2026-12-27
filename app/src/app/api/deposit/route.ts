import { bad, clientKey, json, limited, partnerOneClick, publicOneClick } from "@/lib/server";

/** Tells 1Click the ZEC transaction id so it picks up the deposit sooner. Optional; it finds it anyway. */
export async function POST(req: Request) {
  if (limited(`dep:${clientKey(req)}`, 20, 600_000)) return bad("Too many requests.", 429);
  const b = (await req.json().catch(() => null)) as { depositAddress?: string; txHash?: string } | null;
  if (!b || !/^[0-9a-zA-Z]{20,120}$/.test(b.depositAddress ?? "")) return bad("depositAddress is required.");
  if (!/^(0x)?[0-9a-fA-F]{64}$/.test(b.txHash ?? "")) return bad("txHash must be a 32-byte hex transaction id.");
  try {
    await (partnerOneClick ?? publicOneClick).submitDeposit(b.depositAddress!, b.txHash!);
    return json({ ok: true });
  } catch (e) {
    return bad(`1Click didn't take the deposit hint: ${(e as Error).message.slice(0, 160)}`, 502);
  }
}
