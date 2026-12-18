import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { chainFromParam } from "@/lib/chains";
import { Reclaim } from "./Reclaim";

export const metadata: Metadata = { title: "Reclaim a payment", robots: { index: false } };

export default async function ReclaimPage({ params }: { params: Promise<{ chain: string; id: string }> }) {
  const { chain, id } = await params;
  const c = chainFromParam(chain);
  if (!c || !/^\d{1,12}$/.test(id)) notFound();
  return (
    <main className="page narrow">
      <Reclaim chainId={c.id} invoiceId={id} />
    </main>
  );
}
