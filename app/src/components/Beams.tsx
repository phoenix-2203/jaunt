/*
 * The hero's signature visual: arrival lights. Beams rise from behind the board and sweep slowly,
 * ZEC gold to paid green. Pure CSS, server-rendered; under reduced motion the beams hold still.
 */
const BEAMS = [
  { a: -58, c: "a", d: 1.0, w: 1.0 },
  { a: -36, c: "b", d: 1.35, w: 0.8 },
  { a: -16, c: "d", d: 0.85, w: 1.1 },
  { a: 4, c: "b", d: 1.2, w: 0.9 },
  { a: 22, c: "c", d: 0.95, w: 1.2 },
  { a: 40, c: "a", d: 1.5, w: 0.85 },
  { a: 60, c: "b", d: 1.1, w: 1.0 },
];

export function Beams() {
  return (
    <div className="beams" aria-hidden>
      <div className="beams-rig">
        {BEAMS.map((b, i) => (
          <span
            key={i}
            className={`beam beam-${b.c}`}
            style={{ ["--a" as string]: `${b.a}deg`, ["--k" as string]: b.d, ["--w" as string]: b.w, ["--i" as string]: i }}
          >
            <i />
          </span>
        ))}
        <span className="beams-source" />
      </div>
      <div className="dust">
        {Array.from({ length: 18 }, (_, i) => (
          <i key={i} style={{ ["--x" as string]: `${(i * 37) % 100}%`, ["--k" as string]: 0.6 + ((i * 13) % 10) / 10, ["--i" as string]: i }} />
        ))}
      </div>
    </div>
  );
}
