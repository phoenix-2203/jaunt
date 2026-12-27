"use client";

import { useEffect, useState } from "react";
import type { JauntChain } from "@/lib/chains";
import type { Invoice } from "@/lib/invoice";
import { settlementOf } from "@/lib/settlement";

/** Two buttons that make a receipt in this browser. The code that draws it loads when one is pressed. */
export function ReceiptDownload({ chain, id, invoice, note, checkUrl }: { chain: JauntChain; id: string; invoice: Invoice; note?: string; checkUrl: () => Promise<string> }) {
  const [busy, setBusy] = useState<"pdf" | "png">();
  const [error, setError] = useState("");
  // Look the payment up early, so the button doesn't keep anyone waiting. The answer is then kept here.
  useEffect(() => void settlementOf(chain, id, invoice), [chain, id, invoice]);

  async function get(as: "pdf" | "png") {
    setBusy(as);
    setError("");
    try {
      const [{ receiptFile, save }, settled, url] = await Promise.all([import("@/lib/receiptfile"), settlementOf(chain, id, invoice, true), checkUrl()]);
      const { blob, name } = await receiptFile({ chain, invoice, id, note, settled, checkUrl: url }, as);
      save(blob, name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <div className="inline">
        <button className="btn primary" disabled={Boolean(busy)} onClick={() => get("pdf")}>
          {busy === "pdf" ? "Making it…" : "Download PDF"}
        </button>
        <button className="btn" disabled={Boolean(busy)} onClick={() => get("png")}>
          {busy === "png" ? "Making it…" : "Download image"}
        </button>
      </div>
      {error && <p className="notice danger">{error}</p>}
    </>
  );
}
