import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { chainFromParam } from "@/lib/chains";
import { isInvoiceRef } from "@/lib/invoice";
import { ruleForNewCodes } from "@/lib/server";
import { PayFlow } from "./PayFlow";

export const metadata: Metadata = { title: "Pay an invoice", robots: { index: false } };

export default async function PayPage({ params }: { params: Promise<{ chain: string; id: string }> }) {
  const { chain, id } = await params;
  const c = chainFromParam(chain);
  if (!c || !isInvoiceRef(id)) notFound();
  return (
    <main className="page narrow">
      <PayFlow chainId={c.id} invoiceId={id} newCodeRule={await ruleForNewCodes(c)} />
    </main>
  );
}
