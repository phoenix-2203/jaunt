import type { Metadata } from "next";
import { CHAINS, isDeployed } from "@/lib/chains";
import { LINK_PAYMENT, MISTAKES, RESCUE, RUNS, TESTS } from "@/data/proof";
import { short } from "@/lib/format";

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export const metadata: Metadata = { title: "Proof" };

const REPO = "https://github.com/phoenix-2203/JAUNT";
const ZCASH_TX = "https://blockchair.com/zcash/transaction/";

export default function ProofPage() {
  const chains = [CHAINS[56], CHAINS[97]];
  return (
    <main className="page">
      <h1>Proof</h1>
      <p className="muted">Everything Jaunt claims, with a way to check it yourself.</p>

      <div className="stack">
        <section className="card">
          <h2>Contracts</h2>
          <dl className="rows">
            {chains.map((c) =>
              isDeployed(c) ? (
                <div key={c.id}>
                  <dt>{c.label}</dt>
                  <dd className="mono">
                    Factory <a href={`${c.explorer}/address/${c.factory}#code`}>{short(c.factory)}</a> · InvoiceBook <a href={`${c.explorer}/address/${c.book}#code`}>{short(c.book)}</a>
                    {c.linkBook && (
                      <>
                        {" "}
                        · LinkBook <a href={`${c.explorer}/address/${c.linkBook}#code`}>{short(c.linkBook)}</a>
                      </>
                    )}
                  </dd>
                </div>
              ) : (
                <div key={c.id}>
                  <dt>{c.label}</dt>
                  <dd className="muted">Not deployed yet</dd>
                </div>
              ),
            )}
          </dl>
          <p className="small">
            LinkBook settles invoices made with no transaction. Its first real payment was invoice {LINK_PAYMENT.name} on {fmtDay(LINK_PAYMENT.date)}, by the builder:{" "}
            <a href={`${CHAINS[56].explorer}/tx/${LINK_PAYMENT.tx}`} className="mono">
              {short(LINK_PAYMENT.tx, 8)}
            </a>
            . InvoiceBook settles the earlier ones, which were stored on chain when they were made.
          </p>
          <p className="muted small">No owner, no admin, no upgrade path, no pause. The factory holds no pooled funds: each payment sits in its own address until it runs.</p>
        </section>

        <section className="card">
          <h2>Paid twice, taken back</h2>
          <p>
            On {fmtDay(RESCUE.date)}, two payments were made for the same 1.50 USDT invoice on BNB Smart Chain, both in shielded ZEC. The first settled it. The second couldn't pay it again, so its
            pay code took the money back as shielded ZEC. The payer needed no BNB.
          </p>
          <dl className="rows">
            <div>
              <dt>First payment</dt>
              <dd>
                <a href={`${ZCASH_TX}${RESCUE.firstZec}`}>ZEC sent</a>, then the <a href={`${CHAINS[56].explorer}/tx/${RESCUE.firstPaid}`}>invoice paid</a>
              </dd>
            </div>
            <div>
              <dt>Second payment</dt>
              <dd>
                <a href={`${ZCASH_TX}${RESCUE.secondZec}`}>0.00192197 ZEC sent</a>, then <a href={`${CHAINS[56].explorer}/tx/${RESCUE.secondLanded}`}>1.52 USDT waiting</a> at its own one-time address
              </dd>
            </div>
            <div>
              <dt>Taken back</dt>
              <dd>
                <a href={`${CHAINS[56].explorer}/tx/${RESCUE.reclaim}`}>Signed take-back</a>, then <a href={`${ZCASH_TX}${RESCUE.backZec}`}>0.00159923 ZEC returned</a> to the shielded pool
              </dd>
            </div>
            <div>
              <dt>What it cost</dt>
              <dd>0.02 USDT for the relay and about $0.27 for the swap back, by NEAR Intents' figures. It reports paying out 0.00152923 ZEC; the Zcash transaction carries 0.00007 more. We don't know why.</dd>
            </div>
          </dl>
          <p className="muted small">
            Both payments were made by the builder. The take-back was run by a bot that copied the relay's transaction to earn the 0.02 fee; it could only send the money where the pay code had signed.
          </p>
        </section>

        <section className="card">
          <h2>Real payments</h2>
          {!RUNS.some((r) => r.chainId === 56) && (
            <p className="muted">No mainnet payment yet. The first real payment from shielded ZEC will be listed here with every transaction hash.</p>
          )}
          {RUNS.length > 0 && (
            <dl className="rows">
              {RUNS.map((r) => {
                const c = CHAINS[r.chainId];
                return (
                  <div key={r.executeTx}>
                    <dt>
                      {r.date}
                      <br />
                      <span className="muted small">{c.label}</span>
                    </dt>
                    <dd>
                      {r.label} · invoice #{r.invoiceId}
                      <br />
                      <span className="mono small">
                        {r.zecTx && (
                          <>
                            Zcash <a href={`${ZCASH_TX}${r.zecTx}`}>{short(r.zecTx, 8)}</a> ·{" "}
                          </>
                        )}
                        {r.depositTx && (
                          <>
                            delivery <a href={`${c.explorer}/tx/${r.depositTx}`}>{short(r.depositTx, 8)}</a> ·{" "}
                          </>
                        )}
                        execute <a href={`${c.explorer}/tx/${r.executeTx}`}>{short(r.executeTx, 8)}</a>
                      </span>
                      {r.note && <p className="muted small">{r.note}</p>}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          {RUNS.some((r) => r.chainId === 56) && (
            <>
              <p className="small">Check every leg of each mainnet payment yourself, with no keys: the Zcash deposit, the NEAR Intents swap, the delivery into the one-time address, and the invoice paid from it.</p>
              <p className="code mono">{TESTS.verifyMainnet}</p>
            </>
          )}
        </section>

        <section className="card">
          <h2>Too little, too much, too late</h2>
          <p>
            The same pay code gets money back when a payment is wrong in other ways. These ran on BNB testnet with valueless test USDT, through the live executor and relay, and the payers held no BNB. They
            haven't been tried with real money yet.
          </p>
          <dl className="rows">
            {MISTAKES.map((m) => (
              <div key={m.back}>
                <dt>{m.what}</dt>
                <dd>
                  {m.text}
                  <br />
                  <span className="mono small">
                    invoice #{m.invoiceId} · arrived <a href={`${CHAINS[97].explorer}/tx/${m.arrived}`}>{short(m.arrived, 8)}</a> · taken back <a href={`${CHAINS[97].explorer}/tx/${m.back}`}>{short(m.back, 8)}</a>
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="card">
          <h2>Tests</h2>
          <p>
            {TESTS.solidity} Solidity tests, including {TESTS.invariants} invariants fuzzed over {TESTS.fuzzRuns} random sequences of payments, take-backs and sweeps (money is
            never created or lost, never pooled, and no invoice is paid twice). {TESTS.node} tests run the SDK and the executor against deployed contracts, {TESTS.sdk} more test
            the SDK alone, {TESTS.app} check that this site never loses a pay code, and a fork test runs on real BSC-USD.
          </p>
          <p className="code mono">{TESTS.command}</p>
          <p>
            The whole flow in a headless browser on a local chain: create, pay, execute, prove a receipt, reject a forged proof, take it back with no BNB, create with a wallet, pay twice from two windows, pay too little, too much and too late,
            then more than {TESTS.axeChecks.toLocaleString("en-US")} accessibility checks and malformed input against every endpoint:
          </p>
          <p className="code mono">{TESTS.e2e}</p>
          <p>A mainnet rehearsal with live NEAR Intents quotes and a stand-in Noir wallet (no money moves):</p>
          <p className="code mono">{TESTS.rehearsal}</p>
          <p className="small">
            <a href={`${REPO}/actions`}>CI runs</a> · <a href={REPO}>Source</a>
          </p>
        </section>

        <section className="card">
          <h2>What's private, and what isn't</h2>
          <dl className="rows">
            <div>
              <dt>Hidden</dt>
              <dd>Which Zcash wallet paid. The ZEC comes from the shielded pool, and the BNB Chain side shows only a one-time Jaunt address, funded by NEAR Intents.</dd>
            </div>
            <div>
              <dt>Public</dt>
              <dd>The invoice: amount, merchant address, due date, and that it was paid. The merchant is meant to be paid in the open.</dd>
            </div>
            <div>
              <dt>Linkable</dt>
              <dd>
                The swap itself. NEAR Intents' deposit address on Zcash is transparent, so the ZEC amount and time are public and can be matched with the payout by eye. In
                confidential mode, which is the default, strangers can't ask NEAR Intents which Jaunt address that deposit paid. What stays hidden is the shielded wallet the ZEC came from.
              </dd>
            </div>
            <div>
              <dt>Who sees more</dt>
              <dd>NEAR Intents sees the whole swap. In confidential mode, which is the default, it tells nobody else. In normal mode, and when money is taken back as ZEC, its public status shows the refund address to anyone who has the deposit address. Jaunt gives it a one-time address made from your pay code, never your own, unless you choose to enter yours. Jaunt's server sees your IP when you load the page, like any website. Neither learns your wallet's balance or history.</dd>
            </div>
          </dl>
        </section>
      </div>
    </main>
  );
}
