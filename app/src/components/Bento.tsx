"use client";

import { useEffect, useState } from "react";
import { Arrow } from "./Arrow";

/** Cycles through n states every `ms`, unless the visitor prefers reduced motion (then stays on `rest`). */
function useCycle(n: number, ms: number, rest: number) {
  const [i, setI] = useState(rest);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setI(0);
    const t = setInterval(() => setI((x) => (x + 1) % n), ms);
    return () => clearInterval(t);
  }, [n, ms, rest]);
  return i;
}

// ── Mocks: the product drawn in HTML. Kite Studio is a fictional merchant. ──

function InvoiceMock() {
  const s = useCycle(2, 2600, 1);
  return (
    <div className="mock mock-invoice" aria-hidden>
      <div className="mock-row">
        <span className="mock-merchant">
          <i className="mock-logo">K</i>Kite Studio
        </span>
        <span className={s ? "pill pill-paid" : "pill"}>{s ? "Paid" : "Open"}</span>
      </div>
      <div className="mock-label">Invoice #118 · Logo design</div>
      <div className="mock-amount">25.00 USDT</div>
      <dl className="mock-dl">
        <div>
          <dt>Network</dt>
          <dd>BNB Chain</dd>
        </div>
        <div>
          <dt>Due</dt>
          <dd>23 Dec</dd>
        </div>
        <div>
          <dt>Note on chain</dt>
          <dd className="mono">0x9f3a…e1c4</dd>
        </div>
      </dl>
    </div>
  );
}

function PayCodeMock() {
  const s = useCycle(2, 2200, 1);
  return (
    <div className="mock" aria-hidden>
      <div className="mock-label">Your pay code · keep it</div>
      <div className="mock-code">jaunt2-7f3a91c2-…-c09e</div>
      <div className="mock-check">
        <i className={s ? "box on" : "box"} />I saved it
      </div>
    </div>
  );
}

function QuoteMock({ zec }: { zec: string }) {
  return (
    <div className="mock" aria-hidden>
      <div className="mock-swap">
        <div>
          <div className="mock-label">You send</div>
          <div className="mock-big">{zec} ZEC</div>
          <div className="mock-sub">from shielded funds</div>
        </div>
        <Arrow />
        <div>
          <div className="mock-label">Merchant gets</div>
          <div className="mock-big">25.00 USDT</div>
          <div className="mock-sub">+ 0.02 tip, at most</div>
        </div>
      </div>
      <div className="mock-foot">NEAR Intents · exact output</div>
    </div>
  );
}

function TrackerMock() {
  const s = useCycle(4, 1500, 3);
  const steps = ["ZEC swap", "Jaunt address funded", "Invoice paid"];
  return (
    <ol className="mock mock-track" aria-hidden>
      {steps.map((t, i) => (
        <li key={t} className={i < s ? "done" : i === s ? "now" : ""}>
          <i />
          {t}
        </li>
      ))}
    </ol>
  );
}

function ProofMock() {
  return (
    <div className="mock" aria-hidden>
      <div className="mock-label">Check phrase</div>
      <div className="mock-code">“order 118, Dec 20”</div>
      <div className="mock-row">
        <span className="mono small">verifyReceipt(118, …)</span>
        <span className="pill pill-paid">Valid</span>
      </div>
    </div>
  );
}

type Card = {
  id: string;
  span: 2 | 3 | 4;
  title: string;
  run: string;
  mock: (p: { zec: string }) => React.ReactNode;
  sheet: { points: string[]; stat: [string, string]; primary: [string, string]; secondary: [string, string] };
};

