import "server-only";
import { OneClickClient } from "@jaunt/sdk";

export const oneClick = new OneClickClient({ apiKey: process.env.ONE_CLICK_JWT || undefined });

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

export function clientKey(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
