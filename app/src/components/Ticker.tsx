import type { BoardRow } from "@/lib/board";
import type { Rate } from "@/lib/rate";

/** A slow departures ticker built from the board's real rows. Decorative: the board above is the accessible copy. */
export function Ticker({ rows, quote }: { rows: BoardRow[]; quote?: Rate }) {
  const items: React.ReactNode[] = [];
  if (quote) {
    const perZec = Number(quote.usdtOut) / Number(quote.zecIn);
    items.push(
      <>
        <span className="z">ZEC</span> → <b>USDT</b> · 1 ZEC = <b>{perZec.toFixed(2)}</b> · <span className="l">live quote</span>
      </>,
    );
  }
  for (const r of rows) {
    items.push(
      <>
        <span className="z">{r.from}</span> → <b>{r.to}</b> · {r.amount} {r.kind === "quote" ? "ZEC" : "USDT"}
        {r.eta && <> · {r.eta.replace("M", " min")}</>} · <span className={r.status === "PAID" ? "p" : r.status === "LIVE" ? "l" : ""}>{r.status.toLowerCase()}</span>
      </>,
    );
  }
  if (items.length === 0) return null;
  const loop = Array.from({ length: Math.max(2, Math.ceil(8 / items.length)) }, () => items).flat();
  return (
    <div className="ticker" aria-hidden>
      <div className="ticker-track">
        {[...loop, ...loop].map((it, i) => (
          <span key={i} className="ticker-item">
            {it}
          </span>
        ))}
      </div>
    </div>
  );
}
