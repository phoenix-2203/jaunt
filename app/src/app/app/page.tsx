import type { Metadata } from "next";
import { CreateInvoice } from "./CreateInvoice";

export const metadata: Metadata = { title: "Create an invoice" };

export default function AppPage() {
  return (
    <main className="page narrow">
      <h1>Get paid from shielded ZEC</h1>
      <p className="muted">Create an invoice on BNB Chain. Anyone can pay it from Zcash; you receive USDT, and the payer's wallet stays out of your records.</p>
      <CreateInvoice />
    </main>
  );
}
