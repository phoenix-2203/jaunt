"use client";
import { useState } from "react";

export function PayCodeInput({ onCode, error }: { onCode: (code: string) => void; error?: string }) {
  const [v, setV] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        onCode(v);
      }}
    >
      <label className="field">
        <span>Your pay code</span>
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="jaunt1-…" autoComplete="off" spellCheck={false} />
        <small>It stays in this browser. Nothing is sent anywhere until you sign.</small>
      </label>
      <div>
        <button className="btn primary" type="submit">
          Use pay code
        </button>
      </div>
      {error && <p className="notice danger">{error}</p>}
    </form>
  );
}
