import type { BoardRow } from "@/lib/board";

/** The frosted band: the latest paid invoices sit in front, the payer's wallet stays a blur behind the glass. */
export function FrostInvoices({ rows }: { rows: BoardRow[] }) {
  const paid = rows.filter((r) => r.kind === "invoice").slice(0, 3);
  return (
    <div className="frost">
      <div className="frost-blobs" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <div className="frost-glass" aria-hidden />
      {paid.length > 0 ? (
        <ul className="frost-cards">
          {paid.map((r, i) => (
            <li key={r.href ?? i} style={{ ["--i" as string]: i }}>
              <a href={r.href ?? "/app"}>
                <span className="fc-top">
                  <span>{r.to.replace(" TEST", "")}</span>
                  <span className={r.status === "PAID" ? "pill pill-paid" : "pill"}>{r.status === "PAID" ? "Paid" : r.status.toLowerCase()}</span>
                </span>
                <span className="fc-amt">{r.amount} USDT</span>
                <span className="fc-meta">
                  Payer <b aria-label="not shown">—</b> · {r.chain === "bsc" ? "BNB Chain" : "BNB testnet"}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="frost-empty">Paid invoices show here as they settle.</p>
      )}
    </div>
  );
}
