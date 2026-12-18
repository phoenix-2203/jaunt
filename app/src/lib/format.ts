import { formatUnits } from "viem";

/** Token amount in real units with at most `dp` decimals, trailing zeros trimmed past 2. */
export function fmtAmount(v: bigint, decimals: number, dp = 2): string {
  const s = formatUnits(v, decimals);
  const [w, f = ""] = s.split(".");
  const frac = f.slice(0, dp).padEnd(2, "0").replace(/(\d{2})0+$/, "$1");
  return `${Number(w).toLocaleString("en-US")}.${frac}`;
}

export function short(a: string, n = 6): string {
  return a.length > 2 * n + 2 ? `${a.slice(0, n)}…${a.slice(-4)}` : a;
}

export function fmtDate(unix: bigint | number): string {
  return new Date(Number(unix) * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function fmtDuration(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}
