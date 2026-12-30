"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Address, Hex } from "viem";
import QRCode from "qrcode";
import { getNoirWallet } from "@noir-wallet/sdk";
import { assertQuote, jauntFactoryViewAbi, newPayKeys, ONE_CLICK_ASSETS, payKeysFromCode, receiptFor, refundWalletFromCode, zip321Uri, type FallbackRule, type OneClickQuote, type OneClickQuoteResponse, type PayKeys } from "@jaunt/sdk";
import { CHAINS, isDeployed } from "@/lib/chains";
import { erc20Abi, invoiceName, noteMatches, payPath, planInvoicePayment, publicClient, readInvoice, RELAY_TIP, vaultCodeHash, whyUnread, type Invoice, type PayPlan } from "@/lib/invoice";
import { fmtAmount, fmtDate, fmtDuration, short } from "@/lib/format";
import { browserStores, codeThatPaid, keepCode, keptCodes, setTabCode, tabCode, type KeptCode } from "@/lib/codestore";
import { paidBefore, rememberPayee } from "@/lib/payees";
import { NoConfidentialQuote, setNormalMode, swapStatus, useConfidential, wantsConfidential } from "@/lib/swap";
import { CodePicker } from "@/components/CodePicker";
import { PaidRows } from "@/components/PaidRows";
import { RescueDemo } from "./RescueDemo";

type Quote = { vault: Address; fundAmount: string; quote: OneClickQuote; deadline: string; refundTo?: string; confidential?: boolean };
type Track = { swap?: string; vaultBalance?: bigint; closed?: boolean; paid?: boolean; receipt?: Hex; checkedAt?: number };

