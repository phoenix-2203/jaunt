"use client";

import { useEffect, useState } from "react";
import { RollingNumber } from "./RollingNumber";

/** One real, ticking figure above the headline: what 1 ZEC buys on BNB Chain through NEAR Intents right now. */
export function LiveEyebrow({ initial }: { initial?: { zecIn: string; usdtOut: string } }) {
  const [rate, setRate] = useState(initial);
  useEffect(() => {
    const load = () =>
      fetch("/api/rate?usd=25")
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then(setRate)
        .catch(() => undefined);
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  const perZec = rate ? (Number(rate.usdtOut) / Number(rate.zecIn)).toFixed(2) : undefined;
  return (
    <p className="eyebrow">
      <span className="pulse" aria-hidden />
      {perZec ? (
        <>
          1 ZEC pays <RollingNumber value={perZec} label={`${perZec} USDT`} /> USDT on BNB Chain right now
        </>
      ) : (
        "Shielded ZEC → BNB Chain"
      )}
      <span className="eyebrow-src">live NEAR Intents quote</span>
    </p>
  );
}
