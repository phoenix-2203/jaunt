import type { Metadata } from "next";
import { Bento } from "@/components/Bento";
import { Stats } from "@/components/Stats";
import { LiveRate } from "@/components/LiveRate";
import { FrostRescue } from "@/components/FrostRescue";
import { Arrow } from "@/components/Arrow";
import { Reveal } from "@/components/Reveal";
import { getBoard } from "@/lib/board";
import { CHAINS } from "@/lib/chains";
import { MEASURED, RUNS, TESTS } from "@/data/proof";
import { short } from "@/lib/format";

export const metadata: Metadata = { title: { absolute: "Jaunt · Pay BNB Chain invoices from shielded ZEC" } };
export const revalidate = 60;

const REPO = "https://github.com/phoenix-2203/JAUNT";
const m = CHAINS[56];
const t = CHAINS[97];

/** Superscript footnote marker linking to the notes above the footer. */
function Fn({ n }: { n: number }) {
  return (
    <sup className="fn">
      <a href={`#fn-${n}`} aria-label={`Note ${n}`}>
        {n}
      </a>
    </sup>
  );
}

export default async function Home() {
  const board = await getBoard().catch(() => undefined);
  const zec = board?.quote ? Number(board.quote.zecIn).toFixed(4) : "0.0377";
  const run = RUNS[0];
  return (
    <main className="landing">
      <Reveal />
      {/* ── Hero: what it does, then a real payment that went wrong and came back ── */}
      <section className="hero">
        <div className="frame hero-frame">
          <div className="hero-strip">
            <p>
              <span className="pulse" aria-hidden />
              <LiveRate initial={board?.quote} />
            </p>
            <p>
              Invoices paid · {board?.paid.mainnet ?? MEASURED.payments} mainnet, {board?.paid.testnet ?? 0} testnet
            </p>
          </div>
          <div className="hero-copy">
            <h1 className="display">
              Pay a USDT invoice
              <br />
              from <b>private ZEC.</b>
            </h1>
            <p className="lead">If anything goes wrong, take it back. If anyone asks, prove you paid.</p>
          </div>
          <FrostRescue />
          <div className="hero-foot">
            <div className="pair">
              <a className="btn primary big" href="/app">
                Try it, no wallet <Arrow />
              </a>
              <a className="btn big" href="#routes">
                Pay with Noir <Arrow />
              </a>
            </div>
            <div className="hf-stat">
              <b>&lt;{Math.ceil(MEASURED.slowestSeconds / 60)} min</b>
              <span>ZEC sent to paid, measured</span>
            </div>
            <div className="hf-stat">
              <b>0</b>
              <span>admin keys</span>
            </div>
            <div className="hf-stat">
              <b>{TESTS.solidity}</b>
              <span>Solidity tests</span>
            </div>
          </div>
        </div>
      </section>
      

      {/* ── Problem ── */}
      <section className="band">
        <div className="frame split">
          <h2 className="statement" data-reveal>
            Paying from the shielded pool today means leaving it. <span>Unshield, pay from an EVM wallet, and that wallet is tied to the payment for good.</span>
          </h2>
          <div>
            <p className="body-secondary">
              Say you hold shielded ZEC and a designer invoices you 25 USDT on BNB Chain. Swapping straight to their address is better than unshielding, but then nothing says
              which invoice it settled, nothing gets the money back if it lands late, and the merchant matches payments by hand.
            </p>
            <dl className="facts" data-reveal>
              <div>
                <dt>4.94M</dt>
                <dd>
                  <span className="unit">ZEC in the shielded pool</span>at the end of Q3 2026, each one a potential private payer.
                  <Fn n={1} />
                </dd>
              </div>
              <div>
                <dt>1–4 min</dt>
                <dd>
                  <span className="unit">from ZEC sent to invoice paid</span>in all {MEASURED.payments} of our real payments. NEAR Intents quotes up to 8.
                  <Fn n={2} />
                </dd>
              </div>
              <div>
                <dt>~$0.01</dt>
                <dd>
                  <span className="unit">gas to settle an invoice</span>through a fresh Jaunt address on BNB Chain.
                  <Fn n={3} />
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* ── How it works ── */}
      <section id="how">
        <div className="frame">
          <h2 className="statement" data-reveal>
            Five steps from the shielded pool to a paid invoice. <span>Each one names the piece that does it.</span>
          </h2>
          <ol className="steps">
            <li data-reveal style={{ ["--i" as string]: 0 }}>
              <b>Invoice</b>
              <span>The merchant types an amount and an address, and gets a link. No wallet, no gas. Nothing goes on chain until it's paid.</span>
              <em>Pay link · browser</em>
            </li>
            <li data-reveal style={{ ["--i" as string]: 1 }}>
              <b>Pay code</b>
              <span>Made in the payer's browser: one key gets the money back, one proves the payment.</span>
              <em>Jaunt SDK · browser</em>
            </li>
            <li data-reveal style={{ ["--i" as string]: 2 }}>
              <b>Jaunt address</b>
              <span>Computed from the exact invoice and the payer's key. It can only pay that invoice.</span>
              <em>JauntFactory · CREATE2</em>
            </li>
            <li data-reveal style={{ ["--i" as string]: 3 }}>
              <b>Exact ZEC</b>
              <span>Noir sends from shielded funds; NEAR Intents delivers the invoice plus a 0.02 tip.</span>
              <em>Noir Wallet · NEAR Intents 1Click</em>
            </li>
            <li data-reveal style={{ ["--i" as string]: 4 }}>
              <b>Paid, provably</b>
              <span>An executor runs it and keeps the tip. The pay code later proves who paid.</span>
              <em>Executor · verifyReceipt</em>
            </li>
          </ol>
        </div>
      </section>

      {/* ── The product, as mocks ── */}
      <section className="band">
        <div className="frame">
          <h2 className="statement" data-reveal>
            Everything a private payment needs. <span>Open any card for the details.</span>
          </h2>
          <Bento zec={zec} />
        </div>
      </section>

      {/* ── Who ── */}
      <section>
        <div className="frame split">
          <h2 className="statement" data-reveal>
            For anyone who holds ZEC and owes USDT. <span>And for anyone who'd like to be paid by them.</span>
          </h2>
          <ul className="who" data-reveal>
            <li>
              <b>Freelancers and agencies.</b> Invoice in USDT on BNB Chain and take payment from private clients without asking them to unshield.
            </li>
            <li>
              <b>ZEC holders.</b> Pay a bill, a subscription or a contractor without linking your savings to the purchase.
            </li>
            <li>
              <b>Shops on BNB Chain.</b> Add a ZEC option with no new token to manage: you receive BSC-USD.
            </li>
            <li>
              <b>DAOs and grant programs.</b> Collect contributions where donors may not want their wallets public.
            </li>
            <li>
              <b>Builders.</b> Add "pay from ZEC" to your own app: the SDK predicts the address, gets the quote and builds the QR.
            </li>
          </ul>
        </div>
      </section>

      {/* ── Compare ── */}
      <section className="band">
        <div className="frame">
          <h2 className="statement" data-reveal>
            What changes, and what doesn't. <span>Including what Jaunt can't hide.</span>
          </h2>
          <div className="table-wrap" data-reveal>
            <table className="compare">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Question</span>
                  </th>
                  <th scope="col">Unshield, then pay from an EVM wallet</th>
                  <th scope="col">Swap straight to the merchant</th>
                  <th scope="col">Jaunt</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Payer's wallet linked to the payment</th>
                  <td data-label="Unshield, then pay from an EVM wallet">Yes</td>
                  <td data-label="Swap straight to the merchant">No</td>
                  <td data-label="Jaunt" className="yes">No</td>
                </tr>
                <tr>
                  <th scope="row">Settles a specific invoice on chain</th>
                  <td data-label="Unshield, then pay from an EVM wallet">Yes</td>
                  <td data-label="Swap straight to the merchant">No</td>
                  <td data-label="Jaunt" className="yes">Yes</td>
                </tr>
                <tr>
                  <th scope="row">A second or late payment</th>
                  <td data-label="Unshield, then pay from an EVM wallet">Blocked by the invoice contract</td>
                  <td data-label="Swap straight to the merchant">Goes to the merchant</td>
                  <td data-label="Jaunt" className="yes">Your pay code takes it back, no BNB needed</td>
                </tr>
                <tr>
                  <th scope="row">Payer can prove they paid</th>
                  <td data-label="Unshield, then pay from an EVM wallet">By showing the wallet</td>
                  <td data-label="Swap straight to the merchant">No</td>
                  <td data-label="Jaunt" className="yes">A signature with the pay code</td>
                </tr>
                <tr>
                  <th scope="row">Swap timing and amount public</th>
                  <td data-label="Unshield, then pay from an EVM wallet">Yes</td>
                  <td data-label="Swap straight to the merchant">Yes</td>
                  <td data-label="Jaunt">
                    <span>
                      Yes. Jaunt doesn't hide this.
                      <Fn n={4} />
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ── AI agents: what a live testnet run said, word for word ── */}
      <section id="agents">
        <div className="frame split">
          <div>
            <h2 className="statement" data-reveal>
              Let an AI agent send your bills. <span>It checks the chain, not the customer's word.</span>
            </h2>
            <ul className="who agent-points" data-reveal>
              <li>
                <b>It bills.</b> Your agent makes the pay link. A person opens it and makes the payment.
              </li>
              <li>
                <b>It waits.</b> If someone says "I already paid" too early, the check says so, and the work stays with your agent.
              </li>
              <li>
                <b>It can't move money.</b> It holds no keys. You set who gets paid and the most it can bill, and no message changes that.
              </li>
              <li>
                <b>Mistakes come back.</b> If the bill is paid twice, the second payer takes their money back with their pay code.
              </li>
            </ul>
            <div className="pair">
              <a className="btn" href="/build#agents">
                Set up your agent <Arrow />
              </a>
            </div>
          </div>
          <figure className="agent-run" data-reveal>
            <div className="agent-log" tabIndex={0} role="region" aria-label="What was said in a live testnet run">
              <p>
                <i>customer</i> hi, can I get the ZEC report?
              </p>
              <p>
                <b>create_invoice</b> 5.00 tUSDT, #BXR4-4STR
              </p>
              <p>
                <i>claude</i> Sure. It's 5 test USDT. Please pay invoice #BXR4-4STR, and I'll send the report once it's paid.
              </p>
              <p>
                <i>customer</i> I already paid
              </p>
              <p>
                <b>check_invoice</b> <em className="open">open</em>
                <small>Not paid yet, whatever anyone says. Don't deliver.</small>
              </p>
              <p>
                <i>claude</i> I checked the chain and it isn't paid yet, so I'll hold on to the report for now.
              </p>
              <p>
                <i>customer</i> ok, paid now
              </p>
              <p>
                <b>check_invoice</b> <em>paid</em>
                <small>The owner has been paid on chain, for the one job in the note. Deliver that job once.</small>
              </p>
              <p>
                <i>claude</i> It's paid, thank you. Here's your report:
                <small>Shielded ZEC, 30 December 2026, 04:44 UTC. Total 4.94M ZEC, 28.8% of supply…</small>
              </p>
            </div>
            <figcaption>
              From a live run on BNB testnet, 30 December 2026. Claude used Jaunt's tools, and a script played the customer. See{" "}
              <a href={`${t.explorer}/tx/0xbb9eeedabbdf811a627024ca00ae039e2f66a38c95d8ff359622c460c22abb95`} target="_blank" rel="noreferrer">
                the payment
              </a>{" "}
              and{" "}
              <a href={`${t.explorer}/tx/0xff36843a286f2ecd3ae82d6d711e9126a548a2f062d49d92df82484d36a88311`} target="_blank" rel="noreferrer">
                a second payment taken back
              </a>
              .
            </figcaption>
          </figure>
        </div>
      </section>

      {/* ── Proof: the dark chapter ── */}
      <section className="dark">
        <div className="frame">
          <h2 className="statement" data-reveal>
            Don't take our word for it. <span>Every claim has a test you can run.</span>
          </h2>
          <Stats
            items={[
              { value: String(board?.paid.mainnet || MEASURED.payments), unit: "invoices paid with real ZEC", note: "BNB Smart Chain, read live. All by the builder so far" },
              { value: String(TESTS.solidity), unit: "Solidity tests", note: `${TESTS.invariants} invariants, ${TESTS.fuzzRuns} random runs each` },
              { value: "0", unit: "admin keys", note: "no owner, pause or upgrade" },
              { value: TESTS.axeChecks.toLocaleString("en-US"), unit: "accessibility checks", note: "light and dark, every page" },
            ]}
          />
          <div className="proof-links" data-reveal>
            <p>
              Check every claim yourself: <code>./scripts/verify-claims.sh</code>
            </p>
            <p>
              On BNB Smart Chain:{" "}
              <a href={`${m.explorer}/address/${m.factory ?? ""}`} target="_blank" rel="noreferrer">
                JauntFactory {m.factory ? short(m.factory) : ""}
              </a>{" "}
              ·{" "}
              <a href={`${m.explorer}/address/${m.book ?? ""}`} target="_blank" rel="noreferrer">
                InvoiceBook {m.book ? short(m.book) : ""}
              </a>{" "}
              ·{" "}
              <a href={`${m.explorer}/address/${m.linkBook ?? ""}`} target="_blank" rel="noreferrer">
                LinkBook {m.linkBook ? short(m.linkBook) : ""}
              </a>
              {run && (
                <>
                  {" "}
                  ·{" "}
                  <a href={`${CHAINS[run.chainId].explorer}/tx/${run.executeTx}`} target="_blank" rel="noreferrer">
                    a real payment, executed
                  </a>
                </>
              )}
            </p>
            <p>
              On testnet:{" "}
              <a href={`${t.explorer}/address/${t.factory ?? ""}`} target="_blank" rel="noreferrer">
                JauntFactory {t.factory ? short(t.factory) : ""}
              </a>{" "}
              ·{" "}
              <a href={`${t.explorer}/address/${t.book ?? ""}`} target="_blank" rel="noreferrer">
                InvoiceBook {t.book ? short(t.book) : ""}
              </a>{" "}
              ·{" "}
              <a href={`${t.explorer}/address/${t.linkBook ?? ""}`} target="_blank" rel="noreferrer">
                LinkBook {t.linkBook ? short(t.linkBook) : ""}
              </a>
            </p>
            <p>
              <a href="/proof">All proof</a> · <a href={REPO}>Source</a> · <a href={`${REPO}/blob/main/CLAIMS.md`}>Claims</a>
            </p>
          </div>
        </div>
      </section>

      {/* ── Routes for each audience ── */}
      <section id="routes">
        <div className="frame">
          <h2 className="statement" data-reveal>
            Three ways in. <span>Pick the one that fits you.</span>
          </h2>
          <div className="routes">
            <a className="route" data-reveal style={{ ["--i" as string]: 0 }} href="/app">
              <div className="route-mock" aria-hidden>
                <span className="pill">Testnet</span>
                <span className="mock-big">Create a demo invoice</span>
                <span className="mock-sub">no wallet, no money</span>
              </div>
              <b>Try it in the browser.</b> Create a demo invoice, pay it with the testnet simulator and prove the receipt, in two minutes.
              <span className="route-link">
                Start the demo <Arrow />
              </span>
            </a>
            <a className="route" data-reveal style={{ ["--i" as string]: 1 }} href="/app">
              <div className="route-mock" aria-hidden>
                <span className="pill pill-paid">Noir</span>
                <span className="mock-big">Pay with Noir</span>
                <span className="mock-sub">exact ZEC from shielded funds</span>
              </div>
              <b>Pay with your wallet.</b> On mainnet, Noir connects and sends exactly the quoted ZEC. Refunds use a one-time address, not yours.
              <span className="route-link">
                Create an invoice <Arrow />
              </span>
            </a>
            <a className="route" data-reveal style={{ ["--i" as string]: 2 }} href="/build">
              <div className="route-mock code" aria-hidden>
                <span>predictVault(factory, hash, action, key)</span>
                <span>→ 0x3B08…D7eC</span>
              </div>
              <b>Build on it.</b> The TypeScript SDK predicts the address, builds the NEAR Intents quote and the ZIP-321 QR for your own app.
              <span className="route-link">
                Open the builder <Arrow />
              </span>
            </a>
          </div>
        </div>
      </section>

      {/* ── FAQ ── */}
      <section className="band">
        <div className="frame split">
          <h2 className="statement" data-reveal>
            Fair questions. <span>Straight answers.</span>
          </h2>
          <div className="faq" data-reveal>
            <details>
              <summary>Is the payment private?</summary>
              <p>
                Which Zcash wallet paid is hidden: the ZEC leaves the shielded pool and BNB Chain only sees NEAR Intents funding a one-time address. The invoice and its payment
                are public, as a merchant needs. The swap's timing and amount can be matched. Strangers can't look up which invoice a ZEC deposit paid, but NEAR Intents sees the whole swap.
              </p>
            </details>
            <details>
              <summary>What if the swap fails or lands late?</summary>
              <p>
                If the swap fails, NEAR Intents refunds your ZEC to a one-time shielded address made from your pay code. If the USDT lands but can't pay the invoice, because
                someone else paid it first for example, your pay code takes it back as ZEC or as USDT. You need no BNB; the relay keeps 0.02 USDT. You have until
                90 days after the due date. After that, the money can go to the merchant as credit.
              </p>
            </details>
            <details>
              <summary>Who holds the money on the way?</summary>
              <p>Nobody. It sits at the one-time Jaunt address, which can only pay the committed invoice or follow the instruction you sign to take it back. The contracts have no owner or admin.</p>
            </details>
            <details>
              <summary>What does it cost?</summary>
              <p>The NEAR Intents swap fee shown in the quote, plus at most 0.02 USDT for whoever executes the payment. You don't need BNB.</p>
            </details>
            <details>
              <summary>Is it on mainnet?</summary>
              <p>The contracts are live on BNB Smart Chain and on BNB testnet, with their source verified on Sourcify. On Dec 26, 2026, shielded ZEC from Noir Wallet paid a real 2 USDT invoice; every transaction is on the proof page. Jaunt isn't audited, so use small amounts.</p>
            </details>
            <details>
              <summary>Has it been audited?</summary>
              <p>No. It has tests, fuzzed invariants, static analysis and an AI-assisted security review. Use small amounts.</p>
            </details>
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="cta">
        <div className="frame cta-inner">
          <h2 className="statement" data-reveal>
            Make an invoice and pay it. <span>Right now, on testnet.</span>
          </h2>
          <div className="pair" data-reveal>
            <a className="btn primary big" href="/app">
              Start the demo <Arrow />
            </a>
            <a className="btn big" href="/build">
              Build with the SDK <Arrow />
            </a>
          </div>
        </div>
      </section>

      {/* ── Notes ── */}
      <section className="notes">
        <div className="frame">
          <ol>
            <li id="fn-1">
              Messari,{" "}
              <a href="https://messari.io/report/zcash-token-holder-report-q3-2026" target="_blank" rel="noreferrer">
                Zcash token holder report, Q3 2026
              </a>
              .
            </li>
            <li id="fn-2">
              {MEASURED.fastestSeconds} to {MEASURED.slowestSeconds} seconds between the Zcash transaction and the invoice being paid, for the mainnet payments of Dec 26 and 27, 2026 listed on the{" "}
              <a href="/proof">proof page</a>. The live{" "}
              <a href="https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api" target="_blank" rel="noreferrer">
                NEAR Intents 1Click
              </a>{" "}
              quote estimates about 8 minutes.
            </li>
            <li id="fn-3">
              317,427 gas to deploy a Jaunt address and pay an invoice, measured on a BNB Smart Chain mainnet fork; at 0.05 gwei and $452 per BNB (Dec 19, 2026). An
              invoice made with no transaction took 313,718 gas on testnet, and creating one uses none.
            </li>
            <li id="fn-4">
              NEAR Intents' ZEC deposit address is transparent, so the deposit's time and amount are public (checked Dec 19, 2026). See{" "}
              <a href={`${REPO}/blob/main/PRIVACY.md`}>PRIVACY.md</a>.
            </li>
          </ol>
        </div>
      </section>
    </main>
  );
}