export function PayFlow({ chainId, invoiceId, newCodeRule }: { chainId: 56 | 97; invoiceId: string; newCodeRule: FallbackRule }) {
  const c = CHAINS[chainId];
  const [note, setNote] = useState("");
  const [secret, setSecret] = useState("");
  useEffect(() => {
    // Note is in the fragment (#n=…); older links used ?n=.
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const h = hash.get("n");
    setSecret(hash.get("k") ?? "");
    const q = new URLSearchParams(window.location.search).get("n");
    setNote((h ?? q ?? "").slice(0, 140));
  }, []);
  const [invoice, setInvoice] = useState<Invoice>();
  const [codeHash, setCodeHash] = useState<Hex>();
  const [error, setError] = useState("");
  const [keys, setKeys] = useState<PayKeys>();
  const [saved, setSaved] = useState(false);
  const [remember, setRemember] = useState(true);
  const [restoreInput, setRestoreInput] = useState("");
  const [refundTo, setRefundTo] = useState("");
  const [quote, setQuote] = useState<Quote>();
  const confidential = useConfidential();
  const [offerNormal, setOfferNormal] = useState(false);
  const [busy, setBusy] = useState("");
  const [sim, setSim] = useState<{ hash: string | null }>();
  const [track, setTrack] = useState<Track>({});
  const [registered, setRegistered] = useState<"no" | "yes" | "skipped">("no");
  const [noirFound, setNoirFound] = useState(false);
  const [noirTx, setNoirTx] = useState("");
  useEffect(() => {
    // The extension injects itself after load; check a few times.
    let n = 0;
    const t = setInterval(() => {
      if (getNoirWallet()) {
        setNoirFound(true);
        clearInterval(t);
      } else if (++n > 10) clearInterval(t);
    }, 300);
    return () => clearInterval(t);
  }, []);

  // Load the invoice and the factory's vault code hash.
  useEffect(() => {
    if (!isDeployed(c)) return setError(`Jaunt isn't deployed on ${c.label} yet.`);
    const factory = c.factory;
    let live = true;
    let again: ReturnType<typeof setTimeout>;
    const load = () =>
      Promise.all([readInvoice(c, invoiceId), vaultCodeHash(c, factory)])
        .then(([inv, h]) => live && (setInvoice(inv), setCodeHash(h), setError("")))
        .catch((e) => {
          if (!live) return;
          const why = whyUnread(e);
          if (why === "damaged") return setError("This link is incomplete or damaged. Ask the person who sent it for a new one. Don't send anything.");
          if (why === "missing") return setError("This invoice doesn't exist on chain.");
          setError(`${c.label} isn't answering right now. Your link is fine, and this page keeps trying. Don't send anything until the invoice shows.`);
          again = setTimeout(load, 5000);
        });
    void load();
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [c, invoiceId]);

  // The pay codes kept on this device for this invoice: one entry each, so windows never overwrite one another.
  const [codes, setCodes] = useState<KeptCode[]>([]);
  useEffect(() => {
    const load = () => setCodes(keptCodes(chainId, invoiceId, browserStores()));
    load();
    window.addEventListener("storage", load);
    return () => window.removeEventListener("storage", load);
  }, [chainId, invoiceId]);
  const payable = codes.filter((k) => !k.demo);
  const paidWith = invoice && codeThatPaid(codes, track.receipt ?? invoice.receipt, (k) => receiptFor(invoice.id, k.receiptKey));

  // Pick up where this browser left off: this tab's own code, else the one that paid, else one already sent from, else the newest.
  const restored = useRef(false);
  useEffect(() => {
    if (!invoice || restored.current) return;
    restored.current = true;
    const stores = browserStores();
    const kept = keptCodes(chainId, invoiceId, stores).filter((k) => !k.demo);
    const tab = tabCode(chainId, invoiceId, stores);
    const use =
      kept.find((k) => k.id === tab) ??
      (invoice.paid ? codeThatPaid(kept, invoice.receipt, (k) => receiptFor(invoice.id, k.receiptKey)) : undefined) ??
      kept.find((k) => k.quote?.noirTx) ??
      kept[0];
    if (!use) return;
    setTabCode(chainId, invoiceId, stores, use.id);
    setKeys(use.keys);
    setSaved(true);
  }, [invoice, chainId, invoiceId]);

  const plan: PayPlan | undefined = useMemo(() => {
    if (!invoice || !codeHash || !keys || !isDeployed(c)) return undefined;
    return planInvoicePayment({ factory: c.factory, codeHash, invoice, keys });
  }, [invoice, codeHash, keys, c]);

  // A quote you may already have paid: show it again rather than issue a new deposit address. Only ever for this code's own address.
  useEffect(() => {
    if (!plan || !keys || !saved || quote) return;
    const q = keptCodes(chainId, invoiceId, browserStores()).find((k) => k.code === keys.code)?.quote as (Quote & { noirTx?: string }) | undefined;
    if (!q || q.vault.toLowerCase() !== plan.vault.toLowerCase() || !(new Date(q.deadline).getTime() > Date.now() - 6 * 3600_000)) return;
    setQuote(q);
    if (q.noirTx) setNoirTx(q.noirTx);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per code, when its address is known
  }, [plan, saved]);
  useEffect(() => {
    if (!quote || !plan || !keys || quote.vault.toLowerCase() !== plan.vault.toLowerCase()) return;
    keepCode(chainId, invoiceId, browserStores(), keys.code, { quote: { ...quote, noirTx: noirTx || undefined } });
  }, [quote, noirTx, plan, keys, chainId, invoiceId]);

  const noteOk = note ? invoice && noteMatches(invoice, note, secret) : undefined;
  const now = Math.floor(Date.now() / 1000);
  const expired = invoice ? Number(invoice.expiry) <= now : false;

  /** From here on the payer is using this code. Kept for this tab even when not remembered, so a refresh can't create a second payment address. */
  function keepAndUse(k: PayKeys, keep?: boolean) {
    const stores = browserStores();
    setTabCode(chainId, invoiceId, stores, keepCode(chainId, invoiceId, stores, k.code, { remember: keep }));
    setCodes(keptCodes(chainId, invoiceId, stores));
    setKeys(k);
    setSaved(true);
  }

  /** Another window may have made a code since this page opened. Making a second one means paying twice, so ask. */
  const [askSecond, setAskSecond] = useState(false);
  function makeCode() {
    const kept = keptCodes(chainId, invoiceId, browserStores());
    setCodes(kept);
    if (kept.some((k) => !k.demo) && !askSecond) return setAskSecond(true);
    setKeys(newPayKeys(newCodeRule));
  }

  function switchTo(id: string) {
    setTabCode(chainId, invoiceId, browserStores(), id);
    window.location.reload();
  }

  function restore() {
    try {
      keepAndUse(payKeysFromCode(restoreInput));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Tell the executor about this vault (through the app, so it never sees the payer's IP).
  const [registerError, setRegisterError] = useState("");
  const [registerTry, setRegisterTry] = useState(0);
  useEffect(() => {
    if (!plan || !keys || !saved || expired || registered !== "no") return;
    if (!c.executorUrl) return setRegistered("skipped");
    fetch("/api/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chainId, action: plan.action, reclaimKey: keys.reclaimKey, vault: plan.vault }, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    })
      .then(async (r) => {
        if (r.ok) return setRegistered("yes");
        const b = await r.json().catch(() => ({}));
        setRegisterError(registerProblem(b.error));
        setRegistered("skipped");
      })
      .catch(() => {
        setRegisterError("Jaunt didn't answer just now, so don't send any money yet.");
        setRegistered("skipped");
      });
  }, [plan, keys, saved, expired, registered, registerTry, c.executorUrl, chainId]);

  /**
   * 1Click publishes a swap's refund address, so by default it is a one-time address made from the pay
   * code, never the payer's own: nothing then ties this payment to their others.
   */
  async function fetchQuote(): Promise<Quote> {
    if (!keys || !plan) throw new Error("No pay code yet.");
    const refund = refundTo.trim() || (await refundWalletFromCode(keys.code)).address;
    const confidential = wantsConfidential();
    const r = await fetch("/api/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invoiceId, reclaimKey: keys.reclaimKey, receiptKey: keys.receiptKey, rule: keys.rule, refundTo: refund, confidential: String(confidential) }),
    });
    const b = await r.json();
    if (b.code === "not-confidential") throw new NoConfidentialQuote(b.error);
    if (!r.ok) throw new Error(b.error ?? "Quote failed.");
    // Never trust the server's vault: it must equal the one computed here from the pay code.
    if (String(b.vault).toLowerCase() !== plan.vault.toLowerCase()) throw new Error("The quote points at a different address. Not showing it.");
    if (b.fundAmount !== plan.fundAmount.toString()) throw new Error("The quote is for a different amount. Not showing it.");
    // Nor its deposit address: 1Click must have signed this exact quote.
    const signed = b.signed as OneClickQuoteResponse;
    assertQuote(signed, {
      swapType: "EXACT_OUTPUT",
      originAsset: ONE_CLICK_ASSETS.ZEC,
      destinationAsset: ONE_CLICK_ASSETS.BSC_USDT,
      amount: plan.fundAmount.toString(),
      recipient: plan.vault,
      recipientType: "DESTINATION_CHAIN",
      refundTo: refund,
      refundType: "ORIGIN_CHAIN",
      slippageTolerance: 100,
      // 1Click's word: its signature doesn't cover this field.
      ...(confidential && { confidentiality: "advanced" }),
    });
    return { vault: plan.vault, fundAmount: b.fundAmount, quote: signed.quote, deadline: signed.quoteRequest.deadline as string, refundTo: refund, confidential };
  }

  /** Without a confidential quote, the payer chooses: try again, or pay the normal way knowing what it shows. */
  function quoteFailed(e: Error, fallback = "") {
    if (e instanceof NoConfidentialQuote) setOfferNormal(true);
    else setError(e.message.split("\n")[0] || fallback);
  }

  async function getQuote() {
    setBusy("quote");
    setOfferNormal(false);
    setError("");
    try {
      setQuote(await fetchQuote());
    } catch (e) {
      quoteFailed(e as Error);
    } finally {
      setBusy("");
    }
  }

  /** One click: Noir connects and sends the exact ZEC. Its own addresses are never passed on. */
  async function payWithNoir() {
    const noir = getNoirWallet();
    if (!noir) return setError("Noir Wallet isn't available in this browser.");
    setBusy("noir");
    setOfferNormal(false);
    setError("");
    try {
      await noir.zcash.connect();
      // A quote close to its deadline could be refunded instead of swapped: get a new one.
      const fresh = quote && Boolean(quote.confidential) === wantsConfidential() && new Date(quote.deadline).getTime() > Date.now() + 20 * 60_000;
      const q = fresh ? quote : await fetchQuote();
      setQuote(q);
      const txid = await noir.zcash.sendTransaction({ to: q.quote.depositAddress, amount: q.quote.amountInFormatted, fundingSource: "shielded" });
      setNoirTx(txid);
      void fetch("/api/deposit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ depositAddress: q.quote.depositAddress, txHash: txid }),
      }).catch(() => undefined);
    } catch (e) {
      quoteFailed(e as Error, "Noir didn't send the payment.");
    } finally {
      setBusy("");
    }
  }

  async function simulate() {
    if (!keys) return;
    setBusy("sim");
    setError("");
    try {
      const r = await fetch("/api/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ invoiceId, reclaimKey: keys.reclaimKey, receiptKey: keys.receiptKey, rule: keys.rule }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Simulator failed.");
      setSim({ hash: b.hash });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  // Poll 1Click and the chain until the invoice is paid.
  const poll = useCallback(async () => {
    if (!plan || !invoice || !isDeployed(c)) return;
    const pc = publicClient(c);
    const [bal, closed, inv, swap] = await Promise.all([
      pc.readContract({ address: invoice.token, abi: erc20Abi, functionName: "balanceOf", args: [plan.vault] }).catch(() => undefined),
      pc.readContract({ address: c.factory, abi: jauntFactoryViewAbi, functionName: "closed", args: [plan.vault] }).catch(() => undefined),
      readInvoice(c, invoiceId).catch(() => undefined),
      quote
        ? swapStatus(quote.quote.depositAddress, quote.refundTo)
            .then((b) => b?.status)
            .catch(() => undefined)
        : Promise.resolve(undefined),
    ]);
    setTrack((t) => ({ swap: swap ?? t.swap, vaultBalance: bal ?? t.vaultBalance, closed: closed ?? t.closed, paid: inv?.paid ?? t.paid, receipt: inv?.receipt ?? t.receipt, checkedAt: Date.now() }));
  }, [plan, invoice, c, quote]);

  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => {
    if (!plan || !saved) return;
    void poll();
    timer.current = setInterval(() => void poll(), 6000);
    return () => clearInterval(timer.current);
  }, [plan, saved, poll]);
  // Until this window has a pay code in use, nothing above is watching: look now and then, so a page left open turns to Paid by itself.
  const waiting = Boolean(invoice && !invoice.paid && !(plan && saved));
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    const t = setInterval(() => {
      readInvoice(c, invoiceId).then(
        (inv) => live && inv.paid && setInvoice(inv),
        () => undefined,
      );
    }, 6000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [waiting, c, invoiceId]);
  // The receipt on chain says whose payment settled the invoice: this pay code's, or somebody else's.
  const isPaid = Boolean(track.paid || invoice?.paid);
  const receiptOnChain = track.receipt ?? invoice?.receipt;
  const paidByMe = isPaid && Boolean(plan) && receiptOnChain?.toLowerCase() === plan!.action.ref.toLowerCase();
  const duplicate = isPaid && Boolean(plan) && !paidByMe;
  // Stop polling once it's paid, after one last look: anything still there then is money the invoice didn't need.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!paidByMe) return;
    clearInterval(timer.current);
    const t = setTimeout(() => void poll().then(() => setSettled(true)), 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it turns paid
  }, [paidByMe]);
  // Known only to this browser, and only when the payer keeps the code here too.
  const [before, setBefore] = useState(false);
  const [copiedPayee, setCopiedPayee] = useState(false);
  useEffect(() => {
    if (invoice) setBefore(paidBefore(chainId, invoice.payee));
  }, [invoice, chainId]);
  useEffect(() => {
    if (paidByMe && invoice && keys && keptCodes(chainId, invoiceId, { local: browserStores().local }).some((k) => k.code === keys.code)) rememberPayee(chainId, invoice.payee);
  }, [paidByMe, invoice, keys, chainId, invoiceId]);
  const held = track.vaultBalance ?? 0n;
  const surplus = paidByMe && settled && held > RELAY_TIP ? held : 0n;
  const tooLittle = Boolean(invoice) && !isPaid && !expired && held > 0n && held < invoice!.amount + RELAY_TIP / 2n;

  if (error && !invoice) return <p className="notice danger">{error}</p>;
  if (!invoice) return <p className="muted">Reading the invoice from {c.label}…</p>;

  const wrongToken = Boolean(c.token && invoice.token.toLowerCase() !== c.token.toLowerCase());
  const amount = wrongToken ? `${invoice.amount.toString()} units of ${short(invoice.token)}` : `${fmtAmount(invoice.amount, c.tokenDecimals)} ${c.tokenSymbol}`;
  if (wrongToken)
    return (
      <p className="notice danger">
        Invoice {invoiceName(invoiceId)} asks for {amount}, a token Jaunt doesn't pay in on {c.label}. Don't send anything; ask the merchant for a {c.tokenSymbol} invoice.
      </p>
    );
  // A code that hasn't been saved yet has no address to pay to, so nothing can have been sent with it.
  const paidByOther = isPaid && !(keys && saved);

  return (
    <div className="stack">
      {!c.live && <p className="notice warn">BNB testnet simulator. Valueless test tokens stand in for the ZEC swap. Nothing here is real money.</p>}

      <section className="card">
        <p className="eyebrow">Invoice {invoiceName(invoiceId)} on {c.label}</p>
        <p className="amount">{amount}</p>
        <dl className="rows">
          <div>
            <dt>To</dt>
            <dd className="mono">
              <a href={`${c.explorer}/address/${invoice.payee}`} target="_blank" rel="noreferrer">
                {invoice.payee}
              </a>{" "}
              <button className="linklike" type="button" onClick={() => void navigator.clipboard?.writeText(invoice.payee).then(() => setCopiedPayee(true))}>
                {copiedPayee ? "Copied" : "Copy"}
              </button>{" "}
              {before && <span className="tag ok">Paid before</span>}
            </dd>
          </div>
          <div>
            <dt>Due by</dt>
            <dd>{fmtDate(invoice.expiry)}</dd>
          </div>
          {note && (
            <div>
              <dt>Note</dt>
              <dd>
                {note} <span className={noteOk ? "tag ok" : "tag bad"}>{noteOk ? "matches the invoice" : "doesn't match the invoice"}</span>
              </dd>
            </div>
          )}
          <div>
            <dt>Status</dt>
            <dd>{isPaid ? <span className="tag ok">Paid</span> : expired ? <span className="tag bad">Expired</span> : <span className="tag">Open</span>}</dd>
          </div>
          {isPaid && <PaidRows chainId={chainId} id={invoiceId} invoice={{ ...invoice, paid: true }} />}
        </dl>
      </section>

      {!isPaid && !expired && !before && <p className="notice">Make sure this link came from the person you're paying.</p>}

      {registerError && !isPaid && (
        <p className="notice warn">
          {registerError} If you already sent money, you can <a href={`/reclaim/${c.key}/${invoiceId}`}>take it back</a>.
        </p>
      )}

      {paidByOther && <p className="notice">This invoice is already paid. If you paid it, <a href={`/receipt/${c.key}/${invoiceId}`}>open your receipt</a> with your pay code.</p>}

      {!isPaid && !expired && !keys && (
        <section className="card">
          <h2>1. Your pay code</h2>
          <p>
            Jaunt makes a one-time code for this payment. It never leaves this browser. With it you can get the money back if the swap stalls, and prove later that you paid,
            without showing your wallet.
          </p>
          <button className="btn primary" onClick={makeCode}>
            {askSecond ? "Make a second code" : "Make my pay code"}
          </button>
          {askSecond && payable[0] && (
            <>
              <p className="notice warn">
                This browser already has a pay code for this invoice, made in another window. Use that one, or you could pay twice.
              </p>
              <button className="btn" onClick={() => switchTo(payable[0].id)}>
                Use the code I have
              </button>
            </>
          )}
          <details>
            <summary>I already have a pay code for this invoice</summary>
            <div className="inline">
              <input value={restoreInput} onChange={(e) => setRestoreInput(e.target.value)} placeholder="jaunt2-…" aria-label="Pay code" />
              <button className="btn" onClick={restore}>
                Use it
              </button>
            </div>
          </details>
        </section>
      )}

      {keys && !saved && !isPaid && (
        <section className="card">
          <h2>1. Save your pay code</h2>
          <p className="code mono" aria-label="Your pay code">
            {keys.code}
          </p>
          <div className="inline">
            <button className="btn" onClick={() => navigator.clipboard?.writeText(keys.code)}>
              Copy
            </button>
            <a
              className="btn"
              download={`jaunt-pay-code-${c.key}-${invoiceName(invoiceId).slice(1)}.txt`}
              href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Jaunt pay code\nInvoice ${invoiceName(invoiceId)} on ${c.label}\n${window.location.origin}/pay/${c.key}/${invoiceId}\n${keys.code}\n\nKeep this private. It can redirect this payment and prove you made it.\n`)}`}
            >
              Download
            </a>
          </div>
          {invoice.link && <p className="muted small">To use it later you also need this page's link. The download has both.</p>}
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Also keep it in this browser
          </label>
          <button className="btn primary" onClick={() => keepAndUse(keys, remember)}>
            I saved it. Continue
          </button>
        </section>
      )}

      {keys && saved && plan && !isPaid && !expired && (
        <section className="card">
          <h2>2. Pay from shielded ZEC</h2>
          <dl className="rows">
            <div>
              <dt>Jaunt address</dt>
              <dd className="mono">
                <a href={`${c.explorer}/address/${plan.vault}`} target="_blank" rel="noreferrer">
                  {plan.vault}
                </a>
              </dd>
            </div>
            <div>
              <dt>It must receive</dt>
              <dd>
                {fmtAmount(plan.fundAmount, c.tokenDecimals)} {c.tokenSymbol} <span className="muted">(the invoice, plus at most 0.02 for whoever completes the payment)</span>
              </dd>
            </div>
          </dl>

          {c.live && registered !== "yes" && !quote && !noirTx ? (
            // Real money: don't offer a way to pay until an executor says it's watching this address.
            registered === "no" ? (
              <p className="muted">Getting this payment ready…</p>
            ) : (
              <>
                <p className="notice warn">Jaunt isn't ready to complete this payment yet, so paying is switched off. Nothing has been sent.</p>
                <button
                  className="btn"
                  onClick={() => {
                    setRegisterError("");
                    setRegistered("no");
                    setRegisterTry((n) => n + 1);
                  }}
                >
                  Try again
                </button>
              </>
            )
          ) : c.live ? (
            <>
              {!quote && !noirTx && !offerNormal && (
                <p className="small">
                  {confidential ? (
                    "Confidential: strangers can't look up which invoice your ZEC paid."
                  ) : (
                    <>
                      Normal mode: anyone with the deposit address can look up which invoice it paid.{" "}
                      <button className="linklike" type="button" onClick={() => setNormalMode(false)}>
                        Use confidential mode
                      </button>
                    </>
                  )}
                </p>
              )}
              {offerNormal && !quote && !noirTx && (
                <div className="notice warn stack" role="alert">
                  <p>
                    Confidential mode isn't available right now. Nothing has been sent. Try again in a few minutes, or use normal mode: it works the same, but anyone with the deposit address can look up which invoice it paid.
                  </p>
                  <button className="btn" type="button" onClick={() => (setNormalMode(true), setOfferNormal(false))}>
                    Use normal mode
                  </button>
                </div>
              )}
              {noirFound && !noirTx && (
                <div className="stack">
                  <button className="btn primary" disabled={Boolean(busy)} onClick={payWithNoir}>
                    {busy === "noir" ? "Waiting for Noir…" : "Pay with Noir"}
                  </button>
                  <p className="muted small">Noir sends exactly the quoted ZEC from your shielded balance after you approve it. If the swap fails, the ZEC goes to a one-time Zcash address made from your pay code, so your own address is never published.</p>
                </div>
              )}
              {noirFound && quote && !noirTx && (
                <p className="notice warn small">Pay once. If you already sent the ZEC to the address below yourself, don't press Pay with Noir as well: just wait for the tracker.</p>
              )}
              {noirTx && (
                <p className="notice">
                  Sent from Noir. Zcash transaction <span className="mono">{short(noirTx, 10)}</span>. The tracker below updates as it lands.
                </p>
              )}
              {!quote && !noirTx && (
                <>
                  {noirFound && <p className="muted small">Or pay from another Zcash wallet:</p>}
                  <button className="btn primary" disabled={busy === "quote"} onClick={getQuote}>
                    {busy === "quote" ? "Getting a live quote…" : "Get a live quote"}
                  </button>
                  {!noirFound && (
                    <p className="muted small">If the swap fails, the ZEC goes to a one-time Zcash address made from your pay code, so your own address is never published.</p>
                  )}
                  <details>
                    <summary>Use my own refund address instead</summary>
                    <label className="field">
                      <span>Refund address on Zcash</span>
                      <input value={refundTo} onChange={(e) => setRefundTo(e.target.value)} placeholder="u1… from your wallet's receive screen" spellCheck={false} />
                      <small>{confidential ? "NEAR Intents sees this address." : "NEAR Intents shows this address to anyone who looks up the swap."} If you use it for more than one payment, those payments can be linked.</small>
                    </label>
                  </details>
                </>
              )}
              {quote && !noirTx && <QuoteCard q={quote} />}
            </>
          ) : (
            <>
              <p>On mainnet a NEAR Intents solver delivers USDT here when your ZEC arrives. On testnet, the simulator delivers the same amount of test USDT.</p>
              <button className="btn primary" disabled={busy === "sim" || Boolean(sim)} onClick={simulate}>
                {busy === "sim" ? "Simulating the swap…" : sim ? "Swap simulated" : "Simulate the ZEC swap"}
              </button>
              {sim?.hash && (
                <p className="small">
                  Test USDT delivered:{" "}
                  <a href={`${c.explorer}/tx/${sim.hash}`} target="_blank" rel="noreferrer" className="mono">
                    {short(sim.hash, 10)}
                  </a>
                </p>
              )}
            </>
          )}
        </section>
      )}

      {keys && saved && plan && (
        <section className="card">
          <h2>{paidByMe ? "Paid" : duplicate ? (paidWith ? "Already paid with your other code" : "Already paid by someone else") : "3. Tracking"}</h2>
          <ol className="track">
            {c.live && (
              <Step
                done={track.swap === "SUCCESS"}
                active={Boolean(quote)}
                label="ZEC swap through NEAR Intents"
                detail={
                  track.swap && !(noirTx && track.swap === "PENDING_DEPOSIT")
                    ? swapLabel(track.swap)
                    : noirTx
                      ? "Sent from Noir, waiting for Zcash confirmations"
                      : quote
                        ? "Waiting for your ZEC"
                        : "Not started"
                }
              />
            )}
            <Step
              done={(track.vaultBalance ?? 0n) >= plan.fundAmount || Boolean(track.closed)}
              active
              label="Jaunt address funded"
              detail={
                paidByMe
                  ? `Received ${fmtAmount(plan.fundAmount, c.tokenDecimals)} ${c.tokenSymbol} and paid it out`
                  : track.vaultBalance !== undefined
                    ? `${fmtAmount(track.vaultBalance, c.tokenDecimals)} of ${fmtAmount(plan.fundAmount, c.tokenDecimals)} ${c.tokenSymbol}`
                    : "Checking…"
              }
            />
            <Step done={isPaid} active={Boolean(track.closed)} label="Invoice paid on chain" detail={paidByMe ? "The merchant has been paid." : duplicate ? (paidWith ? "Your other pay code already paid it" : "Another payment settled this invoice first") : expired ? "The due date passed first" : registered === "yes" ? "Jaunt pays the invoice as soon as the money arrives" : "Waiting for the money to arrive"} />
          </ol>
          {paidByMe && (
            <a className="btn primary" href={payPath(c.key, invoiceId, note, secret).replace("/pay/", "/receipt/")}>
              Open my receipt
            </a>
          )}
          {(track.swap === "REFUNDED" || track.swap === "FAILED") && (
            <p className="notice">
              The swap didn't go through. Your ZEC goes back to this payment's one-time Zcash wallet. <a href={`/reclaim/${c.key}/${invoiceId}`}>Open it with your pay code</a>.
            </p>
          )}
          {!isPaid && expired && (
            <p className="notice">
              This invoice is past its due date, so it can't be paid any more. Don't send money. If you already did, take it back before {fmtDate(plan.action.expiry)}. After that, it can go to the merchant.{" "}
              <a href={`/reclaim/${c.key}/${invoiceId}`}>Take it back</a>.
            </p>
          )}
          {tooLittle && (
            <div className="stack">
              <p className="notice">
                Only {fmtAmount(held, c.tokenDecimals)} {c.tokenSymbol} arrived, and this payment needs {fmtAmount(plan.fundAmount, c.tokenDecimals)}. It can't pay the invoice, and only your pay code can move it. Take it back before {fmtDate(plan.action.expiry)}. After that, it can go to the merchant.
              </p>
              <a className="btn primary" href={`/reclaim/${c.key}/${invoiceId}`}>
                Take it back
              </a>
            </div>
          )}
          {surplus > 0n && (
            <div className="stack">
              <p className="notice">
                The invoice is paid, and {fmtAmount(surplus, c.tokenDecimals)} {c.tokenSymbol} more than it needed is still at your Jaunt address. Take it back before {fmtDate(plan.action.expiry)}. After that, it can go to the merchant.
              </p>
              <a className="btn" href={`/reclaim/${c.key}/${invoiceId}`}>
                Take back the rest
              </a>
            </div>
          )}
          {!isPaid && !expired && !tooLittle && (
            <p className="muted small">
              Changed your mind before the invoice is paid? <a href={`/reclaim/${c.key}/${invoiceId}`}>Take it back</a> with your pay code.
            </p>
          )}
          {duplicate && (track.vaultBalance ?? 0n) > 0n && (
            <div className="stack">
              <p className="notice">
                Your {fmtAmount(track.vaultBalance!, c.tokenDecimals)} {c.tokenSymbol} can't go to the merchant twice. It's waiting at your Jaunt address. Take it back before {fmtDate(plan.action.expiry)}. After that, it can go to the merchant.
              </p>
              <a className="btn primary" href={`/reclaim/${c.key}/${invoiceId}`}>
                Take it back
              </a>
            </div>
          )}
          {duplicate && !c.live && track.vaultBalance === 0n && !track.closed && (
            <div className="stack">
              <p className="notice">On testnet you can pay it a second time anyway, to see how the money comes back.</p>
              <button className="btn primary" disabled={busy === "sim" || Boolean(sim)} onClick={simulate}>
                {busy === "sim" || sim ? "Sending the second payment…" : "Pay it again with test money"}
              </button>
            </div>
          )}
          {duplicate && c.live && track.vaultBalance === 0n && !track.closed && (
            <p className="notice">
              If you haven't sent your ZEC, don't send it. If you have, the money lands at your Jaunt address and you can take it back here.
            </p>
          )}
        </section>
      )}

      {/* Testnet only: the rescue, in one window, whenever the visitor gets here. */}
      {!c.live && isPaid && !duplicate && codeHash && <RescueDemo id={invoiceId} invoice={invoice} codeHash={codeHash} rule={newCodeRule} />}

      {payable.length > 1 && keys && saved && <CodePicker codes={payable} value={keys.reclaimKey.toLowerCase()} onPick={switchTo} about={(k) => (k.id === paidWith?.id ? "paid this invoice" : undefined)} />}

      {error && <p className="notice danger">{error}</p>}
    </div>
  );
}

/** Why Jaunt won't settle a payment, as a sentence that says what to do. */
function registerProblem(why = ""): string {
  if (/already paid/.test(why)) return "This invoice has already been paid, so don't send any money.";
  if (/past due/.test(why)) return "This invoice is past its due date, so it can't be paid. Don't send any money.";
  if (/full/.test(why)) return "Jaunt is busy right now, so don't send any money yet. Try again in a few minutes.";
  return "Jaunt couldn't get this payment ready, so don't send any money yet.";
}

function swapLabel(s: string): string {
  return (
    {
      PENDING_DEPOSIT: "Waiting for your ZEC",
      KNOWN_DEPOSIT_TX: "ZEC deposit seen",
      INCOMPLETE_DEPOSIT: "Deposit too small. Send the rest or wait for a refund",
      PROCESSING: "Swapping",
      SUCCESS: "Delivered to the Jaunt address",
      REFUNDED: "Refunded in ZEC",
      FAILED: "Failed. Refund in progress",
    }[s] ?? s
  );
}

function Step({ done, active, label, detail }: { done: boolean; active: boolean; label: string; detail: string }) {
  return (
    <li className={done ? "done" : active ? "active" : ""}>
      <span className="dot" aria-hidden />
      <div>
        <strong>{label}</strong>
        <span className="muted">{detail}</span>
      </div>
    </li>
  );
}

function QuoteCard({ q }: { q: Quote }) {
  const zats = BigInt(q.quote.amountIn);
  const uri = zip321Uri(q.quote.depositAddress, zats, "Jaunt payment");
  const [svg, setSvg] = useState("");
  useEffect(() => {
    QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).then(setSvg).catch(() => setSvg(""));
  }, [uri]);
  const left = Math.max(0, Math.floor((new Date(q.deadline).getTime() - Date.now()) / 1000));
  return (
    <div className="quote">
      <div className="qr" aria-label="ZIP-321 payment QR" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="stack">
        <p>
          Send exactly <strong className="mono">{q.quote.amountInFormatted} ZEC</strong> from your shielded wallet:
        </p>
        <p className="code mono">{q.quote.depositAddress}</p>
        <div className="inline">
          <button className="btn" onClick={() => navigator.clipboard?.writeText(q.quote.depositAddress)}>
            Copy address
          </button>
          <button className="btn" onClick={() => navigator.clipboard?.writeText(q.quote.amountInFormatted)}>
            Copy amount
          </button>
          <a className="btn" href={uri}>
            Open in wallet
          </a>
        </div>
        <p className="muted small">
          Scan with Noir or any ZIP-321 wallet. About {fmtDuration(q.quote.timeEstimate ?? 460)} to arrive. Quote valid for {fmtDuration(left)}; after that, NEAR Intents refunds.
          {q.confidential ? " Confidential: NEAR Intents settles this swap out of public view, and strangers can't look up where this deposit address paid. The deposit and the payout are still public on Zcash and BNB Chain." : ""}
          {q.quote.amountInUsd ? ` About $${Number(q.quote.amountInUsd).toFixed(2)} at today's price.` : ""}
        </p>
      </div>
    </div>
  );
}
