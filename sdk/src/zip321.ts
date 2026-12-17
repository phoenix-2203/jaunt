import { ZEC_DECIMALS } from "./constants.ts";

/** Formats zatoshis (1e-8 ZEC) as a ZIP-321 decimal amount, without trailing zeros. */
export function formatZec(zatoshis: bigint): string {
  if (zatoshis < 0n) throw new Error("negative amount");
  const base = 10n ** BigInt(ZEC_DECIMALS);
  const whole = zatoshis / base;
  const frac = (zatoshis % base).toString().padStart(ZEC_DECIMALS, "0").replace(/0+$/, "");
  return frac.length ? `${whole}.${frac}` : whole.toString();
}

/**
 * A ZIP-321 payment URI any Zcash wallet can scan, e.g. for a 1Click deposit address.
 * Memos are omitted: 1Click deposit addresses are transparent and transparent outputs carry no memo.
 */
export function zip321Uri(address: string, zatoshis: bigint, label?: string): string {
  if (!address) throw new Error("address required");
  const params = new URLSearchParams({ amount: formatZec(zatoshis) });
  if (label) params.set("label", label);
  return `zcash:${address}?${params.toString().replace(/\+/g, "%20")}`;
}
