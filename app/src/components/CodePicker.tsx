"use client";
import { PayCodeInput } from "./PayCodeInput";
import type { KeptCode } from "@/lib/codestore";

const tail = (c: KeptCode) => `ends in ${c.code.slice(-4)}`;

/** Shown when this browser keeps more than one pay code for an invoice: which one is in use, and a way to switch. */
export function CodePicker({ codes, value, onPick, about }: { codes: KeptCode[]; value?: string; onPick: (id: string) => void; about?: (c: KeptCode) => string | undefined }) {
  if (codes.length < 2) return null;
  return (
    <section className="card">
      <label className="field">
        <span>Pay code in use</span>
        <select value={value ?? ""} onChange={(e) => onPick(e.target.value)}>
          {codes.map((c) => (
            <option key={c.id} value={c.id}>
              {[c.demo ? "Second payer (demo)" : "Pay code", tail(c)].join(", ")}
              {about?.(c) ? `: ${about(c)}` : ""}
            </option>
          ))}
        </select>
        <small>This browser keeps {codes.length} pay codes for this invoice, one for each payment.</small>
      </label>
    </section>
  );
}

/** For a code saved somewhere else. */
export function OtherCode({ onCode, error }: { onCode: (code: string) => void; error?: string }) {
  return (
    <details>
      <summary>Use a different pay code</summary>
      <PayCodeInput onCode={onCode} error={error} />
    </details>
  );
}
