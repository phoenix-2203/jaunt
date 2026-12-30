"use client";

import { useEffect, useMemo, useState } from "react";
import type { Hex } from "viem";
import { formatUnits } from "viem";
import { encodeLinkRef, linkMemo, newLinkSecret, newPayKeys, zecToBscQuoteBody, type PayKeys } from "@jaunt/sdk";
import { CHAINS } from "@/lib/chains";
import { invoiceName, isInvoiceRef, planInvoicePayment, readInvoice, vaultCodeHash, whyUnread, type Invoice } from "@/lib/invoice";
import { SNIPPET } from "@/data/snippet";
import { short } from "@/lib/format";
import { Arrow } from "@/components/Arrow";

const c = CHAINS[97];

/** A testnet pay link, a real one, made here: an invoice is only a link until it's paid. */
function sampleLink(): string {
  if (!c.linkBook || !c.token) return "0";
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 3 * 86_400);
  const ref = encodeLinkRef(BigInt(c.id), c.linkBook, { token: c.token, payee: "0x82B812C09dede4aE2D440b56cd4c4727C5C5c92A", amount: 25n * 10n ** 18n, expiry, memo: linkMemo(newLinkSecret(), "") });
  return `${window.location.origin}/pay/${c.key}/${ref}`;
}

/** What to read, from a pay link, the last part of one, or an older invoice's number. */
function refFrom(text: string): { ref?: string; problem?: string } {
  const t = text.trim();
  if (!t) return { problem: "Paste a testnet pay link." };
  if (/\/pay\/bsc\//.test(t)) return { problem: "That link is for real money. This preview only reads test links." };
  const ref = (/\/pay\/bsc-testnet\/([^/?#]+)/.exec(t)?.[1] ?? t).replace(/^#/, "");
  return isInvoiceRef(ref) ? { ref } : { problem: "That isn't a testnet pay link." };
}

export function Builder() {
  const [text, setText] = useState("");
  const { ref, problem } = refFrom(text);
  const [invoice, setInvoice] = useState<Invoice>();
  const [codeHash, setCodeHash] = useState<Hex>();
  const [keys, setKeys] = useState<PayKeys>();
  const [err, setErr] = useState<string>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setText(sampleLink());
    setKeys(newPayKeys());
    if (c.factory) vaultCodeHash(c, c.factory).then(setCodeHash, () => setErr("Couldn't reach BNB testnet."));
  }, []);

  // The last answer goes first, so a link that can't be read never leaves another invoice's figures on the page.
  useEffect(() => {
    setInvoice(undefined);
    setErr(undefined);
    if (!ref) return;
    let live = true;
    readInvoice(c, ref).then(
      (inv) => live && (inv.amount > 0n ? setInvoice(inv) : setErr(`Invoice ${invoiceName(ref)} doesn't exist on testnet.`)),
      (e) => live && setErr({ damaged: "That link is incomplete or damaged.", missing: `Invoice ${invoiceName(ref)} doesn't exist on testnet.`, unreachable: "BNB testnet isn't answering right now. Try again in a moment." }[whyUnread(e)]),
    );
    return () => {
      live = false;
    };
  }, [ref]);

  const empty = ref && !err ? "Reading…" : "None";
  const plan = useMemo(
    () => (invoice && codeHash && keys && c.factory && c.book ? planInvoicePayment({ factory: c.factory, codeHash, invoice, keys }) : undefined),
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
          The sample uses normal mode, so anyone with the deposit address can look up where it paid. Confidential mode needs a partner key from NEAR Intents. The SDK lives in <code>sdk/</code> and runs on viem. <a href="https://github.com/phoenix-2203/JAUNT/tree/main/sdk">Read the source</a>.
        </p>
      </section>

      <section className="card" aria-live="polite">
        <p className="eyebrow">Live preview · BNB testnet</p>
        <h2>Try it on a test invoice</h2>
        <label className="field">
          <span>Test pay link</span>
          <input value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoComplete="off" />
          <small>Paste any testnet pay link from Jaunt. This one was just made here, with no transaction.</small>
        </label>
        {(err ?? (text ? problem : undefined)) && <p className="notice warn">{err ?? problem}</p>}
        <dl className="rows">
          <div>
            <dt>Invoice</dt>
            <dd>{invoice ? `${formatUnits(invoice.amount, c.tokenDecimals)} ${c.tokenSymbol} to ${short(invoice.payee)}${invoice.paid ? " · paid" : ""}` : empty}</dd>
          </div>
          <div>
            <dt>Pay code</dt>
            <dd className="mono">{keys ? `${keys.code.slice(0, 18)}…` : "…"}</dd>
          </div>
          <div>
            <dt>Jaunt address</dt>
            <dd className="mono">{plan ? plan.vault : empty}</dd>
          </div>
          <div>
            <dt>Must receive</dt>
            <dd>{plan ? `${formatUnits(plan.fundAmount, c.tokenDecimals)} ${c.tokenSymbol} (invoice + 0.02 tip at most)` : empty}</dd>
          </div>
        </dl>
        {body && (
          <>
            <p className="small muted" style={{ marginTop: "var(--space-16)" }}>
              Quote request for NEAR Intents 1Click, in normal mode:
            </p>
            <pre className="code" aria-label="Quote request" tabIndex={0}>{JSON.stringify(body, null, 2)}</pre>
          </>
        )}
        <div className="pair" style={{ marginTop: "var(--space-16)" }}>
          <button className="btn" onClick={() => setKeys(newPayKeys())}>
            New pay code
          </button>
          {invoice && !invoice.paid && (
            <a className="btn primary" href={`/pay/bsc-testnet/${ref}`}>
              Pay this invoice <Arrow />
            </a>
          )}
        </div>
      </section>
    </div>
  );
}
