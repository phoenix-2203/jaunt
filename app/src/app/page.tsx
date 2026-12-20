import type { Metadata } from "next";
import { Board } from "@/components/Board";
import { CHAINS } from "@/lib/chains";
import { RUNS, TESTS } from "@/data/proof";
import { short } from "@/lib/format";

export const metadata: Metadata = {
  title: { absolute: "Jaunt · Pay BNB Chain invoices from shielded ZEC" },
};

const REPO = "https://github.com/phoenix-2203/JAUNT";
const t = CHAINS[97];

export default function Home() {
  const run = RUNS[0];
  return (
    <main className="landing">
      {/* Hero: the live board is the product */}
      <section className="hero wrap">
        <p className="eyebrow">
          <span className="rule" aria-hidden /> Shielded ZEC → BNB Chain · live on testnet, live quotes from NEAR Intents
        </p>
        <h1>
          Shielded ZEC departs.
          <br />
          <span className="paid-text">BNB Chain invoice arrives paid.</span>
        </h1>
        <div className="hero-grid">
          <p className="lede">
            Pay anyone who bills in USDT on BNB Chain, straight from your shielded ZEC. Noir Wallet sends it, NEAR Intents swaps it into the exact amount, and a one-time Jaunt
            address pays the invoice. The merchant is paid on chain. Your wallet is never part of it.
          </p>
          <div className="hero-cta">
            <a className="btn primary big" href="/app">
              Try it with no wallet
            </a>
            <a className="btn big" href="#how">
              How it works
            </a>
            <ul className="ticks">
              <li>No wallet needed for the demo</li>
              <li>Nobody holds your money but the contract</li>
              <li>Open source, {TESTS.solidity + TESTS.node + TESTS.sdk} tests</li>
            </ul>
          </div>
        </div>
        <Board />
      </section>

      {/* Problem */}
      <section className="band">
        <div className="wrap split">
          <div>
            <p className="num">§ 01 · The problem</p>
            <h2>Paying from the shielded pool today means leaving it.</h2>
          </div>
          <div className="prose">
            <p>
              Say you hold shielded ZEC and a designer invoices you 25 USDT on BNB Chain. Today you unshield to an exchange or bridge and pay from an EVM wallet, which ties
              that wallet, its balance and its history to the payment for good. Swapping straight to the merchant's address is better, but then nothing says which invoice it
              settled, nothing gets the money back if it lands late, and the merchant matches payments by hand.
            </p>
            <dl className="facts">
              <div>
                <dt>~4.94M ZEC</dt>
                <dd>
                  sat in Zcash's shielded pool at the end of Q3 2026 (
                  <a href="https://messari.io/report/zcash-token-holder-report-q3-2026" target="_blank" rel="noreferrer">
                    Messari
                  </a>
                  ). Every one of them is a potential private payer.
                </dd>
              </div>
              <div>
                <dt>~8 min</dt>
                <dd>
                  for NEAR Intents to turn ZEC into an exact amount of USDT on BNB Chain, from its live quote (
                  <a href="https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api" target="_blank" rel="noreferrer">
                    1Click API
                  </a>
                  ).
                </dd>
              </div>
              <div>
                <dt>~$0.01</dt>
                <dd>of BNB Chain gas to settle an invoice through a fresh Jaunt address (317,427 gas at 0.05 gwei, measured on a mainnet fork).</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="wrap">
        <p className="num">§ 02 · How it works</p>
        <h2>One payment, from the shielded pool to a paid invoice.</h2>
        <ol className="steps">
          <li>
            <b>Merchant creates an invoice</b>
            <span>On BNB Chain, in the InvoiceBook contract. Only a hash of the note goes on chain.</span>
            <em>InvoiceBook · BNB Chain</em>
          </li>
          <li>
            <b>Payer makes a pay code</b>
            <span>In the browser. It derives two keys: one to get the money back, one to prove the payment.</span>
            <em>Jaunt SDK · your browser</em>
          </li>
          <li>
            <b>A one-time Jaunt address</b>
            <span>Computed from the exact invoice and the payer's key. Money sent there can only pay that invoice, or go back on the payer's signature.</span>
            <em>JauntFactory · CREATE2</em>
          </li>
          <li>
            <b>Noir sends exact ZEC</b>
            <span>From shielded funds, to a NEAR Intents deposit. It delivers exactly the invoice plus a 0.02 USDT tip.</span>
            <em>Noir Wallet · NEAR Intents 1Click</em>
          </li>
          <li>
            <b>Paid, and provable</b>
            <span>An executor runs the payment and keeps the tip. Later, the pay code proves you paid, without showing a wallet.</span>
            <em>Executor · InvoiceBook.verifyReceipt</em>
          </li>
        </ol>
      </section>

      {/* How to use */}
      <section className="band">
        <div className="wrap">
          <p className="num">§ 03 · Use it</p>
          <h2>Three steps, two people.</h2>
          <div className="use">
            <div>
              <span className="tag-mono">Merchant</span>
              <h3>Create and share</h3>
              <p>Amount, a note, a due date. You get a link and a QR code.</p>
              <div className="snip">
                <span>Invoice #2 is live</span>
                <code>jauntpay.vercel.app/pay/…/2#n=Logo design</code>
              </div>
            </div>
            <div>
              <span className="tag-mono">Payer</span>
              <h3>Pay with Noir</h3>
              <p>Save your pay code, click once, approve in Noir. Or scan the QR with any Zcash wallet.</p>
              <div className="snip">
                <span>Your pay code · keep it</span>
                <code>jaunt1-7f3a91c2-…-c09e</code>
              </div>
            </div>
            <div>
              <span className="tag-mono">Either</span>
              <h3>Check it</h3>
              <p>The merchant sees "Paid". The payer can sign a proof anyone can check on chain.</p>
              <div className="snip">
                <span className="s-paid status">Valid</span>
                <code>verifyReceipt(2, "order 118") → true</code>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Who it's for */}
      <section className="wrap">
        <p className="num">§ 04 · Who it's for</p>
        <h2>For anyone who holds ZEC and owes USDT.</h2>
        <ul className="who">
          <li>
            <b>Freelancers and agencies</b> invoicing in USDT on BNB Chain, who'd take payment from private clients without asking them to unshield.
          </li>
          <li>
            <b>ZEC holders</b> paying bills, subscriptions or a contractor, without linking their savings to the purchase.
          </li>
          <li>
            <b>Shops and services on BNB Chain</b> that want a ZEC option with no new tokens to manage: they receive BSC-USD.
          </li>
          <li>
            <b>DAOs and grant programs</b> collecting contributions or fees, where donors may not want their wallets public.
          </li>
          <li>
            <b>Builders</b> who need "pay from ZEC" in their own app: the SDK predicts the address, gets the quote and builds the QR.
          </li>
        </ul>
      </section>

      {/* Compare */}
      <section className="band">
        <div className="wrap">
          <p className="num">§ 05 · Compared</p>
          <h2>What changes, and what doesn't.</h2>
          <div className="table-wrap">
            <table className="compare">
              <thead>
                <tr>
                  <th />
                  <th>Unshield, pay from an EVM wallet</th>
                  <th>Swap straight to the merchant</th>
                  <th>Jaunt</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Payer's wallet linked to the payment</td>
                  <td>Yes</td>
                  <td>No</td>
                  <td className="yes">No</td>
                </tr>
                <tr>
                  <td>Settles a specific invoice on chain</td>
                  <td>Yes</td>
                  <td>No</td>
                  <td className="yes">Yes</td>
                </tr>
                <tr>
                  <td>Money back if it lands late or wrong</td>
                  <td>From your own wallet</td>
                  <td>No</td>
                  <td className="yes">Pay code, no BNB needed</td>
                </tr>
                <tr>
                  <td>Payer can prove they paid</td>
                  <td>By showing the wallet</td>
                  <td>No</td>
                  <td className="yes">Signature with the pay code</td>
                </tr>
                <tr>
                  <td>Swap timing and amount public</td>
                  <td>Yes</td>
                  <td>Yes</td>
                  <td>Yes. Jaunt doesn't hide this.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Proof */}
      <section className="proof-band">
        <div className="wrap">
          <p className="num">§ 06 · Proof</p>
          <h2>Don't take our word for it.</h2>
          <div className="proof-grid">
            <div>
              <b>{TESTS.solidity}</b>
              <span>Solidity tests, {TESTS.invariants} invariants fuzzed over {TESTS.fuzzRuns} random sequences: money never created or lost, no invoice paid twice</span>
            </div>
            <div>
              <b>{TESTS.node + TESTS.sdk}</b>
              <span>integration and SDK tests, plus a browser walk of the whole flow in CI</span>
            </div>
            <div>
              <b>0</b>
              <span>owners, admins, pauses or upgrade paths in the contracts</span>
            </div>
            <div>
              <b>{TESTS.axeChecks}</b>
              <span>accessibility checks passing, light and dark</span>
            </div>
          </div>
          <div className="proof-links">
            <p>
              Check every claim yourself: <code>./scripts/verify-claims.sh</code>
            </p>
            <p>
              Testnet contracts:{" "}
              <a href={`${t.explorer}/address/${t.factory ?? ""}`} target="_blank" rel="noreferrer">
                JauntFactory {t.factory ? short(t.factory) : ""}
              </a>{" "}
              ·{" "}
              <a href={`${t.explorer}/address/${t.book ?? ""}`} target="_blank" rel="noreferrer">
                InvoiceBook {t.book ? short(t.book) : ""}
              </a>
            </p>
            {run && (
              <p>
                A real testnet payment:{" "}
                <a href={`${CHAINS[run.chainId].explorer}/tx/${run.executeTx}`} target="_blank" rel="noreferrer">
                  invoice #{run.invoiceId} paid by the executor
                </a>
              </p>
            )}
            <p>
              <a href="/proof">All proof</a> · <a href={REPO}>Source</a> · <a href={`${REPO}/blob/main/CLAIMS.md`}>Claims</a> · <a href={`${REPO}/blob/main/PRIVACY.md`}>Privacy</a>
            </p>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="wrap faq">
        <p className="num">§ 07 · Questions</p>
        <h2>Fair questions.</h2>
        <details>
          <summary>Is the payment private?</summary>
          <p>
            Which Zcash wallet paid is hidden: the ZEC leaves the shielded pool and BNB Chain only sees NEAR Intents funding a one-time address. The invoice and its payment
            are public, as a merchant needs. The swap's timing and amount can be matched, and anyone can look up which Jaunt address a NEAR Intents deposit paid.
          </p>
        </details>
        <details>
          <summary>What if the swap fails or lands late?</summary>
          <p>
            If the swap fails, NEAR Intents refunds your ZEC. If the USDT lands but can't pay the invoice, your pay code sends it to a BNB Chain address you choose, through a
            relay, with no BNB needed. If nobody acts by the due date, it goes to the merchant as credit.
          </p>
        </details>
        <details>
          <summary>Who holds the money while it's on its way?</summary>
          <p>Nobody. It sits at the one-time Jaunt address, which can only pay the committed invoice or follow your signed reclaim. The contracts have no owner or admin.</p>
        </details>
        <details>
          <summary>What does it cost?</summary>
          <p>The NEAR Intents swap fee shown in the quote, plus at most 0.02 USDT for whoever executes the payment. You don't need BNB.</p>
        </details>
        <details>
          <summary>Is it on mainnet?</summary>
          <p>The contracts and the full flow are live on BNB testnet, with live mainnet quotes from NEAR Intents. A real mainnet payment from shielded ZEC is next; its hashes will be on the proof page.</p>
        </details>
        <details>
          <summary>Has it been audited?</summary>
          <p>No. It has tests, fuzzed invariants, static analysis and an AI-assisted security review. Use small amounts.</p>
        </details>
      </section>

      {/* CTA */}
      <section className="cta-band">
        <div className="wrap cta-inner">
          <h2>Make an invoice and pay it, right now, on testnet.</h2>
          <a className="btn big on-green" href="/app">
            Start the demo
          </a>
        </div>
      </section>
    </main>
  );
}
