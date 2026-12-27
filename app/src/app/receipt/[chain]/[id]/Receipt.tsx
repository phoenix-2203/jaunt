"use client";

import { useEffect, useState } from "react";
import { keccak256, stringToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { receiptFor, receiptProofInnerHash } from "@jaunt/sdk";
import { CHAINS, isDeployed } from "@/lib/chains";
import { invoiceName, noteMatches, readInvoice, type Invoice } from "@/lib/invoice";
import { fmtAmount, fmtDate, short } from "@/lib/format";
import { codeThatPaid } from "@/lib/codestore";
import { usePayCodes } from "@/components/usePayCodes";
import { CodePicker, OtherCode } from "@/components/CodePicker";
import { receiptPhrase } from "@/lib/receiptphrase";
import { PaidRows } from "@/components/PaidRows";
import { ReceiptDownload } from "@/components/ReceiptDownload";
import { PayCodeInput } from "@/components/PayCodeInput";

export function Receipt({ chainId, invoiceId }: { chainId: 56 | 97; invoiceId: string }) {
  const c = CHAINS[chainId];
  const { codes, tab, ready, current, enterCode, pick, forget, error } = usePayCodes(chainId, invoiceId);
  const [invoice, setInvoice] = useState<Invoice>();
  const [challenge, setChallenge] = useState("");
  const [proof, setProof] = useState("");
  // The pay page passes the note along after "#", as in the pay link.
  const [note, setNote] = useState({ text: "", secret: "" });
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1));
    setNote({ text: h.get("n") ?? "", secret: h.get("k") ?? "" });
  }, []);

  useEffect(() => {
    if (isDeployed(c)) readInvoice(c, invoiceId).then(setInvoice).catch(() => undefined);
  }, [c, invoiceId]);

  if (!isDeployed(c)) return <p className="notice danger">Jaunt isn't deployed on {c.label} yet.</p>;
  if (!invoice || !ready) return <p className="muted">Reading the invoice…</p>;

  // The chain says which code paid. Without a match, fall back to the one this tab was using.
  const paidWith = invoice.paid ? codeThatPaid(codes, invoice.receipt, (k) => receiptFor(invoice.id, k.receiptKey)) : undefined;
  const code = current ?? paidWith ?? codes.find((k) => k.id === tab) ?? codes.find((k) => !k.demo) ?? codes[0];
  const keys = code?.keys;
  if (!keys) return <PayCodeInput onCode={enterCode} error={error} />;

  const mine = invoice.paid && invoice.receipt === receiptFor(invoice.id, keys.receiptKey);

  async function proofLink(text: string) {
    const ch = keccak256(stringToHex(text));
    const sig = await privateKeyToAccount(keys!.receiptPrivateKey).signMessage({ message: { raw: receiptProofInnerHash(BigInt(c.id), invoice!.book, invoice!.id, ch) } });
    return `${window.location.origin}/verify/${c.key}/${invoiceId}?c=${encodeURIComponent(text)}&s=${sig}`;
  }
  const prove = async () => setProof(await proofLink(challenge.trim() || `receipt check ${new Date().toISOString().slice(0, 10)}`));

  return (
    <div className="stack">
      <section className="card">
        <p className="eyebrow">Receipt · invoice {invoiceName(invoiceId)} on {c.label}</p>
        {mine ? (
          <>
            <p className="amount">{fmtAmount(invoice.amount, c.tokenDecimals)} {c.tokenSymbol}</p>
            <p>
              <span className="tag ok">Paid with this pay code</span>
            </p>
            <dl className="rows">
              <div>
                <dt>Paid to</dt>
                <dd className="mono">{invoice.payee}</dd>
              </div>
              <PaidRows chainId={chainId} id={invoiceId} invoice={invoice} />
              <div>
                <dt>Receipt fingerprint</dt>
                <dd>
                  <span className="mono">{short(invoice.receipt, 10)}</span> <span className="muted small">Kept in the invoice contract. It isn't a transaction.</span>
                </dd>
              </div>
              <div>
                <dt>Was due by</dt>
                <dd>{fmtDate(invoice.expiry)}</dd>
              </div>
            </dl>
            <ReceiptDownload
              chain={c}
              id={invoiceId}
              invoice={invoice}
              note={noteMatches(invoice, note.text, note.secret) ? note.text : undefined}
              checkUrl={() => proofLink(receiptPhrase(invoiceId))}
            />
            <p className="muted small">Made in this browser. It never shows your Zcash wallet.</p>
          </>
        ) : invoice.paid ? (
          <p className="notice danger">This invoice was paid, but not with this pay code. If you sent money with it, <a href={`/reclaim/${c.key}/${invoiceId}`}>take it back</a>.</p>
        ) : (
          <p className="notice">This invoice isn't paid yet.</p>
        )}
      </section>

      {mine && (
        <section className="card">
          <h2>Prove you paid</h2>
          <p>Sign a check phrase with your pay code. Anyone can verify the proof on chain. It shows that you hold the code that paid, and nothing about your wallet.</p>
          <label className="field">
            <span>Check phrase from the merchant</span>
            <input value={challenge} onChange={(e) => setChallenge(e.target.value)} placeholder="order 118, Dec 18" />
            <small>A fresh phrase from whoever asks stops an old proof being replayed.</small>
          </label>
          <button className="btn primary" onClick={prove}>
            Make a proof link
          </button>
          {proof && (
            <div className="stack">
              <p className="code mono">{proof}</p>
              <div className="inline">
                <button className="btn" onClick={() => navigator.clipboard?.writeText(proof)}>
                  Copy proof link
                </button>
                <a className="btn" href={proof}>
                  Open it
                </a>
              </div>
            </div>
          )}
        </section>
      )}
      <CodePicker codes={codes} value={code.id} onPick={(id) => (setProof(""), pick(id))} about={(k) => (k.id === paidWith?.id ? "paid this invoice" : undefined)} />
      <OtherCode onCode={enterCode} error={error} />
      <button className="btn ghost" onClick={() => forget(code.id)}>
        Forget {codes.length > 1 ? "this" : "the"} pay code on this device
      </button>
    </div>
  );
}
