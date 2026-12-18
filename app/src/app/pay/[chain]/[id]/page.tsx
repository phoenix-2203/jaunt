import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { chainFromParam } from "@/lib/chains";
import { PayFlow } from "./PayFlow";

export const metadata: Metadata = { title: "Pay an invoice", robots: { index: false } };

export default async function PayPage({ params, searchParams }: { params: Promise<{ chain: string; id: string }>; searchParams: Promise<{ n?: string }> }) {
  const { chain, id } = await params;
  const { n } = await searchParams;
  const c = chainFromParam(chain);
  if (!c || !/^\d{1,12}$/.test(id)) notFound();
  return (
    <main className="page narrow">
      <PayFlow chainId={c.id} invoiceId={id} note={(n ?? "").slice(0, 140)} />
    </main>
  );
}
