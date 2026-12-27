import type { Metadata } from "next";
import { CHAINS } from "@/lib/chains";
import { linksReady } from "@/lib/server";
import { CreateInvoice } from "./CreateInvoice";

export const metadata: Metadata = { title: "Create an invoice" };
export const dynamic = "force-dynamic";

export default async function AppPage() {
  const [bsc, testnet] = await Promise.all([linksReady(CHAINS[56]), linksReady(CHAINS[97])]);
  return (
    <main className="page narrow">
      <h1>Get paid from private ZEC</h1>
      <p className="muted">Make a link and send it to your client. They pay in ZEC, and you receive USDT.</p>
      <CreateInvoice links={{ 56: bsc, 97: testnet }} />
    </main>
  );
}
