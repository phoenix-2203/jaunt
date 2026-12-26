"use client";

import { useEffect, useState } from "react";
import { refundWalletFromCode, type RefundWallet as Wallet } from "@jaunt/sdk";

/** The payment's one-time Zcash wallet: where a failed swap refunds, and where a rescue can send ZEC. */
export function RefundWallet({ code }: { code: string }) {
  const [w, setW] = useState<Wallet>();
  const [failed, setFailed] = useState(false);
  const [show, setShow] = useState(false);
  useEffect(() => {
    refundWalletFromCode(code).then(setW, () => setFailed(true));
  }, [code]);

  return (
    <section className="card">
      <h2>This payment's Zcash wallet</h2>
      <p>
        If the ZEC swap fails, NEAR Intents returns your ZEC to this one-time shielded address. Your pay code makes it, and it's used for this payment only, so it doesn't lead to your other payments.
      </p>
      {failed && <p className="notice danger">This browser couldn't make the address. Try an up-to-date Chrome, Firefox or Safari.</p>}
      {w && (
        <>
          <p className="code mono" aria-label="One-time Zcash address">{w.address}</p>
          {!show ? (
            <div>
              <button className="btn" onClick={() => setShow(true)}>
                Show its 24 words
              </button>
            </div>
          ) : (
            <>
              <p className="code mono" aria-label="Recovery phrase">{w.phrase}</p>
              <p className="small">
                Restore these words as a new wallet in a Zcash wallet app, with the payment date as the wallet's birthday, then send the ZEC to your main wallet. Anyone with these words can take what's in it.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
