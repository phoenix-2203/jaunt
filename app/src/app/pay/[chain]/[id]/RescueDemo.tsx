"use client";

import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { newPayKeys, type FallbackRule } from "@jaunt/sdk";
import { CHAINS } from "@/lib/chains";
import { erc20Abi, planInvoicePayment, publicClient, type Invoice } from "@/lib/invoice";
import { fmtAmount, short } from "@/lib/format";
import { browserStores, keepCode, keptCodes } from "@/lib/codestore";

/**
 * Testnet only. Pays an already paid invoice again, as a second payer with their own pay code, so anyone can
 * see where that money goes and take it back. Nothing here runs on mainnet.
 */
export function RescueDemo({ id, invoice, codeHash, rule }: { id: string; invoice: Invoice; codeHash: Hex; rule: FallbackRule }) {
  const c = CHAINS[97];
  const [vault, setVault] = useState<Address>();
  const [held, setHeld] = useState<bigint>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const vaultOf = (keys: Parameters<typeof planInvoicePayment>[0]["keys"]) => planInvoicePayment({ factory: c.factory!, codeHash, invoice, keys }).vault;
  const read = (v: Address) => publicClient(c).readContract({ address: invoice.token, abi: erc20Abi, functionName: "balanceOf", args: [v] });

  // Coming back to the page with a second payment still waiting: show it instead of offering another.
  useEffect(() => {
    let live = true;
    (async () => {
      for (const k of keptCodes(97, id, browserStores()).filter((x) => x.demo)) {
        const v = vaultOf(k.keys);
        const b = await read(v);
        if (b > 0n && live) return setVault(v), setHeld(b);
      }
    })().catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per invoice
  }, [id, codeHash]);

  async function payAgain() {
    setBusy(true);
    setError("");
    try {
      const keys = newPayKeys(rule);
      const v = vaultOf(keys);
      // Kept before any money moves, so closing the tab can't lose it.
      keepCode(97, id, browserStores(), keys.code, { remember: true, demo: true });
      const r = await fetch("/api/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ invoiceId: id, reclaimKey: keys.reclaimKey, receiptKey: keys.receiptKey, rule: keys.rule }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? "The simulator didn't answer. Try again.");
      setVault(v);
      for (let i = 0; i < 40; i++) {
        const got = await read(v).catch(() => 0n);
        if (got > 0n) return setHeld(got);
        await new Promise((ok) => setTimeout(ok, 1500));
      }
      throw new Error("The second payment was sent but hasn't shown up yet. Reload the page in a minute.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-live="polite">
      <h2>{held ? "Paid twice" : "One more thing to try"}</h2>
      {held && vault ? (
        <div className="stack">
          <p className="notice">
            A second payer just sent {fmtAmount(held, c.tokenDecimals)} {c.tokenSymbol} for the same invoice. It can't go to the merchant twice. It's waiting at the second payer's own address,{" "}
            <a href={`${c.explorer}/address/${vault}`} target="_blank" rel="noreferrer" className="mono">
              {short(vault)}
            </a>
            , and only their pay code can move it.
          </p>
          <p>With real money, this comes back as private ZEC.</p>
          <a className="btn primary" href={`/reclaim/${c.key}/${id}`}>
            Take it back
          </a>
        </div>
      ) : (
        <>
          <p>A second payer, with their own pay code, sends test money for this same invoice. Then you take it back.</p>
          <button className="btn primary" disabled={busy} onClick={payAgain}>
            {busy ? "Paying it a second time…" : "What if someone pays it again?"}
          </button>
        </>
      )}
      {error && <p className="notice danger">{error}</p>}
    </section>
  );
}
