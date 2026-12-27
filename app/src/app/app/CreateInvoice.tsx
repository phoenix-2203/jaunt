"use client";

import { useEffect, useRef, useState } from "react";
import { isAddress, parseEventLogs, parseUnits, type Address } from "viem";
import QRCode from "qrcode";
import { encodeLinkRef, invoiceBookAbi, linkMemo, newLinkSecret } from "@jaunt/sdk";
import { CHAINS, isDeployed, type JauntChain } from "@/lib/chains";
import { invoiceName, memoHash, payPath, publicClient } from "@/lib/invoice";
import { connect, hasWallet } from "@/lib/wallet";
import { short } from "@/lib/format";
import { MyInvoices, saveInvoice } from "./MyInvoices";

type Made = { chain: JauntChain; id: string; note: string; secret?: string; /** Only invoices stored on chain when they're made have one. */ hash?: string };

const TEST_LINK = "This is a test link. Your client can't pay you real money with it.";

/** `links`: on which networks an invoice is just a link, with no transaction. */
export function CreateInvoice({ links }: { links: Record<56 | 97, boolean> }) {
  const mainnet = CHAINS[56];
  const testnet = CHAINS[97];
  // Nothing is picked for them: a test link sent to a real client can't be paid.
  const [picked, setPicked] = useState<56 | 97>();
  const chainId = picked ?? 97;
  const c = CHAINS[chainId];
  const link = links[chainId];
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
  const payeeAddr = (payee.trim() || (link ? "" : account)) as Address | undefined;

  function done(m: Made) {
    saveInvoice({ chainId: m.chain.id, id: m.id, note: m.note, secret: m.secret, createdAt: Date.now() });
    setMade(m);
  }

  async function onConnect() {
    setError("");
    try {
      const { account } = await connect(c);
      setAccount(account);
      if (link) setPayee(account);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function create() {
    if (!isDeployed(c)) return setError(`Jaunt isn't deployed on ${c.label} yet.`);
    if (!amountOk) return setError(`Enter an amount from ${min} to 100,000 with at most 2 decimals.`);
    if (!payeeAddr) return setError(link ? "Enter the BNB Chain address where you want to be paid." : "Enter the BNB Chain address that gets paid, or connect a wallet.");
    if (!isAddress(payeeAddr)) return setError("That isn't a BNB Chain address. Copy it again from your wallet.");
    if ([c.token, c.factory, c.book, c.linkBook, `0x${"0".repeat(40)}`].some((a) => a?.toLowerCase() === payeeAddr.toLowerCase()))
      return setError("That's a contract, not your wallet. Copy your own address from your wallet.");
    const expiry = BigInt(Math.floor(Date.now() / 1000) + Number(days) * 86_400);
    setError("");
    if (link && c.linkBook) {
      const secret = newLinkSecret();
      const id = encodeLinkRef(BigInt(c.id), c.linkBook, { token: c.token, payee: payeeAddr, amount: parseUnits(amount, c.tokenDecimals), expiry, memo: linkMemo(secret, note) });
      return done({ chain: c, id, note: note.trim(), secret: secret.slice(2) });
    }
    setBusy("create");
    try {
      const { wallet, account } = await connect(c);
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
      done({ chain: c, id: ev.args.id.toString(), hash, note: note.trim() });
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
      done({ chain: testnet, id: String(b.id), hash: b.hash, secret: b.secret, note: note.trim() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (made) return <Made made={made} onAgain={() => setMade(undefined)} />;

  return (
    <div className="stack">
      <p className="muted">Make a link and send it to your client. They pay in ZEC, and you receive USDT.</p>
      {picked !== 56 && (
        <section className="card">
          <h2>Just looking? Try the demo</h2>
          <p>It makes an invoice from a demo merchant on BNB testnet. You need no wallet and no money.</p>
          <button className="btn" disabled={Boolean(busy)} onClick={demo}>
            {busy === "demo" ? "Creating…" : "Create a demo invoice"}
          </button>
        </section>
      )}
      <section className="card">
        <h2 id="kind">Real money, or a test?</h2>
        <div className="kinds" role="radiogroup" aria-labelledby="kind">
          {[mainnet, testnet].map((n) => (
            <button key={n.id} role="radio" aria-checked={picked === n.id} className="kind" onClick={() => (setPicked(n.id), setError(""))}>
              <strong>{n.live ? "Real money" : "Test only"}</strong>
              <span>{n.live ? "Your client pays, and you get real USDT." : "Pretend money. Nobody can pay you with it."}</span>
              <small>
                {n.label}
                {!isDeployed(n) && " (not deployed yet)"}
              </small>
            </button>
          ))}
        </div>
        {picked && (
          <>
            {c.live ? <p className="notice warn">This link asks for real USDT. Jaunt isn't audited: use small amounts.</p> : <p className="notice warn">{TEST_LINK}</p>}

            <label className="field">
              <span>Amount ({c.tokenSymbol})</span>
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
            </label>
            <label className="field">
              <span>{link ? "Your BNB Chain address" : "Paid to"}</span>
              <input value={payee} onChange={(e) => setPayee(e.target.value)} placeholder={(!link && account) || "0x… your BNB Chain address"} spellCheck={false} autoComplete="off" />
              <small>{link ? "The USDT is sent here." : "Leave empty to use your connected wallet."}</small>
            </label>
            <label className="field">
              <span>Note for the payer</span>
              <input value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} placeholder="Logo design, invoice 2026-118" />
              <small>Only people with the link can read it.</small>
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

            <div className="inline">
              <button className="btn primary" disabled={Boolean(busy)} onClick={create}>
                {busy === "create" ? "Waiting for the wallet…" : link ? "Get my link" : "Create invoice"}
              </button>
              {!account && walletFound && (
                <button className="btn" onClick={onConnect}>
                  {link ? "Use my wallet's address" : "Connect wallet"}
                </button>
              )}
              {account && !link && <span className="tag">Connected {short(account)}</span>}
            </div>
            <p className="muted small">
              {link ? "No wallet to connect, nothing to sign, no gas." : "Creating an invoice is one transaction from your wallet. Gas on BNB Chain is about a cent or less."}
            </p>
          </>
        )}
      </section>

      {error && <p className="notice danger">{error}</p>}
      <MyInvoices />
    </div>
  );
}

function Made({ made, onAgain }: { made: Made; onAgain: () => void }) {
  const path = payPath(made.chain.key, made.id, made.note, made.secret);
  const [url, setUrl] = useState(path);
  const [svg, setSvg] = useState("");
  const [copied, setCopied] = useState(false);
  // The form was longer than this, so without this the top of it, with the test warning, would be out of sight on a phone.
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    top.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const full = `${window.location.origin}${path}`;
    setUrl(full);
    QRCode.toString(full, { type: "svg", margin: 1 })
      .then(setSvg)
      .catch(() => setSvg(""));
  }, [path]);
  return (
    <section className="card stack">
      <h2 ref={top} tabIndex={-1} style={{ outline: "none" }}>
        {made.chain.live ? "Invoice" : "Test invoice"} {invoiceName(made.id)} is ready
      </h2>
      {made.chain.live ? (
        <p>Send this link to your client. They pay in ZEC, and {made.chain.tokenSymbol} arrives at your address.</p>
      ) : (
        <p className="notice warn">
          <strong>{TEST_LINK}</strong> Open the pay page to try it yourself with pretend money.
        </p>
      )}
      <div className="quote">
        <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} aria-label="Pay link QR" />
        <div className="stack">
          <p className="code mono" aria-label="Pay link">
            {url}
          </p>
          <div className="inline">
            <button className="btn primary" onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}>
              {copied ? "Copied" : "Copy link"}
            </button>
            <a className="btn" href={path}>
              Open pay page
            </a>
            {made.hash && (
              <a className="btn" href={`${made.chain.explorer}/tx/${made.hash}`} target="_blank" rel="noreferrer">
                View transaction
              </a>
            )}
          </div>
          {!made.hash && <p className="muted small">It's saved in this browser, under Your invoices.</p>}
        </div>
      </div>
      <button className="btn ghost" onClick={onAgain}>
        Create another
      </button>
    </section>
  );
}