const CARDS: Card[] = [
  {
    id: "invoice",
    span: 4,
    title: "Invoice.",
    run: "A merchant bills in USDT on BNB Chain and shares a link. Only a hash of the note goes on chain.",
    mock: () => <InvoiceMock />,
    sheet: {
      points: ["One transaction from the merchant's wallet, or none with the testnet demo", "The note travels after # in the link, so no server logs it", "The pay page checks the note against the on-chain hash", "A merchant list shows each invoice's live status"],
      stat: ["< $0.01", "to create an invoice on BNB Chain"],
      primary: ["Create an invoice", "/app"],
      secondary: ["See the contract", "https://github.com/phoenix-2203/JAUNT/blob/main/contracts/contracts/InvoiceBook.sol"],
    },
  },
  {
    id: "code",
    span: 2,
    title: "Pay code.",
    run: "Made in the payer's browser. One secret, two keys: one gets the money back, one proves the payment.",
    mock: () => <PayCodeMock />,
    sheet: {
      points: ["32 random bytes from the browser's secure random source", "Only the two key addresses ever leave the browser", "Keeping it in the browser is optional", "Restoring it shows the same payment again, never a second address"],
      stat: ["256-bit", "secret per payment"],
      primary: ["Try it", "/app"],
      secondary: ["Read PRIVACY.md", "https://github.com/phoenix-2203/JAUNT/blob/main/PRIVACY.md"],
    },
  },
  {
    id: "quote",
    span: 2,
    title: "Exact quote.",
    run: "NEAR Intents delivers exactly the invoice plus the tip. The browser refuses a quote for any other address or amount.",
    mock: ({ zec }) => <QuoteMock zec={zec} />,
    sheet: {
      points: ["Live exact-output quote from the 1Click API", "Pay with Noir in one click, or by ZIP-321 QR", "A failed swap refunds your ZEC to a one-time shielded address", "Quotes whose fees could land short are refused"],
      stat: ["1–4 min", "from ZEC sent to invoice paid, in four real payments"],
      primary: ["Get a live quote", "/app"],
      secondary: ["1Click API", "https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api"],
    },
  },
  {
    id: "track",
    span: 2,
    title: "Paid, step by step.",
    run: "Once the USDT lands, an executor runs the payment and keeps a 0.02 tip. Anyone else may run it too.",
    mock: () => <TrackerMock />,
    sheet: {
      points: ["The one-time address can only pay the committed invoice", "No owner, admin, pause or upgrade path", "Money that can't pay goes back on the payer's signature", "Stuck money is the payer's alone until 90 days after the due date"],
      stat: ["317,427", "gas to settle through a new address"],
      primary: ["Watch it on testnet", "/app"],
      secondary: ["See the factory", "https://github.com/phoenix-2203/JAUNT/blob/main/contracts/contracts/JauntFactory.sol"],
    },
  },
  {
    id: "proof",
    span: 2,
    title: "Receipt.",
    run: "The payer signs a merchant's check phrase. Anyone can verify it on chain, and no wallet is shown.",
    mock: () => <ProofMock />,
    sheet: {
      points: ["The invoice stores only a commitment to the receipt key", "A fresh phrase stops an old proof being replayed", "A wrong pay code is told it didn't pay", "Verification is a read-only contract call"],
      stat: ["1 call", "verifyReceipt, read-only"],
      primary: ["Prove a payment", "/app"],
      secondary: ["Read CLAIMS.md", "https://github.com/phoenix-2203/JAUNT/blob/main/CLAIMS.md"],
    },
  },
];

export function Bento({ zec }: { zec: string }) {
  const [open, setOpen] = useState<string>();
  return (
    <div className="bento">
      {CARDS.map((c, i) => {
        const isOpen = open === c.id;
        return (
          <article key={c.id} className={`bento-card span-${c.span}${isOpen ? " open" : ""}`} id={`card-${c.id}`} data-reveal style={{ ["--i" as string]: i % 3 }}>
            <p className="run">
              <b>{c.title}</b> {c.run}
            </p>
            <div className="bento-mock">{c.mock({ zec })}</div>
            <button className="expand" aria-expanded={isOpen} aria-controls={`sheet-${c.id}`} onClick={() => setOpen(isOpen ? undefined : c.id)}>
              <span className="sr-only">{isOpen ? `Close ${c.title}` : `More about ${c.title}`}</span>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
                <path d="M7 2 V12 M2 7 H12" className={isOpen ? "x" : ""} />
              </svg>
            </button>
            {isOpen && (
              <div className="sheet" id={`sheet-${c.id}`}>
                <ul>
                  {c.sheet.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <div className="sheet-stat">
                  <b>{c.sheet.stat[0]}</b>
                  <span>{c.sheet.stat[1]}</span>
                </div>
                <div className="pair">
                  <a className="btn primary" href={c.sheet.primary[1]}>
                    {c.sheet.primary[0]} <Arrow />
                  </a>
                  <a className="btn" href={c.sheet.secondary[1]}>
                    {c.sheet.secondary[0]} <Arrow />
                  </a>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
