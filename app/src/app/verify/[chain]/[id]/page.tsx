import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { keccak256, stringToHex, type Hex } from "viem";
import { invoiceBookAbi } from "@jaunt/sdk";
import { chainFromParam, isDeployed } from "@/lib/chains";
import { invoiceName, isInvoiceRef, publicClient, readInvoice } from "@/lib/invoice";
import { fmtAmount, short } from "@/lib/format";
import { receiptPhrase } from "@/lib/receiptphrase";
import { PaidRows } from "@/components/PaidRows";

export const metadata: Metadata = { title: "Verify a payment proof", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Checks a payer's proof against InvoiceBook.verifyReceipt on chain, server-side. */
export default async function VerifyPage({ params, searchParams }: { params: Promise<{ chain: string; id: string }>; searchParams: Promise<{ c?: string; s?: string }> }) {
  const { chain, id } = await params;
  const { c: phrase = "", s = "" } = await searchParams;
  const c = chainFromParam(chain);
  if (!c || !isInvoiceRef(id)) notFound();
  if (!isDeployed(c)) return <main className="page narrow"><p className="notice danger">Jaunt isn't deployed on {c.label} yet.</p></main>;
  const sigOk = /^0x[0-9a-fA-F]{130}$/.test(s);
  const invoice = await readInvoice(c, id).catch(() => undefined);
  // Both contracts check a proof the same way.
  const valid =
    sigOk && invoice
      ? await publicClient(c).readContract({ address: invoice.book, abi: invoiceBookAbi, functionName: "verifyReceipt", args: [invoice.id, keccak256(stringToHex(phrase)), s as Hex] }).catch(() => false)
      : false;
  const book = invoice?.book ?? c.book;
  const name = invoiceName(id);
  // The code on a downloaded receipt opens this page too. It was made once, for whoever holds the receipt.
  const isReceipt = phrase === receiptPhrase(id);
  return (
    <main className="page narrow">
      <section className="card">
        <p className="eyebrow">{isReceipt ? "Receipt" : "Payment proof"} · invoice {name} on {c.label}</p>
        {valid && invoice ? (
          <>
            <p className="amount">{fmtAmount(invoice.amount, c.tokenDecimals)} {c.tokenSymbol}</p>
            <p><span className="tag ok">Valid</span> {isReceipt ? "This receipt was made with the pay code that paid" : "Whoever made this link holds the pay code that paid"} invoice {name}.</p>
          </>
        ) : (
          <p><span className="tag bad">Not valid</span> This proof doesn't match invoice {name}. Ask the payer for a new one with your check phrase.</p>
        )}
        <dl className="rows">
          {valid && invoice && (
            <>
              <div><dt>Paid to</dt><dd className="mono"><a href={`${c.explorer}/address/${invoice.payee}`}>{invoice.payee}</a></dd></div>
              <PaidRows chainId={c.id} id={id} invoice={invoice} />
            </>
          )}
          {!isReceipt && <div><dt>Check phrase</dt><dd>{phrase || <span className="muted">none</span>}</dd></div>}
          <div><dt>Checked by</dt><dd className="mono">{invoice?.link ? "LinkBook" : "InvoiceBook"}.verifyReceipt at <a href={`${c.explorer}/address/${book}#readContract`}>{short(book)}</a></dd></div>
        </dl>
        {isReceipt ? (
          valid && <p className="muted small">This is a receipt, so anyone with a copy can open this page. To check who is holding it, ask them for a new proof with a phrase you choose.</p>
        ) : (
          <p className="muted small">Make sure the check phrase is one you chose just now. An old phrase could be a replayed proof.</p>
        )}
      </section>
    </main>
  );
}
