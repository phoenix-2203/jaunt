import { bscToZecQuoteBody, OneClickClient, verifyQuoteSignature, zecToBscQuoteBody } from "@jaunt/sdk";
import { bad, clientKey, json, limited } from "@/lib/server";

/**
 * Temporary, for the switch to confidential swaps: asks 1Click for quotes with the partner key and reports what
 * came back. Fixed addresses and amounts, so it can't be used for anything else. Nothing is ever sent to these
 * quotes, no money moves, and the key never leaves the server.
 */
const ZCASH = "u1du9fa38lses8plt735p339hc9lhxvh87vklg63zxjtxjnckq5252hslnvrsdhwrazlyjmtddka3djurgs6nmk3uxyrp3vy975ut899uv"; // nobody's: its pay code was thrown away
const BSC = "0x82B812C09dede4aE2D440b56cd4c4727C5C5c92A"; // the builder's test merchant

export async function GET(req: Request) {
  if (limited(`conf:${clientKey(req)}`, 6, 600_000) || limited("conf:everyone", 30, 3_600_000)) return bad("Try again later.", 429);
  const apiKey = process.env.ONE_CLICK_JWT_TEST;
  if (!apiKey) return bad("No test key set.", 503);
  const dry = new URL(req.url).searchParams.get("real") !== "1";
  const client = new OneClickClient({ apiKey });
  const deadline = new Date(Date.now() + 2 * 3600_000);
  const bodies = {
    pay: zecToBscQuoteBody({ vault: BSC, amountOut: 1_520_000_000_000_000_000n, refundTo: ZCASH, deadline, dry }),
    rescue: bscToZecQuoteBody({ amountIn: 1_500_000_000_000_000_000n, zcashAddress: ZCASH, refundTo: BSC, deadline, dry }),
  };
  const out: Record<string, unknown> = { dry };
  for (const [leg, body] of Object.entries(bodies)) {
    for (const confidentiality of ["public", "basic", "advanced"]) {
      try {
        const r = await client.quote({ ...body, confidentiality });
        out[`${leg} ${confidentiality}`] = {
          ok: true,
          signatureValid: verifyQuoteSignature(r),
          echoed: r.quoteRequest.confidentiality ?? null,
          appFees: r.quoteRequest.appFees ?? null,
          quote: r.quote,
        };
      } catch (e) {
        out[`${leg} ${confidentiality}`] = { ok: false, error: (e as Error).message.replaceAll(apiKey, "[key]").slice(0, 300) };
      }
    }
  }
  return json(out);
}
