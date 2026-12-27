"use client";

import { useEffect, useMemo, useState } from "react";
import { assertQuote, hashAction, jauntFactoryViewAbi, ONE_CLICK_ASSETS, reclaimInnerHash, refundWalletFromCode, transferAction, type OneClickQuoteResponse } from "@jaunt/sdk";
import { isAddress, keccak256, stringToHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { CHAINS, isDeployed } from "@/lib/chains";
import { erc20Abi, invoiceName, planHold, planInvoicePayment, publicClient, readInvoice, RELAY_TIP, vaultCodeHash, type Invoice } from "@/lib/invoice";
import { fmtAmount, fmtDate, short } from "@/lib/format";
import { browserStores, codeWithMoney, keepRescue, rescueOf } from "@/lib/codestore";
import { swapStatus, wantsConfidentialRescue } from "@/lib/swap";
import { usePayCodes } from "@/components/usePayCodes";
import { CodePicker, OtherCode } from "@/components/CodePicker";
import { PayCodeInput } from "@/components/PayCodeInput";
import { RefundWallet } from "./RefundWallet";

type ZecQuote = { signed: OneClickQuoteResponse; vault: Address; amountIn: bigint };
type Swap = { deposit: string; zcashAddress?: string; status?: string; zcashTx?: string };

export function Reclaim({ chainId, invoiceId }: { chainId: 56 | 97; invoiceId: string }) {
  const c = CHAINS[chainId];
  const { codes, tab, ready, current, enterCode, pick, error } = usePayCodes(chainId, invoiceId);
  const [invoice, setInvoice] = useState<Invoice>();
  const [codeHash, setCodeHash] = useState<Hex>();
  const [balance, setBalance] = useState<bigint>();
  const [nonce, setNonce] = useState<bigint>();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ hash?: string; error?: string; sent?: { to: string; amount: bigint } }>();

  useEffect(() => {
    if (!isDeployed(c)) return;
    Promise.all([readInvoice(c, invoiceId), vaultCodeHash(c, c.factory)])
      .then(([i, h]) => (setInvoice(i), setCodeHash(h)))
      .catch(() => undefined);
  }, [c, invoiceId]);

  // Several codes can be kept for one invoice. Look at every address they own, once, and start with the code that holds money.
  const [held, setHeld] = useState<Record<string, bigint>>();
  useEffect(() => {
    if (!ready || !invoice || !codeHash || !isDeployed(c)) return;
    if (codes.length < 2) return setHeld({});
    let live = true;
    const pc = publicClient(c);
    const bal = (a: Address) => pc.readContract({ address: invoice.token, abi: erc20Abi, functionName: "balanceOf", args: [a] });
    Promise.all(
      codes.map(async (k) => {
        const [p, h] = await Promise.all([
          bal(planInvoicePayment({ factory: c.factory, codeHash, invoice, keys: k.keys }).vault),
          bal(planHold({ factory: c.factory, codeHash, token: invoice.token, reclaimKey: k.keys.reclaimKey }).vault),
        ]);
        return [k.id, p + h] as const;
      }),
    )
      .then((all) => live && setHeld(Object.fromEntries(all)))
      .catch(() => live && setHeld((h) => h ?? {}));
    return () => {
      live = false;
    };
  }, [ready, codes, invoice, codeHash, c, result]);
  // Chosen once: after the money has moved, the page must keep showing what happened to it.
  const [first, setFirst] = useState<string>();
  useEffect(() => {
    if (!held || first || !codes.length) return;
    setFirst(codeWithMoney(codes.map((k) => ({ id: k.id, amount: held[k.id] ?? 0n })), tab) ?? codes.find((k) => k.id === tab)?.id ?? codes[0].id);
  }, [held, first, codes, tab]);
  const code = current ?? codes.find((k) => k.id === first);
  const keys = code?.keys;

  // Money can sit in two places: the payment's address, or the hold address a failed swap back to ZEC returns to.
  const places = useMemo(() => {
    if (!invoice || !codeHash || !keys || !isDeployed(c)) return undefined;
    return {
      payment: planInvoicePayment({ factory: c.factory, codeHash, invoice, keys }),
      hold: planHold({ factory: c.factory, codeHash, token: invoice.token, reclaimKey: keys.reclaimKey }),
    };
  }, [invoice, codeHash, keys, c]);
  const [from, setFrom] = useState<"payment" | "hold">("payment");
  const plan = places?.[from];

  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!places || !invoice || !isDeployed(c)) return;
    let live = true;
    const pc = publicClient(c);
    const bal = (a: Address) => pc.readContract({ address: invoice.token, abi: erc20Abi, functionName: "balanceOf", args: [a] });
    (async () => {
      const [p, h] = await Promise.all([bal(places.payment.vault), bal(places.hold.vault)]);
      const pick = p <= RELAY_TIP && h > p ? "hold" : "payment";
      const n = await pc.readContract({ address: c.factory!, abi: jauntFactoryViewAbi, functionName: "reclaimNonce", args: [places[pick].vault] });
      if (live) (setFrom(pick), setBalance(pick === "hold" ? h : p), setNonce(n));
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [places, invoice, c, result, tick]);

  // Back to ZEC through NEAR Intents (mainnet only).
  const [wantsBnb, setWantsBnb] = useState(!c.live);
  const [zAddr, setZAddr] = useState("");
  const [zec, setZec] = useState<ZecQuote>();
  const [swap, setSwap] = useState<Swap>();
  useEffect(() => {
    if (!code) return;
    const kept = rescueOf(chainId, invoiceId, browserStores(), code.id);
    setSwap(kept);
  }, [chainId, invoiceId, code?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the code changes
  const swapDone = swap?.status === "SUCCESS" || swap?.status === "REFUNDED";
  useEffect(() => {
    if (!swap?.deposit || swapDone) return;
    const check = () =>
      swapStatus(swap.deposit, swap.zcashAddress)
        .then((b) => {
          if (!b?.status) return;
          setSwap({ deposit: swap.deposit, zcashAddress: swap.zcashAddress, status: b.status, zcashTx: b.swapDetails?.destinationChainTxHashes?.[0]?.hash });
          if (b.status === "REFUNDED") setTick((t) => t + 1);
        })
        .catch(() => undefined);
    void check();
    const t = setInterval(check, 8000);
    return () => clearInterval(t);
  }, [swap?.deposit, swap?.zcashAddress, swapDone]);

  if (!isDeployed(c)) return <p className="notice danger">Jaunt isn't deployed on {c.label} yet.</p>;
  if (ready && !codes.length) return <PayCodeInput onCode={enterCode} error={error} />;
  if (!keys || !code || !invoice || !plan || balance === undefined || nonce === undefined) return <p className="muted">Reading your Jaunt address…</p>;

  const canRelay = Boolean(c.executorUrl) && balance > RELAY_TIP;

  /**
   * Bots copy a relay's transaction to earn its 0.02 tip, and then the relay's own one fails. The money still
   * goes exactly where the pay code signed, so ask the chain, not the relay, whether it happened.
   */
  async function ranAnyway(): Promise<string | undefined> {
    if (!plan || !isDeployed(c) || nonce === undefined) return undefined;
    const pc = publicClient(c);
    for (let i = 0; i < 6; i++) {
      const n = await pc.readContract({ address: c.factory, abi: jauntFactoryViewAbi, functionName: "reclaimNonce", args: [plan.vault] }).catch(() => nonce);
      if (n > nonce) {
        // Only this pay code can use up its own nonce. Finding the transaction is a nicety.
        const head = await pc.getBlockNumber().catch(() => 0n);
        const logs = await pc
          .getContractEvents({ address: c.factory, abi: jauntFactoryViewAbi, eventName: "Reclaimed", args: { vault: plan.vault }, fromBlock: head > 400n ? head - 400n : 0n })
          .catch(() => []);
        return logs.at(-1)?.transactionHash ?? "";
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    return undefined;
  }

  /** Signs with the pay code and hands the instruction to the relay. Returns the transaction hash, or "" if it ran but wasn't found. */
  async function send(dest: Address, amount: bigint, ref: string, expiry: number): Promise<string> {
    if (!keys || !plan || !invoice || !isDeployed(c) || nonce === undefined) throw new Error("Still reading your Jaunt address.");
    const next = transferAction({ token: invoice.token, to: dest, amount, maxTip: RELAY_TIP, ref: keccak256(stringToHex(ref)), expiry: BigInt(expiry) });
    const sig = await privateKeyToAccount(keys.reclaimPrivateKey).signMessage({
      message: { raw: reclaimInnerHash(BigInt(c.id), c.factory, plan.vault, nonce, hashAction(next)) },
    });
    const refused = async (message: string) => {
      const hash = await ranAnyway();
      if (hash === undefined) throw new Error(message);
      return hash;
    };
    const r = await fetch("/api/reclaim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chainId, action: plan.action, reclaimKey: keys.reclaimKey, next, sig }, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    }).catch(() => undefined);
    // `refused` has just asked the chain, so the money really is still there.
    const still = "It didn't go through, and the money is still here. Try again.";
    if (!r) return refused(still);
    const b = await r.json().catch(() => ({}));
    if (!r.ok) return refused(still);
    return b.hash as string;
  }

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setResult(undefined);
    try {
      await job();
    } catch (e) {
      setResult({ error: (e as Error).message.split("\n")[0] });
    } finally {
      setBusy(false);
    }
  }

  const reclaim = () =>
    run(async () => {
      if (!isAddress(to)) throw new Error("Enter a BNB Chain address you control.");
      const amount = balance! - RELAY_TIP;
      const hash = await send(to as Address, amount, `jaunt reclaim ${plan!.vault} ${nonce}`, Math.floor(Date.now() / 1000) + 3600);
      setResult({ hash, sent: { to, amount } });
    });

  const quoteZec = () =>
    run(async () => {
      setZec(undefined);
      const zcashAddress = zAddr.trim() || (await refundWalletFromCode(keys!.code)).address;
      const confidential = wantsConfidentialRescue();
      const r = await fetch("/api/rescue-quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ invoiceId, reclaimKey: keys!.reclaimKey, receiptKey: keys!.receiptKey, rule: keys!.rule, from, zcashAddress, confidential: String(confidential) }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Quote failed.");
      const signed = b.signed as OneClickQuoteResponse;
      const amountIn = balance! - RELAY_TIP;
      // The pay code only signs for a deposit address that 1Click itself signed, for this exact swap.
      assertQuote(signed, {
        swapType: "EXACT_INPUT",
        originAsset: ONE_CLICK_ASSETS.BSC_USDT,
        destinationAsset: ONE_CLICK_ASSETS.ZEC,
        amount: amountIn.toString(),
        recipient: zcashAddress,
        recipientType: "DESTINATION_CHAIN",
        refundTo: places!.hold.vault,
        refundType: "ORIGIN_CHAIN",
        slippageTolerance: 100,
        // 1Click's word: its signature doesn't cover this field.
        ...(confidential && { confidentiality: "advanced" }),
      });
      if (!isAddress(signed.quote.depositAddress)) throw new Error("The quote has no BNB Chain deposit address. Not using it.");
      setZec({ signed, vault: plan!.vault, amountIn });
    });

  const reclaimZec = () =>
    run(async () => {
      if (!zec || zec.vault !== plan!.vault || zec.amountIn !== balance! - RELAY_TIP) throw new Error("The balance changed. Get a new rate.");
      const deadline = Math.floor(new Date(zec.signed.quoteRequest.deadline as string).getTime() / 1000);
      const now = Math.floor(Date.now() / 1000);
      if (deadline - now < 15 * 60) throw new Error("This rate is about to run out. Get a new one.");
      const deposit = zec.signed.quote.depositAddress;
      const hash = await send(deposit as Address, zec.amountIn, `jaunt rescue ${plan!.vault} ${nonce}`, Math.min(deadline - 10 * 60, now + 1800));
      const started = { deposit, zcashAddress: String(zec.signed.quoteRequest.recipient) };
      keepRescue(chainId, invoiceId, browserStores(), code!.id, started);
      setZec(undefined);
      setSwap(started);
      setResult({ hash });
      if (hash) void fetch("/api/deposit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ depositAddress: deposit, txHash: hash }) }).catch(() => undefined);
    });

  return (
    <div className="stack">
      <section className="card">
        <p className="eyebrow">Take it back · invoice {invoiceName(invoiceId)} on {c.label}</p>
        <dl className="rows">
          <div>
            <dt>{from === "hold" ? "Hold address" : "Jaunt address"}</dt>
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

      {result?.hash !== undefined && (
        <p className="notice">
          {result.sent ? `Taken back. ${fmtAmount(result.sent.amount, c.tokenDecimals)} ${c.tokenSymbol} went to ${short(result.sent.to)}.` : swap && c.live ? "Sent to NEAR Intents to become ZEC." : "Taken back."}{" "}
          {result.hash && <a href={`${c.explorer}/tx/${result.hash}`} target="_blank" rel="noreferrer" className="mono">{short(result.hash, 10)}</a>}
          {!c.live && " With real money, this comes back as private ZEC."}
        </p>
      )}
      {swap && (
        <p className={swap.status === "FAILED" ? "notice danger" : "notice"}>
          {swap.status === "SUCCESS"
            ? "Your ZEC has been sent to your Zcash address."
            : swap.status === "REFUNDED"
              ? "The swap to ZEC didn't go through, so the USDT came back to your hold address. Nobody else can move it. Try again below."
              : swap.status === "FAILED"
                ? "The swap to ZEC failed. NEAR Intents returns the USDT to your hold address; check back here."
                : "Swapping to ZEC. This usually takes a few minutes."}
          {swap.zcashTx && (
            <>
              {" "}
              <a href={`https://blockchair.com/zcash/transaction/${swap.zcashTx}`} target="_blank" rel="noreferrer" className="mono">{short(swap.zcashTx, 10)}</a>
            </>
          )}
        </p>
      )}
      {balance === 0n ? (
        result?.hash === undefined && <p className="notice">There's nothing to take back at this address.</p>
      ) : (
        <section className="card">
          <h2>{wantsBnb ? `Take it back as ${c.tokenSymbol}` : "Take it back as private ZEC"}</h2>
          <p className="notice">
            {from === "hold"
              ? "Only your pay code can move this money. There's no deadline."
              : Date.now() / 1000 <= Number(plan.action.expiry)
                ? `Take it back before ${fmtDate(plan.action.expiry)}. After that, it can go to the merchant.`
                : "The time to take it back has run out, so it can go to the merchant at any moment. It's still here: take it back now."}
          </p>
          <p>
            Your pay code signs a new instruction for this address. A relay submits it and keeps 0.02 {c.tokenSymbol} for gas, so you need no BNB.
            {!wantsBnb && " NEAR Intents then swaps it to ZEC and sends it to a shielded address."}
          </p>
          {wantsBnb ? (
            <>
              <label className="field">
                <span>Your BNB Chain address</span>
                <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x…" spellCheck={false} />
                <small>
                  You'll receive {fmtAmount(balance > RELAY_TIP ? balance - RELAY_TIP : 0n, c.tokenDecimals)} {c.tokenSymbol}. This address becomes publicly linked to the payment, so use a fresh one.
                </small>
              </label>
              <div className="inline">
                <button className="btn primary" disabled={busy || !canRelay} onClick={reclaim}>
                  {busy ? "Taking it back…" : "Take it back"}
                </button>
                {/* Test money only: this key is thrown away, so on mainnet it would lose the money. */}
                {!c.live && !to && (
                  <button className="btn" type="button" onClick={() => setTo(privateKeyToAccount(generatePrivateKey()).address)}>
                    Use a throwaway address
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <label className="field">
                <span>Your shielded Zcash address (optional)</span>
                <input value={zAddr} onChange={(e) => (setZAddr(e.target.value.trim()), setZec(undefined))} placeholder="u1…" spellCheck={false} />
                <small>
                  NEAR Intents shows this address to anyone who looks up the swap. Leave it empty to use this payment's one-time Zcash wallet below, which keeps it apart from your other payments.
                </small>
              </label>
              {zec && (
                <p className="notice">
                  You'll receive about <strong className="mono">{zec.signed.quote.amountOutFormatted} ZEC</strong>
                  {zec.signed.quote.amountOutUsd && zec.signed.quote.amountInUsd
                    ? `, worth $${Number(zec.signed.quote.amountOutUsd).toFixed(2)}. The swap costs about $${(Number(zec.signed.quote.amountInUsd) - Number(zec.signed.quote.amountOutUsd)).toFixed(2)}, plus the relay's 0.02 ${c.tokenSymbol}.`
                    : "."}
                </p>
              )}
              <div className="inline">
                <button className={zec ? "btn" : "btn primary"} disabled={busy || !canRelay} onClick={quoteZec}>
                  {busy && !zec ? "Getting a live rate…" : zec ? "Refresh the rate" : "Get a live rate"}
                </button>
                {zec && (
                  <button className="btn primary" disabled={busy || !canRelay} onClick={reclaimZec}>
                    {busy ? "Taking it back…" : "Take it back as ZEC"}
                  </button>
                )}
              </div>
            </>
          )}
          {c.live && (
            <p className="small">
              <button className="linklike" type="button" onClick={() => setWantsBnb(!wantsBnb)}>
                {wantsBnb ? "Take it back as private ZEC instead" : `Take it back as ${c.tokenSymbol} on BNB Chain instead`}
              </button>
            </p>
          )}
          {!canRelay && <p className="muted small">{c.executorUrl ? "The balance is too small to cover the relay." : "No relay is configured for this network."}</p>}
          {result?.error && <p className="notice danger">{result.error}</p>}
        </section>
      )}
      <CodePicker
        codes={codes}
        value={code.id}
        onPick={(id) => (setResult(undefined), setZec(undefined), setBalance(undefined), setTick((t) => t + 1), pick(id))}
        about={(k) => (held?.[k.id] !== undefined ? `holds ${fmtAmount(held[k.id], c.tokenDecimals)} ${c.tokenSymbol}` : undefined)}
      />
      <OtherCode onCode={(v) => (setResult(undefined), setZec(undefined), setBalance(undefined), setTick((t) => t + 1), enterCode(v))} error={error} />
      {c.live && <RefundWallet key={code.id} code={keys.code} />}
    </div>
  );
}
