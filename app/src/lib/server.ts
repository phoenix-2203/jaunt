import "server-only";
import { CURRENT_RULE, FALLBACK_DELAY_SECONDS, OneClickClient, type FallbackRule, type OneClickQuoteResponse } from "@jaunt/sdk";
import type { JauntChain } from "./chains";

export const oneClick = new OneClickClient({ apiKey: process.env.ONE_CLICK_JWT || undefined });
/** 1Click as anyone can use it, with no key. */
export const publicOneClick = new OneClickClient();
// Deployments may still hold the key under the name it had while confidential swaps were being tried out.
const partnerKey = process.env.ONE_CLICK_JWT || process.env.ONE_CLICK_JWT_TEST;
/** 1Click with Jaunt's partner key, which confidential swaps need. Its answers can hold what the public can't see: never pass them on whole. */
export const partnerOneClick = partnerKey ? new OneClickClient({ apiKey: partnerKey }) : undefined;

/** No confidential quote, whatever the reason. The payer is told, and may choose a normal swap. */
export class NotConfidential extends Error {}

/** Quotes a swap, settled on NEAR's private shard if the payer asked for that. Never quietly gives a public one instead. */
export async function quoteSwap(body: Record<string, unknown>, confidential: boolean): Promise<OneClickQuoteResponse> {
  if (!confidential) return oneClick.quote(body);
  if (!partnerOneClick) throw new NotConfidential("Confidential swaps aren't set up on this server.");
  const q = await partnerOneClick.quote({ ...body, confidentiality: "advanced" }).catch((e: Error) => {
    throw new NotConfidential(e.message);
  });
  if (q.quoteRequest.confidentiality !== "advanced") throw new NotConfidential("1Click answered with a swap that isn't confidential.");
  return q;
}

/** The pay code's fallback rule, sent with its public keys. The old rule exists on testnet only. */
export function ruleFrom(v: unknown, chainId: number): FallbackRule | undefined {
  if (v === 2 || v === "2") return 2;
  // Pages opened before the change don't send a rule.
  if (chainId === 97 && (v === 1 || v === "1" || v === undefined)) return 1;
  return undefined;
}

/**
 * The rule for new pay codes on a chain. An executor that hasn't been updated yet refuses payments made
 * under the current rule, so on testnet the app asks it first.
 */
export async function ruleForNewCodes(c: JauntChain): Promise<FallbackRule> {
  if (c.live || !c.executorUrl) return CURRENT_RULE;
  try {
    const r = await fetch(`${c.executorUrl}/health`, { next: { revalidate: 30 }, signal: AbortSignal.timeout(3000) });
    const h = (await r.json()) as { ok?: boolean; fallbackDelaySeconds?: number };
    return h.ok && h.fallbackDelaySeconds !== Number(FALLBACK_DELAY_SECONDS) ? 1 : CURRENT_RULE;
  } catch {
    return CURRENT_RULE;
  }
}

/**
 * Whether link invoices can be offered on a chain: its executor must know LinkBook, or a payment would land and
 * nobody would settle it. Until then the app makes invoices the old way, with a transaction.
 */
export async function linksReady(c: JauntChain): Promise<boolean> {
  if (!c.linkBook || !c.executorUrl) return false;
  try {
    const r = await fetch(`${c.executorUrl}/health`, { next: { revalidate: 30 }, signal: AbortSignal.timeout(3000) });
    const h = (await r.json()) as { ok?: boolean; linkBook?: string | null };
    return Boolean(h.ok && h.linkBook?.toLowerCase() === c.linkBook.toLowerCase());
  } catch {
    return false;
  }
}

/** JSON response that serialises bigint as decimal strings. */
export function json(v: unknown, init?: ResponseInit & { maxAge?: number }): Response {
  const headers = new Headers(init?.headers);
  headers.set("content-type", "application/json");
  headers.set("cache-control", init?.maxAge ? `public, s-maxage=${init.maxAge}, stale-while-revalidate=${init.maxAge}` : "no-store");
  return new Response(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)), { status: init?.status ?? 200, headers });
}

export function bad(message: string, status = 400): Response {
  return json({ error: message }, { status });
}

/** Small in-memory limiter per key; enough to stop a demo endpoint being drained by one visitor. */
const hits = new Map<string, number[]>();
export function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    hits.set(key, list);
    return true;
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 50_000) hits.clear();
  return false;
}

/** Jaunt's own VPS also serves the site (scripts/vps-site.sh), for networks that can't reach the main address. */
const OWN_PROXY = "104.251.218.80";

/** The visitor's IP, for rate limits only. The proxy's word for it is taken only when the request comes from the proxy itself. */
export function clientKey(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  return ip === OWN_PROXY ? req.headers.get("x-jaunt-client")?.trim().slice(0, 64) || ip : ip;
}
