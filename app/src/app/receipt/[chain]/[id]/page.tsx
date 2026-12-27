import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { chainFromParam } from "@/lib/chains";
import { isInvoiceRef } from "@/lib/invoice";
import { Receipt } from "./Receipt";

export const metadata: Metadata = { title: "Your receipt", robots: { index: false } };

export default async function ReceiptPage({ params }: { params: Promise<{ chain: string; id: string }> }) {
  const { chain, id } = await params;
  const c = chainFromParam(chain);
  if (!c || !isInvoiceRef(id)) notFound();
  return (
    <main className="page narrow">
      <Receipt chainId={c.id} invoiceId={id} />
    </main>
  );
}
