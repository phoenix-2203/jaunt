"use client";

import { useEffect, useRef, useState } from "react";
import type { BoardRow } from "@/lib/board";

const GLYPHS = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789#.";

type Rate = { usd: number; zecIn: string; zecInUsd?: string; usdtOut: string; seconds: number; at: string };

/** One split-flap cell. When its character changes, it flips (skipped under reduced motion via CSS). */
function Flap({ ch, delay }: { ch: string; delay: number }) {
  const [shown, setShown] = useState(ch);
  const [flip, setFlip] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      setShown(ch);
      // Boot: like a real board, each cell rattles through a few characters before it settles.
      if (ch === " " || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const timers: ReturnType<typeof setTimeout>[] = [];
      const spins = 3 + Math.floor(Math.random() * 4);
      for (let k = 0; k <= spins; k++) {
        timers.push(
          setTimeout(() => {
            setShown(k === spins ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]);
            setFlip(k !== spins);
          }, delay + k * 70),
        );
      }
      return () => timers.forEach(clearTimeout);
    }
    if (ch === shown) return;
    const t = setTimeout(() => {
      setFlip(true);
      setTimeout(() => {
        setShown(ch);
        setFlip(false);
      }, 180);
    }, delay);
    return () => clearTimeout(t);
  }, [ch, delay, shown]);
  return (
    <i className={flip ? "flap flipping" : "flap"} aria-hidden>
      {shown === " " ? "\u00a0" : shown}
    </i>
  );
}

function Cells({ text, width, label, col, at = 0 }: { text: string; width: number; label: string; col: string; at?: number }) {
  const padded = text.toUpperCase().padEnd(width, " ").slice(0, width);
  return (
    <>
      <span className={`cells c-${col}`} aria-hidden>
        {[...padded].map((c, i) => (
          <Flap key={i} ch={c} delay={at + i * 35} />
        ))}
      </span>
      <span className="sr-only">{label}</span>
    </>
  );
}

const AMOUNTS = [10, 25, 100, 250];

export function Board({ initialRows = [], initialRate }: { initialRows?: BoardRow[]; initialRate?: Rate }) {
  const [rows, setRows] = useState<BoardRow[]>(initialRows);
  const [usd, setUsd] = useState(25);
  const [rate, setRate] = useState<Rate | undefined>(initialRate);
  const [err, setErr] = useState("");

  useEffect(() => {
    const load = () =>
      fetch("/api/board")
        .then((r) => r.json())
        .then((b) => setRows(b.rows ?? []))
        .catch(() => setErr("Board offline"));
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch(`/api/rate?usd=${usd}`)
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((b) => live && setRate(b))
        .catch(() => live && setErr("Quote unavailable right now"));
    if (usd !== 25 || !initialRate) load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usd]);

  const quoteRow: BoardRow | undefined = rate
    ? { kind: "quote", from: "ZEC", to: `PAY ${usd} USDT`, amount: Number(rate.zecIn).toFixed(4), eta: `${Math.max(1, Math.round(rate.seconds / 60))}M`, status: "LIVE", chain: "mainnet" }
    : undefined;
  const list = [quoteRow, ...rows.filter((r) => r.kind === "invoice")].filter(Boolean).slice(0, 4) as BoardRow[];

  return (
    <div className="board" aria-label="Jaunt departure board">
      <div className="board-head">
        <span>From</span>
        <span>To</span>
        <span>ZEC / USDT</span>
        <span>ETA</span>
        <span>Status</span>
      </div>
      {list.length === 0 && <p className="board-empty">{err || "Reading the board…"}</p>}
      {list.map((r, i) => {
        const inner = (
          <>
            <Cells col="from" text={r.from} width={3} label={`from ${r.from}`} at={i * 140} />
            <Cells col="to" text={r.to} width={13} label={`to ${r.to}`} at={i * 140 + 100} />
            <Cells col="amt" text={r.amount} width={7} label={`amount ${r.amount}`} at={i * 140 + 450} />
            <Cells col="eta" text={r.eta} width={3} label={r.eta ? `eta ${r.eta}` : "arrived"} at={i * 140 + 650} />
            <span className={`status s-${r.status.toLowerCase()}`}>{r.status === "LIVE" ? "Live quote" : r.status === "PAID" ? "Paid" : r.status === "OPEN" ? "Open" : "Expired"}</span>
          </>
        );
        return r.href ? (
          <a key={`${r.to}-${i}`} className="board-row" href={r.href}>
            {inner}
          </a>
        ) : (
          <div key={`q-${i}`} className="board-row">
            {inner}
          </div>
        );
      })}
      <div className="board-foot">
        <div className="amounts" role="radiogroup" aria-label="Invoice amount for the live quote">
          {AMOUNTS.map((a) => (
            <button key={a} role="radio" aria-checked={usd === a} className={usd === a ? "chip on" : "chip"} onClick={() => setUsd(a)}>
              {a} USDT
            </button>
          ))}
        </div>
        <span className="board-note">
          {rate ? (
            <>
              Pay a {usd} USDT invoice with <b>{rate.zecIn} ZEC</b>
              {rate.zecInUsd ? ` (≈ $${Number(rate.zecInUsd).toFixed(2)})` : ""}. Live NEAR Intents quote, mainnet. Invoice rows: BNB testnet.
            </>
          ) : (
            "Fetching a live NEAR Intents quote…"
          )}
        </span>
      </div>
    </div>
  );
}
