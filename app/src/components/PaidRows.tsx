"use client";

import { useEffect, useState } from "react";
import { CHAINS } from "@/lib/chains";
import { fmtDate, short } from "@/lib/format";
import type { Invoice } from "@/lib/invoice";
import { NOT_FOUND, settlementOf, type Settlement } from "@/lib/settlement";

/** Rows for a facts list: when a paid invoice was paid, and the transaction. */
export function PaidRows({ chainId, id, invoice }: { chainId: 56 | 97; id: string; invoice: Invoice }) {
  const chain = CHAINS[chainId];
  const [found, setFound] = useState<Settlement | null>();
  useEffect(() => {
    let live = true;
    void settlementOf(chain, id, invoice, true).then((s) => live && setFound(s ?? null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once: a payment doesn't change
  }, [chain, id]);
  // undefined while looking, null when it isn't available
  if (!found)
    return (
      <div>
        <dt>Payment</dt>
        <dd>{found === null ? `${NOT_FOUND}.` : "Finding the transaction…"}</dd>
      </div>
    );
  return (
    <>
      <div>
        <dt>Paid on</dt>
        <dd>{fmtDate(found.time)}</dd>
      </div>
      <div>
        <dt>Transaction</dt>
        <dd className="mono">
          <a href={`${chain.explorer}/tx/${found.tx}`} target="_blank" rel="noreferrer">
            {short(found.tx, 14)}
          </a>
        </dd>
      </div>
    </>
  );
}
