"use client";

import { useEffect, useRef, useState } from "react";

export type Stat = { value: string; unit: string; note?: string };

/** Counts a number like "1,916" up from zero, keeping its separators. */
function CountUp({ value, run }: { value: string; run: boolean }) {
  const target = Number(value.replace(/[^0-9.]/g, ""));
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (!run || !Number.isFinite(target) || target === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const dur = 1400;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 4);
      setShown(Math.round(target * eased).toLocaleString("en-US"));
      if (p < 1) raf = requestAnimationFrame(tick);
      else setShown(value);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run, target, value]);
  return <>{shown}</>;
}

/** Big light-weight numbers; a spotlight moves across them (held still under reduced motion). */
export function Stats({ items }: { items: Stat[] }) {
  const [on, setOn] = useState(0);
  const [seen, setSeen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.4 });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setOn((i) => (i + 1) % items.length), 2600);
    return () => clearInterval(t);
  }, [items.length, seen]);
  return (
    <div ref={ref} className="stats" style={{ ["--n" as string]: items.length, ["--on" as string]: on }}>
      <span className="stats-indicator" aria-hidden />
      {items.map((s, i) => (
        <div key={s.unit} className={i === on ? "stat lit" : "stat"} onMouseEnter={() => setOn(i)}>
          <b className="tnum">
            <span aria-hidden>
              <CountUp value={s.value} run={seen} />
            </span>
            <span className="sr-only">{s.value}</span>
          </b>
          <span>{s.unit}</span>
          {s.note && <small>{s.note}</small>}
        </div>
      ))}
    </div>
  );
}
