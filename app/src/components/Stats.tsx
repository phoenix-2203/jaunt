"use client";

import { useEffect, useState } from "react";

export type Stat = { value: string; unit: string; note?: string };

/** Big light-weight numbers; a spotlight moves across them (held still under reduced motion). */
export function Stats({ items }: { items: Stat[] }) {
  const [on, setOn] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setOn((i) => (i + 1) % items.length), 2600);
    return () => clearInterval(t);
  }, [items.length]);
  return (
    <div className="stats" style={{ ["--n" as string]: items.length, ["--on" as string]: on }}>
      <span className="stats-indicator" aria-hidden />
      {items.map((s, i) => (
        <div key={s.unit} className={i === on ? "stat lit" : "stat"} onMouseEnter={() => setOn(i)}>
          <b>{s.value}</b>
          <span>{s.unit}</span>
          {s.note && <small>{s.note}</small>}
        </div>
      ))}
    </div>
  );
}
