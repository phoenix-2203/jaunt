"use client";

import { useEffect, useMemo, useState } from "react";
import type { Hex } from "viem";
import { formatUnits } from "viem";
import { newPayKeys, zecToBscQuoteBody, type PayKeys } from "@jaunt/sdk";
import { CHAINS } from "@/lib/chains";
import { planInvoicePayment, readInvoice, vaultCodeHash, type Invoice } from "@/lib/invoice";
import { short } from "@/lib/format";
import { Arrow } from "@/components/Arrow";

const c = CHAINS[97];

const SNIPPET = `import { createPublicClient, http } from "viem";
import { bscTestnet } from "viem/chains";
import {
  newPayKeys, invoiceAction, predictVault, refundWalletFromCode, assertQuote, zecToBscQuoteBody, zip321Uri,
  invoiceBookAbi, jauntFactoryViewAbi, OneClickClient, DEFAULT_MAX_TIP,
} from "@jaunt/sdk";

const FACTORY = "${c.factory ?? "0x…"}";
const BOOK = "${c.book ?? "0x…"}";
const chain = createPublicClient({ chain: bscTestnet, transport: http() });

// 1. Keys for this payment, made in the payer's browser. Show keys.code once.
const keys = newPayKeys();

// 2. The one-time Jaunt address for this exact invoice and payer.
const inv = await chain.readContract({ address: BOOK, abi: invoiceBookAbi, functionName: "invoice", args: [invoiceId] });
const action = invoiceAction({
  book: BOOK, invoiceId, token: inv.token, amount: inv.amount, maxTip: DEFAULT_MAX_TIP,
  receiptKey: keys.receiptKey, fallbackTo: inv.payee, expiry: inv.expiry,
});
const codeHash = await chain.readContract({ address: FACTORY, abi: jauntFactoryViewAbi, functionName: "vaultCodeHash" });
const vault = predictVault(FACTORY, codeHash, action, keys.reclaimKey);

// 3. An exact-output NEAR Intents quote that delivers to that address (mainnet).
const refund = await refundWalletFromCode(keys.code); // a one-time shielded address
const signed = await new OneClickClient().quote(zecToBscQuoteBody({
  vault, amountOut: inv.amount + DEFAULT_MAX_TIP,
  refundTo: refund.address,
  deadline: new Date(Date.now() + 30 * 60_000),
}));
assertQuote(signed, { recipient: vault, refundTo: refund.address }); // 1Click signed it

// 4. Pay it with Noir, or show this as a QR code.
const uri = zip321Uri(signed.quote.depositAddress, BigInt(signed.quote.amountIn), "Jaunt payment");`;

export function Builder() {
  const [id, setId] = useState("0");
  const [invoice, setInvoice] = useState<Invoice>();
  const [codeHash, setCodeHash] = useState<Hex>();
  const [keys, setKeys] = useState<PayKeys>();
  const [err, setErr] = useState<string>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setKeys(newPayKeys());
    if (c.factory) vaultCodeHash(c, c.factory).then(setCodeHash, () => setErr("Couldn't reach BNB testnet."));
  }, []);

  useEffect(() => {
    if (!c.book || !/^\d{1,9}$/.test(id)) return;
    setErr(undefined);
    readInvoice(c, c.book, BigInt(id)).then(
      (inv) => (inv.amount > 0n ? setInvoice(inv) : (setInvoice(undefined), setErr(`Invoice #${id} doesn't exist on testnet yet.`))),
      () => setErr("Couldn't read that invoice."),
    );
  }, [id]);

  const plan = useMemo(
    () => (invoice && codeHash && keys && c.factory && c.book ? planInvoicePayment({ factory: c.factory, codeHash, book: c.book, invoice, keys }) : undefined),
    [invoice, codeHash, keys],
  );
  const body = plan
    ? zecToBscQuoteBody({ vault: plan.vault, amountOut: plan.fundAmount, refundTo: "u1… one-time address from the pay code", deadline: new Date(Date.now() + 30 * 60_000), dry: true })
    : undefined;

  async function copy() {
    try {
      await navigator.clipboard.writeText(SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="build-grid">
      <section className="stack">
        <div className="copy-wrap">
          <pre className="code" aria-label="SDK example" tabIndex={0}>
            <code>{SNIPPET}</code>
          </pre>
          <button className="btn" onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="muted small">
          The SDK lives in <code>sdk/</code> and runs on viem. <a href="https://github.com/phoenix-2203/JAUNT/tree/main/sdk">Read the source</a>.
        </p>
      </section>

      <section className="card" aria-live="polite">
        <p className="eyebrow">Live preview · BNB testnet</p>
        <h2>Run it against a real invoice</h2>
        <label className="field">
          <span>Invoice number</span>
          <input inputMode="numeric" value={id} onChange={(e) => setId(e.target.value.replace(/\D/g, "").slice(0, 9))} />
          <small>Read live from InvoiceBook {c.book ? short(c.book) : ""}.</small>
        </label>
        {err && <p className="notice warn">{err}</p>}
        <dl className="rows">
          <div>
            <dt>Invoice</dt>
            <dd>{invoice ? `${formatUnits(invoice.amount, c.tokenDecimals)} ${c.tokenSymbol} to ${short(invoice.payee)}${invoice.paid ? " · paid" : ""}` : "…"}</dd>
          </div>
          <div>
            <dt>Pay code</dt>
            <dd className="mono">{keys ? `${keys.code.slice(0, 18)}…` : "…"}</dd>
          </div>
          <div>
            <dt>Jaunt address</dt>
            <dd className="mono">{plan ? plan.vault : "…"}</dd>
          </div>
          <div>
            <dt>Must receive</dt>
            <dd>{plan ? `${formatUnits(plan.fundAmount, c.tokenDecimals)} ${c.tokenSymbol} (invoice + 0.02 tip at most)` : "…"}</dd>
          </div>
        </dl>
        {body && (
          <>
            <p className="small muted" style={{ marginTop: "var(--space-16)" }}>
              Quote request for NEAR Intents 1Click:
            </p>
            <pre className="code" aria-label="Quote request" tabIndex={0}>{JSON.stringify(body, null, 2)}</pre>
          </>
        )}
        <div className="pair" style={{ marginTop: "var(--space-16)" }}>
          <button className="btn" onClick={() => setKeys(newPayKeys())}>
            New pay code
          </button>
          {invoice && !invoice.paid && (
            <a className="btn primary" href={`/pay/bsc-testnet/${id}`}>
              Pay this invoice <Arrow />
            </a>
          )}
        </div>
      </section>
    </div>
  );
}
