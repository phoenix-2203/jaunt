"use client";

/** A number drawn digit by digit in tabular figures; changed digits roll (only without reduced motion). */
export function RollingNumber({ value, label }: { value: string; label: string }) {
  return (
    <span className="roll" aria-label={label} role="img">
      {[...value].map((ch, i) =>
        /\d/.test(ch) ? (
          <span key={i} className="roll-digit" aria-hidden>
            <span className="roll-strip" style={{ transform: `translateY(${-Number(ch) * 10}%)` }}>
              {"0123456789".split("").map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={i} className="roll-sep" aria-hidden>
            {ch}
          </span>
        ),
      )}
    </span>
  );
}
