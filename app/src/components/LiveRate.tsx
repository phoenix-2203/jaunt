"use client";

import { useEffect, useState } from "react";
import { RollingNumber } from "./RollingNumber";

type Quote = { zecIn: string; usdtOut: string; at?: string };

const perZec = (q?: Quote) => (q ? (Number(q.usdtOut) / Number(q.zecIn)).toFixed(2) : undefined);

/** The live rate under the headline: what 1 ZEC pays in USDT on BNB Chain through NEAR Intents, refreshed every minute. */
export function LiveRate({ initial }: { initial?: Quote }) {
  const [quote, setQuote] = useState(initial);
  // Digits roll up from zero on first paint; under reduced motion they simply show the value.
  const [shown, setShown] = useState(() => perZec(initial)?.replace(/\d/g, "0"));
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(perZec(quote)));
    return () => cancelAnimationFrame(id);
  }, [quote]);
  useEffect(() => {
    const load = () =>
      fetch("/api/rate?usd=25")
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then(setQuote)
        .catch(() => undefined);
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  const value = perZec(quote);
  if (!value || !shown) return null;
  return (
    <div className="rate">
      <span className="rate-num">
        <RollingNumber value={shown} label={`${value} USDT`} />
      </span>
      <span className="rate-unit">1 ZEC pays, in USDT on BNB Chain</span>
    </div>
  );
}
