import { chainFromParam, isDeployed } from "@/lib/chains";
import { isInvoiceRef, readInvoice } from "@/lib/invoice";
import { findPayment } from "@/lib/payment";
import { bad, clientKey, json, limited } from "@/lib/server";

/** Which transaction paid an invoice, and when. All of it is public on BNB Chain; this only finds it. */
export async function GET(req: Request) {
  if (limited(`pm:${clientKey(req)}`, 60, 60_000)) return bad("Too many requests. Slow down.", 429);
  const q = new URL(req.url).searchParams;
  const c = chainFromParam(q.get("chain") ?? "");
  const id = q.get("id");
  if (!c || !isDeployed(c) || !isInvoiceRef(id)) return bad("chain and id are required.");
  const inv = await readInvoice(c, id).catch(() => undefined);
  if (!inv) return bad("That invoice couldn't be read.", 404);
  if (!inv.paid) return bad("That invoice isn't paid.", 404);
  const found = await findPayment(c, inv);
  return found ? json(found, { maxAge: 86_400 }) : bad("The payment transaction isn't available.", 404);
}
