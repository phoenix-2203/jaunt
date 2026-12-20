# Claims

Every claim Jaunt makes, with the evidence. Check them all with one command:

```sh
./scripts/verify-claims.sh              # contract, SDK and executor tests, about 3 minutes
BSC_RPC_URL=https://bsc-rpc.publicnode.com ./scripts/verify-claims.sh   # also forks real BSC-USD
./scripts/verify-claims.sh --e2e        # also the browser walk on a local chain
```

The script runs the tests named below (listed in `scripts/claims.json`) and fails if any is missing or failing.

## Contract and executor behaviour

| # | Claim | Proven by |
|---|---|---|
| C1 | Money sent to a Jaunt address can only do the one action the payer committed to. Whoever runs it gets at most the capped tip. | `test_executeMakesOnlyCommittedCall`, `test_vaultOnlyObeysFactory`, `test_frontRunnerOnlyGetsTip`, `test_surplusGoesToCallerUpToMaxTip`, `test_spendMismatchReverts`, `test_reentrancyBlocked` |
| C2 | Until it runs, the payer can redirect the money with their pay code alone. The signature can't be replayed or moved to another address. | `test_reclaimRedirectsFunds`, `test_reclaimWrongSigReverts`, `test_reclaimSigNotReplayable`, `test_reclaimSigBoundToVault`, `test_reclaimBlocksLaterExecute`, `test_reclaimWithExpiredNextReverts` |
| C3 | A payer with no BNB can reclaim: the relay submits it and keeps only the reclaim's own capped tip. | executor test "relays a payer's signed reclaim and keeps only the capped tip"; browser walk |
| C4 | After the due date, money that never ran goes to the merchant instead of sitting stuck, and the executor sweeps it. | `test_fallbackBeforeExpiryReverts`, `test_fallbackAfter90Days`, executor test "stops retrying … and sweeps after expiry" |
| C5 | No owner, admin, pause or upgrade path, and Jaunt's contracts never hold anyone's money. | `test_noOwner`, `invariant_noPooledFunds` |
| C6 | Across random sequences of payments, reclaims and sweeps (512 runs per invariant), money is never created or lost, no invoice is paid twice, and no approval is left behind. | `invariant_conservation`, `invariant_invoicesPaidOnce`, `invariant_merchantNeverOverpaidFromNothing`, `invariant_noLingeringApprovals` |
| C7 | On chain, a paid invoice shows only a receipt commitment. The payer can later prove they paid by signing with their pay code, and nobody else can. | `test_receiptCommitmentStored`, `test_verifyReceiptAcceptsHolder`, `test_verifyReceiptRejectsOthers`, `test_verifyReceiptFalseWhenUnpaid`, parity test "a pay code's two derived keys pay, prove and decode end to end" |
| C8 | The SDK predicts the same addresses, hashes and signatures as the contracts. | parity tests in `contracts/test/sdkParity.test.ts` |
| C9 | The executor only runs exact payments of unpaid invoices, sends one transaction at a time, and caps how many payments wait. | `contracts/test/executorPolicy.test.ts`, `contracts/test/executorRace.test.ts` |
| C10 | It works with the real BSC-USD token on a fork of BNB Smart Chain. | `test_fork_payInvoiceWithRealBscUsd`, `test_fork_plainTransferWithReference` (needs `BSC_RPC_URL`) |

## The payer flow

| # | Claim | Proven by |
|---|---|---|
| F1 | The whole flow works in a browser: create an invoice (demo or wallet), make a pay code, fund, execute, prove a receipt, reject a forged proof, reclaim with no BNB. | `./scripts/e2e-local.sh` (also in CI) |
| F2 | The pay page asks NEAR Intents 1Click for a live quote that delivers exactly the invoice plus the tip to the payer's own Jaunt address, and the browser refuses a quote for any other address or amount. | `./scripts/e2e-rehearsal.sh` (live 1Click, no money moves); check in `PayFlow.tsx` `fetchQuote` |
| F3 | With Noir Wallet installed, one click sends exactly the quoted ZEC from shielded funds. | `./scripts/e2e-rehearsal.sh` with a stand-in Noir that records the request. The real extension is still to be tested with a small mainnet payment. |
| F4 | Every page meets WCAG 2.1 AA checks in light and dark mode, and fits a 375 px phone. | axe-core step in `scripts/e2e_walk.py` |
| F5 | Malformed input to any API route or executor endpoint gets a clean error, never a crash. | `scripts/api_fuzz.py` |

## Privacy: exactly what is and isn't claimed

| Allowed | Why |
|---|---|
| "Pays a BNB Chain invoice from shielded ZEC without revealing which Zcash wallet paid." | The ZEC leaves the shielded pool; BNB Chain only sees NEAR Intents funding a one-time address. |
| "The merchant is paid in the open; the payer's wallet isn't linked to it." | The invoice and payment are public by design. |
| "Timing and amount can be matched, and anyone can look up which Jaunt address a NEAR Intents deposit paid." | Stated on the proof page. The deposit address is transparent (`t1…`, checked Dec 19, 2026) and 1Click's status endpoint is public. |

| Banned | Why |
|---|---|
| "Fully private", "untraceable", "anonymous payments" | Timing, amount and the swap route are public. |
| "First" anything | Intent and deposit addresses exist (Daimo Pay, Relay, Eco). What's new here is the shielded ZEC entry with a pay code; say that and nothing broader. |
| "Audited" | It isn't. Tests, fuzzing and Slither are not an audit. |
| "Refunds back to ZEC" | 1Click quoted no swap starting on BNB Chain (checked Dec 18, 2026); reclaims pay USDT on BNB Chain. |

## Not yet proven (needs mainnet)

- A real payment from shielded ZEC through 1Click to a mainnet Jaunt address. Once it happens, its transaction hashes go in `app/src/data/proof.ts` and on the proof page.
- Whether 1Click's `withdrawFee` comes out of the delivered amount. Quotes where it exceeds the 0.02 tip margin are refused, so either answer is safe.
