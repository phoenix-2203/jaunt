"use client";

import { useEffect, useState } from "react";
import { isAddress, parseEventLogs, parseUnits, type Address } from "viem";
import QRCode from "qrcode";
import { invoiceBookAbi } from "@jaunt/sdk";
import { CHAINS, isDeployed, type JauntChain } from "@/lib/chains";
import { memoHash, publicClient } from "@/lib/invoice";
import { connect, hasWallet } from "@/lib/wallet";
import { short } from "@/lib/format";
import { MyInvoices, saveInvoice } from "./MyInvoices";

type Made = { chain: JauntChain; id: bigint; hash: string; note: string };

export function CreateInvoice() {
  const mainnet = CHAINS[56];
  const testnet = CHAINS[97];
  // Testnet first, so anyone can try the whole flow with no wallet and no money.
  const [chainId, setChainId] = useState<56 | 97>(97);
  const c = CHAINS[chainId];
  const [amount, setAmount] = useState("25");
  const [note, setNote] = useState("");
  const [days, setDays] = useState("3");
  const [payee, setPayee] = useState("");
  const [account, setAccount] = useState<Address>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [made, setMade] = useState<Made>();
  // Checked after mount: the server can't see the browser's wallet, and rendering differently would break hydration.
  const [walletFound, setWalletFound] = useState(false);
  useEffect(() => setWalletFound(hasWallet()), []);

  // NEAR Intents won't deliver less than about 1.05 USDT, or swap back less than about 1.08.
  const min = c.live ? 1.5 : 1;
  const amountOk = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) >= min && Number(amount) <= 100_000;
  const payeeAddr = (payee.trim() || account) as Address | undefined;

  async function onConnect() {
    setError("");
    try {
      const { account } = await connect(c);
      setAccount(account);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function create() {
    if (!isDeployed(c)) return setError(`Jaunt isn't deployed on ${c.label} yet.`);
    if (!amountOk) return setError(`Enter an amount from ${min} to 100,000 with at most 2 decimals.`);
    if (!payeeAddr || !isAddress(payeeAddr)) return setError("Enter the BNB Chain address that gets paid, or connect a wallet.");
    setBusy("create");
    setError("");
    try {
      const { wallet, account } = await connect(c);
      const expiry = BigInt(Math.floor(Date.now() / 1000) + Number(days) * 86_400);
      const hash = await wallet.writeContract({
        chain: c.chain,
        account,
        address: c.book,
        abi: invoiceBookAbi,
        functionName: "create",
        args: [c.token, parseUnits(amount, c.tokenDecimals), payeeAddr, expiry, memoHash(note)],
      });
      const receipt = await publicClient(c).waitForTransactionReceipt({ hash, timeout: 120_000 });
      const [ev] = parseEventLogs({ abi: invoiceBookAbi, eventName: "InvoiceCreated", logs: receipt.logs });
      if (!ev) throw new Error("The transaction didn't create an invoice.");
      setMade({ chain: c, id: ev.args.id, hash, note: note.trim() });
      saveInvoice({ chainId: c.id, id: ev.args.id.toString(), note: note.trim(), createdAt: Date.now() });
    } catch (e) {
      setError((e as Error).message.split("\n")[0]);
    } finally {
      setBusy("");
    }
  }

  async function demo() {
    setBusy("demo");
    setError("");
    try {
      const r = await fetch("/api/demo-invoice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount, note }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Couldn't create the demo invoice.");
      setMade({ chain: testnet, id: BigInt(b.id), hash: b.hash, note: note.trim() });
      saveInvoice({ chainId: 97, id: String(b.id), note: note.trim(), createdAt: Date.now() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (made) return <Made made={made} onAgain={() => setMade(undefined)} />;

  return (
    <div className="stack">
      {!c.live && (
        <section className="card">
          <h2>No wallet? Try the testnet demo</h2>
          <p>Jaunt's demo merchant creates the invoice for you on BNB testnet, so you can walk the whole payer flow with no wallet and no money.</p>
          <button className="btn" disabled={Boolean(busy)} onClick={demo}>
            {busy === "demo" ? "Creating on testnet…" : "Create a demo invoice"}
          </button>
        </section>
      )}
      <section className="card">
        <div className="inline" role="radiogroup" aria-label="Network">
          {[mainnet, testnet].map((n) => (
            <button key={n.id} role="radio" aria-checked={chainId === n.id} className={chainId === n.id ? "btn primary" : "btn"} onClick={() => setChainId(n.id)}>
              {n.label}
              {!isDeployed(n) && " (not deployed yet)"}
            </button>
          ))}
        </div>
        {c.live && <p className="notice warn">This invoice is for real USDT on BNB Smart Chain. Jaunt isn't audited: use small amounts.</p>}
        {!c.live && <p className="notice warn">Testnet invoices are paid with valueless test USDT through the simulator.</p>}

        <label className="field">
          <span>Amount ({c.tokenSymbol})</span>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
        </label>
        <label className="field">
          <span>Note for the payer</span>
          <input value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} placeholder="Logo design, invoice 2026-118" />
          <small>Only its hash goes on chain. The note travels in the link (never sent to a server), and the pay page checks it matches.</small>
        </label>
        <label className="field">
          <span>Due in</span>
          <select value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="1">1 day</option>
            <option value="3">3 days</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
          </select>
        </label>
        <label className="field">
          <span>Paid to</span>
          <input value={payee} onChange={(e) => setPayee(e.target.value)} placeholder={account ?? "0x… your BNB Chain address"} />
          <small>Leave empty to use your connected wallet.</small>
        </label>

        <div className="inline">
          {!account && walletFound && (
            <button className="btn" onClick={onConnect}>
              Connect wallet
            </button>
          )}
          {account && <span className="tag">Connected {short(account)}</span>}
          <button className="btn primary" disabled={Boolean(busy)} onClick={create}>
            {busy === "create" ? "Waiting for the wallet…" : "Create invoice"}
          </button>
        </div>
        <p className="muted small">Creating an invoice is one transaction from your wallet. Gas on BNB Chain is a fraction of a cent.</p>
      </section>

      {error && <p className="notice danger">{error}</p>}
      <MyInvoices />
    </div>
  );
}

function Made({ made, onAgain }: { made: Made; onAgain: () => void }) {
    // The note rides after "#", which browsers never send to a server, so it stays out of logs.
  const path = `/pay/${made.chain.key}/${made.id}${made.note ? `#n=${encodeURIComponent(made.note)}` : ""}`;
  const [url, setUrl] = useState(path);
  const [svg, setSvg] = useState("");
  useEffect(() => {
    const full = `${window.location.origin}${path}`;
    setUrl(full);
    QRCode.toString(full, { type: "svg", margin: 1 }).then(setSvg).catch(() => setSvg(""));
  }, [path]);
  return (
    <section className="card stack">
      <h2>Invoice #{made.id.toString()} is live</h2>
      <p>Send this link to the payer. They pay from shielded ZEC; you receive {made.chain.tokenSymbol} on {made.chain.label}.</p>
      <div className="quote">
        <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} aria-label="Pay link QR" />
        <div className="stack">
          <p className="code mono">{url}</p>
          <div className="inline">
            <button className="btn" onClick={() => navigator.clipboard?.writeText(url)}>
              Copy link
            </button>
            <a className="btn primary" href={path}>
              Open pay page
            </a>
            <a className="btn" href={`${made.chain.explorer}/tx/${made.hash}`} target="_blank" rel="noreferrer">
              View transaction
            </a>
          </div>
        </div>
      </div>
      <button className="btn ghost" onClick={onAgain}>
        Create another
      </button>
    </section>
  );
}
