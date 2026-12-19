"use client";

import { useEffect, useState } from "react";
import { CHAINS, isDeployed } from "@/lib/chains";
import { readInvoice, type Invoice } from "@/lib/invoice";
import { fmtAmount, fmtDate } from "@/lib/format";

export type SavedInvoice = { chainId: 56 | 97; id: string; note: string; createdAt: number };
const KEY = "jaunt:merchant:invoices";

export function saveInvoice(s: SavedInvoice) {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as SavedInvoice[];
    list.unshift(s);
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 100)));
    window.dispatchEvent(new Event("jaunt:invoices"));
  } catch {
    /* storage blocked */
  }
}

/** Invoices this browser created, with their live status from chain. Nothing is stored on a server. */
export function MyInvoices() {
  const [rows, setRows] = useState<(SavedInvoice & { inv?: Invoice })[]>([]);
  useEffect(() => {
    const load = async () => {
      let list: SavedInvoice[] = [];
      try {
        list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      } catch {
        /* ignore */
      }
      const withState = await Promise.all(
        list.map(async (s) => {
          const c = CHAINS[s.chainId];
          if (!isDeployed(c)) return s;
          return { ...s, inv: await readInvoice(c, c.book, BigInt(s.id)).catch(() => undefined) };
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
  if (!rows.length) return null;
  const now = Date.now() / 1000;
  return (
    <section className="card">
      <h2>Your invoices</h2>
      <p className="muted small">Kept in this browser only. Status is read live from the chain.</p>
      <dl className="rows">
        {rows.map((r) => {
          const c = CHAINS[r.chainId];
          const st = !r.inv ? "Unknown" : r.inv.paid ? "Paid" : Number(r.inv.expiry) < now ? "Expired" : "Open";
          return (
            <div key={`${r.chainId}:${r.id}`}>
              <dt>
                #{r.id} · {c.label}
              </dt>
              <dd>
                {r.inv && (
                  <>
                    {fmtAmount(r.inv.amount, c.tokenDecimals)} {c.tokenSymbol} · due {fmtDate(r.inv.expiry)} ·{" "}
                  </>
                )}
                <span className={st === "Paid" ? "tag ok" : st === "Expired" ? "tag bad" : "tag"}>{st}</span>
                {r.note && <span className="muted small"> {r.note}</span>}{" "}
                <a href={`/pay/${c.key}/${r.id}${r.note ? `#n=${encodeURIComponent(r.note)}` : ""}`}>Pay link</a>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
