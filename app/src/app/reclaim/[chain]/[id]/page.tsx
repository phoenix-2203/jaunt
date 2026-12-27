import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { chainFromParam } from "@/lib/chains";
import { isInvoiceRef } from "@/lib/invoice";
import { Reclaim } from "./Reclaim";

export const metadata: Metadata = { title: "Take a payment back", robots: { index: false } };

export default async function ReclaimPage({ params }: { params: Promise<{ chain: string; id: string }> }) {
  const { chain, id } = await params;
  const c = chainFromParam(chain);
  if (!c || !isInvoiceRef(id)) notFound();
  return (
    <main className="page narrow">
      <Reclaim chainId={c.id} invoiceId={id} />
    </main>
  );
}
