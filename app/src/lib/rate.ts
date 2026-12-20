import "server-only";
import { parseUnits } from "viem";
import { DEFAULT_MAX_TIP, zecToBscQuoteBody } from "@jaunt/sdk";
import { oneClick } from "./server";

// Public, read-only addresses used only to price a dry quote. Nothing is sent to them.
const PRICE_RECIPIENT = "0x8ba1f109551bD432803012645Ac136ddd64DBA72";
const PRICE_REFUND = "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs";
const cache = new Map<number, { at: number; body: Rate }>();

export type Rate = { usd: number; tip: string; zecIn: string; zecInUsd?: string; usdtOut: string; seconds: number; at: string };

/** Live "they get exactly X USDT, you send Y ZEC" from a 1Click dry quote, cached 60 s per amount. */
export async function getRate(usd: number): Promise<Rate> {
  const rounded = usd < 100 ? Math.round(usd) : Math.round(usd / 10) * 10;
  const hit = cache.get(rounded);
  if (hit && Date.now() - hit.at < 60_000) return hit.body;
  const amountOut = parseUnits(String(rounded), 18) + DEFAULT_MAX_TIP;
  const q = await oneClick.quote(
    zecToBscQuoteBody({ vault: PRICE_RECIPIENT, amountOut, refundTo: PRICE_REFUND, deadline: new Date(Date.now() + 3600_000), dry: true }),
  );
  const body: Rate = {
    usd: rounded,
    tip: "0.02",
    zecIn: q.quote.amountInFormatted,
    zecInUsd: q.quote.amountInUsd,
    usdtOut: q.quote.amountOutFormatted,
    seconds: q.quote.timeEstimate ?? 460,
    at: new Date().toISOString(),
  };
  cache.set(rounded, { at: Date.now(), body });
  if (cache.size > 200) cache.clear();
  return body;
}
