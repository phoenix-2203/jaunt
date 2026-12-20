import { getRate } from "@/lib/rate";
import { bad, json } from "@/lib/server";

/** Live price for the calculator. Dry quote, cached 60 s. */
export async function GET(req: Request) {
  const usd = Number(new URL(req.url).searchParams.get("usd") ?? "25");
  if (!Number.isFinite(usd) || usd < 1 || usd > 10_000) return bad("usd must be between 1 and 10,000.");
  try {
    return json(await getRate(usd), { maxAge: 60 });
  } catch (e) {
    return bad(`Price unavailable: ${(e as Error).message.slice(0, 160)}`, 502);
  }
}
