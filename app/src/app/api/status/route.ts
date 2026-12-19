import { bad, clientKey, json, limited, oneClick } from "@/lib/server";

export async function GET(req: Request) {
  if (limited(`st:${clientKey(req)}`, 60, 60_000)) return bad("Too many status checks. Slow down.", 429);
  const depositAddress = new URL(req.url).searchParams.get("depositAddress") ?? "";
  if (!/^[0-9a-zA-Z]{20,120}$/.test(depositAddress)) return bad("depositAddress is required.");
  try {
    const s = await oneClick.status(depositAddress);
    return json({ status: s.status, updatedAt: s.updatedAt, swapDetails: s.swapDetails });
  } catch (e) {
    return bad(`Status unavailable: ${(e as Error).message.slice(0, 160)}`, 502);
  }
}
