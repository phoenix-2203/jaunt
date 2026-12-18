import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { keccak256, stringToHex, type Hex } from "viem";
import { invoiceBookAbi } from "@jaunt/sdk";
import { chainFromParam, isDeployed } from "@/lib/chains";
import { publicClient, readInvoice } from "@/lib/invoice";
import { fmtAmount, short } from "@/lib/format";

export const metadata: Metadata = { title: "Verify a payment proof", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Checks a payer's proof against InvoiceBook.verifyReceipt on chain, server-side. */
export default async function VerifyPage({ params, searchParams }: { params: Promise<{ chain: string; id: string }>; searchParams: Promise<{ c?: string; s?: string }> }) {
  const { chain, id } = await params;
  const { c: phrase = "", s = "" } = await searchParams;
  const c = chainFromParam(chain);
  if (!c || !/^\d{1,12}$/.test(id)) notFound();
  if (!isDeployed(c)) return <main className="page narrow"><p className="notice danger">Jaunt isn't deployed on {c.label} yet.</p></main>;
  const sigOk = /^0x[0-9a-fA-F]{130}$/.test(s);
  const [valid, invoice] = await Promise.all([
    sigOk
      ? publicClient(c).readContract({ address: c.book, abi: invoiceBookAbi, functionName: "verifyReceipt", args: [BigInt(id), keccak256(stringToHex(phrase)), s as Hex] }).catch(() => false)
      : Promise.resolve(false),
    readInvoice(c, c.book, BigInt(id)).catch(() => undefined),
  ]);
  return (
    <main className="page narrow">
      <section className="card">
        <p className="eyebrow">Payment proof · invoice #{id} on {c.label}</p>
        {valid && invoice ? (
          <>
            <p className="amount">{fmtAmount(invoice.amount, c.tokenDecimals)} {c.tokenSymbol}</p>
            <p><span className="tag ok">Valid</span> Whoever made this link holds the pay code that paid invoice #{id} to <span className="mono">{short(invoice.payee)}</span>.</p>
          </>
        ) : (
          <p><span className="tag bad">Not valid</span> This proof doesn't match invoice #{id}. Ask the payer for a new one with your check phrase.</p>
        )}
        <dl className="rows">
          <div><dt>Check phrase</dt><dd>{phrase || <span className="muted">none</span>}</dd></div>
          <div><dt>Checked by</dt><dd className="mono">InvoiceBook.verifyReceipt at <a href={`${c.explorer}/address/${c.book}#readContract`}>{short(c.book)}</a></dd></div>
        </dl>
        <p className="muted small">Make sure the check phrase is one you chose just now. An old phrase could be a replayed proof.</p>
      </section>
    </main>
  );
}
