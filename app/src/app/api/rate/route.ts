import { parseUnits } from "viem";
import { DEFAULT_MAX_TIP, zecToBscQuoteBody } from "@jaunt/sdk";
import { bad, json, oneClick } from "@/lib/server";

// Public, read-only addresses used only to price a dry quote. Nothing is sent to them.
const PRICE_RECIPIENT = "0x8ba1f109551bD432803012645Ac136ddd64DBA72";
const PRICE_REFUND = "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs";
const cache = new Map<string, { at: number; body: unknown }>();

/** Live "they get exactly X USDT, you send Y ZEC" price for the calculator. Dry quote, cached 60 s. */
export async function GET(req: Request) {
  const usd = Number(new URL(req.url).searchParams.get("usd") ?? "25");
  if (!Number.isFinite(usd) || usd < 1 || usd > 10_000) return bad("usd must be between 1 and 10,000.");
  const rounded = usd < 100 ? Math.round(usd) : Math.round(usd / 10) * 10;
  const key = String(rounded);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return json(hit.body, { maxAge: 60 });
  try {
    const amountOut = parseUnits(String(rounded), 18) + DEFAULT_MAX_TIP;
    const q = await oneClick.quote(
      zecToBscQuoteBody({ vault: PRICE_RECIPIENT, amountOut, refundTo: PRICE_REFUND, deadline: new Date(Date.now() + 3600_000), dry: true }),
    );
    const body = {
      usd: rounded,
      tip: "0.02",
      zecIn: q.quote.amountInFormatted,
      zecInUsd: q.quote.amountInUsd,
      usdtOut: q.quote.amountOutFormatted,
      seconds: q.quote.timeEstimate,
      at: new Date().toISOString(),
    };
    cache.set(key, { at: Date.now(), body });
    return json(body, { maxAge: 60 });
  } catch (e) {
    return bad(`Price unavailable: ${(e as Error).message.slice(0, 160)}`, 502);
  }
}
