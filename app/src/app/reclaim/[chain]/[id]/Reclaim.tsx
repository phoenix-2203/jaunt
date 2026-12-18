"use client";

import { useEffect, useMemo, useState } from "react";
import { hashAction, jauntFactoryViewAbi, reclaimInnerHash, transferAction } from "@jaunt/sdk";
import { isAddress, keccak256, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CHAINS, isDeployed } from "@/lib/chains";
import { erc20Abi, planInvoicePayment, publicClient, readInvoice, vaultCodeHash, type Invoice } from "@/lib/invoice";
import { fmtAmount, short } from "@/lib/format";
import { usePayCode } from "@/components/usePayCode";
import { PayCodeInput } from "@/components/PayCodeInput";

const RELAY_TIP = 20_000_000_000_000_000n; // 0.02, the same cap as an execution tip

export function Reclaim({ chainId, invoiceId }: { chainId: 56 | 97; invoiceId: string }) {
  const c = CHAINS[chainId];
  const { keys, error, enterCode } = usePayCode(chainId, invoiceId);
  const [invoice, setInvoice] = useState<Invoice>();
  const [codeHash, setCodeHash] = useState<Hex>();
  const [balance, setBalance] = useState<bigint>();
  const [nonce, setNonce] = useState<bigint>();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ hash?: string; error?: string }>();

  useEffect(() => {
    if (!isDeployed(c)) return;
    Promise.all([readInvoice(c, c.book, BigInt(invoiceId)), vaultCodeHash(c, c.factory)])
      .then(([i, h]) => (setInvoice(i), setCodeHash(h)))
      .catch(() => undefined);
  }, [c, invoiceId]);

  const plan = useMemo(
    () => (invoice && codeHash && keys && isDeployed(c) ? planInvoicePayment({ factory: c.factory, codeHash, book: c.book, invoice, keys }) : undefined),
    [invoice, codeHash, keys, c],
  );

  useEffect(() => {
    if (!plan || !invoice || !isDeployed(c)) return;
    const pc = publicClient(c);
    pc.readContract({ address: invoice.token, abi: erc20Abi, functionName: "balanceOf", args: [plan.vault] }).then(setBalance).catch(() => undefined);
    pc.readContract({ address: c.factory, abi: jauntFactoryViewAbi, functionName: "reclaimNonce", args: [plan.vault] }).then(setNonce).catch(() => undefined);
  }, [plan, invoice, c, result]);

  if (!isDeployed(c)) return <p className="notice danger">Jaunt isn't deployed on {c.label} yet.</p>;
  if (!keys) return <PayCodeInput onCode={enterCode} error={error} />;
  if (!invoice || !plan || balance === undefined || nonce === undefined) return <p className="muted">Reading your Jaunt address…</p>;

  const canRelay = Boolean(c.executorUrl) && balance > RELAY_TIP;

  async function reclaim() {
    if (!keys || !plan || !invoice || !isDeployed(c) || balance === undefined || nonce === undefined) return;
    if (!isAddress(to)) return setResult({ error: "Enter a BNB Chain address you control." });
    setBusy(true);
    setResult(undefined);
    try {
      const next = transferAction({
        token: invoice.token,
        to: to as Address,
        amount: balance - RELAY_TIP,
        maxTip: RELAY_TIP,
        ref: keccak256(stringToHex(`jaunt reclaim ${plan.vault} ${nonce}`)),
        expiry: BigInt(Math.floor(Date.now() / 1000) + 3600),
      });
      const sig = await privateKeyToAccount(keys.reclaimPrivateKey).signMessage({
        message: { raw: reclaimInnerHash(BigInt(c.id), c.factory, plan.vault, nonce, hashAction(next)) },
      });
      const r = await fetch(`${c.executorUrl}/reclaim`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: plan.action, reclaimKey: keys.reclaimKey, next, sig }, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "The relay refused the reclaim.");
      setResult({ hash: b.hash });
    } catch (e) {
      setResult({ error: (e as Error).message.split("\n")[0] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <p className="eyebrow">Reclaim · invoice #{invoiceId} on {c.label}</p>
        <dl className="rows">
          <div>
            <dt>Jaunt address</dt>
            <dd className="mono">
              <a href={`${c.explorer}/address/${plan.vault}`} target="_blank" rel="noreferrer">{short(plan.vault, 10)}</a>
            </dd>
          </div>
          <div>
            <dt>Holds</dt>
            <dd>{fmtAmount(balance, c.tokenDecimals)} {c.tokenSymbol}</dd>
          </div>
          <div>
            <dt>Invoice</dt>
            <dd>{invoice.paid ? "Paid" : "Not paid"}</dd>
          </div>
        </dl>
      </section>

      {balance === 0n ? (
        <p className="notice">There's nothing to reclaim at this address.</p>
      ) : (
        <section className="card">
          <h2>Send it back to you</h2>
          <p>
            Your pay code signs a new instruction for this address: send what it holds to an address you choose. A relay submits it and keeps 0.02 {c.tokenSymbol} for gas, so you need no BNB.
          </p>
          <label className="field">
            <span>Your BNB Chain address</span>
            <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x…" spellCheck={false} />
            <small>
              You'll receive {fmtAmount(balance > RELAY_TIP ? balance - RELAY_TIP : 0n, c.tokenDecimals)} {c.tokenSymbol}. Swapping back to ZEC isn't offered today: NEAR Intents isn't quoting swaps that start on BNB Chain.
            </small>
          </label>
          <button className="btn primary" disabled={busy || !canRelay} onClick={reclaim}>
            {busy ? "Signing and relaying…" : "Reclaim"}
          </button>
          {!canRelay && <p className="muted small">{c.executorUrl ? "The balance is too small to cover the relay." : "No relay is configured for this network."}</p>}
          {result?.hash && (
            <p className="notice">
              Sent back.{" "}
              <a href={`${c.explorer}/tx/${result.hash}`} target="_blank" rel="noreferrer" className="mono">{short(result.hash, 10)}</a>
            </p>
          )}
          {result?.error && <p className="notice danger">{result.error}</p>}
        </section>
      )}
    </div>
  );
}
