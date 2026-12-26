import { RESCUE } from "@/data/proof";

const BSC = "https://bscscan.com/tx/";
const ZCASH = "https://blockchair.com/zcash/transaction/";

/** The frosted band: one real invoice, paid twice on mainnet, and how the second payment came back. */
const STEPS = [
  { who: "First payer", pill: "Paid", tone: "pill pill-paid", amount: "1.50 USDT", text: "Sent ZEC. The merchant is paid in full.", href: `${BSC}${RESCUE.firstPaid}` },
  { who: "Second payer", pill: "Duplicate", tone: "pill pill-warn", amount: "1.52 USDT", text: "Same invoice. It can't be paid twice, so the money waits.", href: `${BSC}${RESCUE.secondLanded}` },
  { who: "Taken back", pill: "Shielded", tone: "pill pill-paid", amount: "0.0015 ZEC", text: "One pay code, no BNB. Back in the shielded pool.", href: `${ZCASH}${RESCUE.backZec}` },
];

export function FrostRescue() {
  return (
    <div className="frost">
      <div className="frost-blobs" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <div className="frost-glass" aria-hidden />
      <ol className="frost-cards">
        {STEPS.map((s, i) => (
          <li key={s.who} style={{ ["--i" as string]: i }}>
            <a href={s.href} target="_blank" rel="noreferrer">
              <span className="fc-top">
                <span>{s.who}</span>
                <span className={s.tone}>{s.pill}</span>
              </span>
              <span className="fc-amt">{s.amount}</span>
              <span className="fc-meta">{s.text}</span>
            </a>
          </li>
        ))}
      </ol>
      <p className="frost-note">
        Our own test with real money on BNB Smart Chain, 26 December 2026. <a href="/proof">Check every transaction</a>
      </p>
    </div>
  );
}
