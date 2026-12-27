"use client";

import { useEffect, useState } from "react";
import { CHAINS, isDeployed } from "@/lib/chains";
import { invoiceName, isInvoiceRef, payPath, readInvoice, type Invoice } from "@/lib/invoice";
import { fmtAmount, fmtDate } from "@/lib/format";
import { settlementOf } from "@/lib/settlement";
import { PaidRows } from "@/components/PaidRows";
import { ReceiptDownload } from "@/components/ReceiptDownload";

/** `secret` goes with a link invoice's note: without it the pay page can't show the note. */
export type SavedInvoice = { chainId: 56 | 97; id: string; note: string; secret?: string; createdAt: number };
const KEY = "jaunt:merchant:invoices";
const MAX = 1000;

const valid = (s: unknown): s is SavedInvoice => {
  const v = s as SavedInvoice | null;
  return Boolean(v) && (v!.chainId === 56 || v!.chainId === 97) && isInvoiceRef(v!.id) && typeof v!.note === "string";
};

function read(): SavedInvoice[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter(valid) : [];
  } catch {
    return [];
  }
}

/** Adds invoices to this browser's list, newest first, each once. */
function add(more: SavedInvoice[]) {
  const seen = new Set<string>();
  const list = [...more, ...read()].filter((s) => !seen.has(`${s.chainId}:${s.id}`) && seen.add(`${s.chainId}:${s.id}`)).sort((a, b) => b.createdAt - a.createdAt);
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    window.dispatchEvent(new Event("jaunt:invoices"));
  } catch {
    /* storage blocked */
  }
}

export const saveInvoice = (s: SavedInvoice) => add([s]);

/** Invoices this browser created, with their live status from chain. Nothing is stored on a server. */
export function MyInvoices() {
  const [rows, setRows] = useState<(SavedInvoice & { inv?: Invoice })[]>([]);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const load = async () => {
      const withState = await Promise.all(
        read().map(async (s) => {
          const c = CHAINS[s.chainId];
          if (!isDeployed(c)) return s;
          const inv = await readInvoice(c, s.id).catch(() => undefined);
          if (inv?.paid) void settlementOf(c, s.id, inv);
          return { ...s, inv };
        }),
      );
      setRows(withState);
    };
    void load();
    window.addEventListener("jaunt:invoices", load);
    const t = setInterval(load, 15_000);
    return () => {
      window.removeEventListener("jaunt:invoices", load);
      clearInterval(t);
    };
  }, []);

  function backup() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ jaunt: "invoices", invoices: read() }, null, 1)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "jaunt-invoices.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function open(file?: File) {
    if (!file) return;
    try {
      const v = JSON.parse(await file.text()) as { invoices?: unknown[] };
      const good = (v.invoices ?? []).filter(valid).map((s) => ({ chainId: s.chainId, id: s.id, note: s.note.slice(0, 140), secret: s.secret && String(s.secret).slice(0, 32), createdAt: Number(s.createdAt) || 0 }));
      if (!good.length) throw new Error();
      add(good);
      setMessage(`${good.length} invoice${good.length === 1 ? "" : "s"} opened.`);
    } catch {
      setMessage("That isn't a Jaunt backup file.");
    }
  }

  const now = Date.now() / 1000;
  return (
    <section className="card">
      <h2>Your invoices</h2>
      <p className="muted small">{rows.length ? "Kept in this browser only. Save a backup to open them on another device." : "Invoices you make in this browser show up here."}</p>
      {rows.length > 0 && (
        <dl className="rows">
          {rows.map((r) => {
            const c = CHAINS[r.chainId];
            const st = !r.inv ? "Checking" : r.inv.paid ? "Paid" : Number(r.inv.expiry) < now ? "Expired" : "Open";
            return (
              <div key={`${r.chainId}:${r.id}`}>
                <dt>
                  {invoiceName(r.id)} · {c.live ? c.label : "Test only"}
                </dt>
                <dd>
                  {r.inv && (
                    <>
                      {fmtAmount(r.inv.amount, c.tokenDecimals)} {c.tokenSymbol} · due {fmtDate(r.inv.expiry)} ·{" "}
                    </>
                  )}
                  <span className={st === "Paid" ? "tag ok" : st === "Expired" ? "tag bad" : "tag"}>{st}</span>
                  {r.note && <span className="muted small"> {r.note}</span>} <a href={payPath(c.key, r.id, r.note, r.secret)}>Pay link</a>
                  {r.inv?.paid && (
                    <details>
                      <summary>Receipt</summary>
                      <dl className="rows">
                        <PaidRows chainId={r.chainId} id={r.id} invoice={r.inv} />
                      </dl>
                      <ReceiptDownload chain={c} id={r.id} invoice={r.inv} note={r.note || undefined} checkUrl={async () => `${window.location.origin}/pay/${c.key}/${r.id}`} />
                    </details>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      <div className="inline">
        {rows.length > 0 && (
          <button className="btn" onClick={backup}>
            Save a backup
          </button>
        )}
        <label className="btn">
          Open a backup
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => (void open(e.target.files?.[0]), (e.target.value = ""))} />
        </label>
      </div>
      {message && (
        <p className="small" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
