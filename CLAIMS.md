# Claims

Every claim Jaunt makes, with the evidence. Check them all with one command:

```sh
./scripts/verify-claims.sh              # contract, SDK, executor and app tests, about 3 minutes
BSC_RPC_URL=https://bsc-rpc.publicnode.com ./scripts/verify-claims.sh   # also forks real BSC-USD
./scripts/verify-claims.sh --e2e        # also the browser walk on a local chain
```

The script runs the tests named below (listed in `scripts/claims.json`) and fails if any is missing or failing.

## Contract and executor behaviour

| # | Claim | Proven by |
|---|---|---|
| C1 | Money sent to a Jaunt address can only do the one action the payer committed to. Whoever runs it gets at most the capped tip. | `test_executeMakesOnlyCommittedCall`, `test_vaultOnlyObeysFactory`, `test_frontRunnerOnlyGetsTip`, `test_surplusGoesToCallerUpToMaxTip`, `test_spendMismatchReverts`, `test_reentrancyBlocked` |
| C2 | Until it runs, the payer can redirect the money with their pay code alone. The signature can't be replayed or moved to another address. | `test_reclaimRedirectsFunds`, `test_reclaimWrongSigReverts`, `test_reclaimSigNotReplayable`, `test_reclaimSigBoundToVault`, `test_reclaimBlocksLaterExecute`, `test_reclaimWithExpiredNextReverts` |
| C3 | A payer with no BNB can take their money back: the relay submits it and keeps only its own capped tip. | executor test "relays a payer's signed reclaim and keeps only the capped tip"; browser walk |
| C4 | Money that couldn't pay (a late swap, or a duplicate) belongs to the payer alone until 90 days after the invoice's due date. A late payment never executes. After day 90, anyone can send the money to the merchant, and the executor does. | `contracts/test/fallbackDelay.test.ts` (day 1, day 89, the last second of day 90, then after it), `test_fallbackBeforeExpiryReverts`, `test_fallbackAfter90Days`, executor test "stops retrying … and sweeps 90 days after the due date" |
| C5 | No owner, admin, pause or upgrade path, and Jaunt's contracts never hold anyone's money. | `test_noOwner`, `invariant_noPooledFunds` |
| C6 | Across random sequences of payments, take-backs and sweeps (512 runs per invariant), money is never created or lost, no invoice is paid twice, and no approval is left behind. | `invariant_conservation`, `invariant_invoicesPaidOnce`, `invariant_merchantNeverOverpaidFromNothing`, `invariant_noLingeringApprovals` |
| C7 | On chain, a paid invoice shows only a receipt commitment. The payer can later prove they paid by signing with their pay code, and nobody else can. | `test_receiptCommitmentStored`, `test_verifyReceiptAcceptsHolder`, `test_verifyReceiptRejectsOthers`, `test_verifyReceiptFalseWhenUnpaid`, parity test "a pay code's two derived keys pay, prove and decode end to end" |
| C8 | The SDK predicts the same addresses, hashes and signatures as the contracts. | parity tests in `contracts/test/sdkParity.test.ts` |
| C11 | Money returned by a failed swap back to ZEC sits at an address only the payer's pay code can move. | parity test "a hold vault obeys only the payer's reclaim: nobody can execute or sweep it" |
| C12 | Payments nobody funded stop counting against the executor's limit once the invoice is past due. | "unfunded payments leave the queue at the due date" |
| C13 | Pay codes made on testnet before the 90-day rule (`jaunt1-…`) still lead to the same address. New codes (`jaunt2-…`) use the 90-day rule. | "pay codes from before the 90-day rule keep their address", "the old rule is accepted only where it's allowed" |
| C9 | The executor only runs exact payments of unpaid invoices, sends one transaction at a time, and caps how many payments wait. | `contracts/test/executorPolicy.test.ts`, `contracts/test/executorRace.test.ts` |
| C14 | An invoice can be made with no transaction. Its id is the hash of its terms, so changing any of them makes a different invoice, and it is paid once, at its exact amount. | `test_everyTermIsInTheId`, `test_linkInvoicePaidWithNoEarlierTransaction`, `test_linkInvoicePaidOnce`, `testFuzz_linkInvoicePaysExactly`, `test_factoryPaysLinkInvoice`, `test_secondPayerOfLinkInvoiceKeepsTheirMoney`; "a damaged link is refused, never read as another payee" |
| C15 | Junk invoice links cost the executor nothing, and it won't spend gas on a payment or a take-back that doesn't pay a real tip. | `contracts/test/linkBook.test.ts` |
| C16 | Through the MCP server, an AI agent can bill only for the address, network and limit in its owner's config, whatever a message or note says. It holds no keys, and it says "paid" only when the chain does, only for an invoice it made itself, and marks one it has reported before. | `mcp/test/mcp.test.ts`, `contracts/test/mcp.test.ts` |
| C17 | The executor records which transaction paid every invoice, whoever ran it, however long ago. It takes only the invoice contracts' own events. | `contracts/test/payments.test.ts` |
| C10 | It works with the real BSC-USD token on a fork of BNB Smart Chain. | `test_fork_payInvoiceWithRealBscUsd`, `test_fork_plainTransferWithReference` (needs `BSC_RPC_URL`) |

## The payer flow

| # | Claim | Proven by |
|---|---|---|
| F1 | The whole flow works in a browser: create an invoice (demo or wallet), make a pay code, fund, execute, prove a receipt, reject a forged proof, take money back with no BNB. | `./scripts/e2e-local.sh` (also in CI) |
| F2 | The pay page asks NEAR Intents 1Click for a live quote that delivers exactly the invoice plus the tip to the payer's own Jaunt address, and the browser refuses a quote for any other address or amount. | `./scripts/e2e-rehearsal.sh` (live 1Click, no money moves); check in `PayFlow.tsx` `fetchQuote` |
| F3 | With Noir Wallet installed, one click sends exactly the quoted ZEC from shielded funds. | `./scripts/e2e-rehearsal.sh` with a stand-in Noir that records the request. With the real extension: `npm run verify:mainnet` (invoice #0, Dec 26, 2026). |
| F6 | Two people can pay the same invoice: one payment settles it, and the other payer takes theirs back as ZEC with no BNB. If that swap fails, the money returns to an address only their pay code can move. | `./scripts/e2e-rehearsal.sh` (real, signed 1Click quotes on a local chain; no money moves); parity test "a hold vault obeys only the payer's reclaim" |
| F7 | The refund address given to NEAR Intents is a new shielded address for each payment, owned by the wallet its 24 words restore. | `sdk/test/refund.test.ts`; `sdk/zcash-address/tests` checks it against `zcash_keys`, the library Zcash wallets are built on |
| F8 | The browser only uses a deposit address that 1Click signed for this exact swap. | `sdk/test/quote-signature.test.ts` (a real quote, then altered ones); the rehearsal swaps in another address and checks Noir is never asked |
| F9 | Real shielded ZEC has paid a real BNB Smart Chain invoice in USDT, and every leg can be checked. | `npm run verify:mainnet`: Zcash transaction with no transparent inputs, NEAR Intents status, delivery of the full 2.02 USDT to the one-time address, and the invoice paid from it (invoice #0, Dec 26, 2026) |
| F10 | On mainnet, a duplicate payment was taken back as shielded ZEC by a payer who needed no BNB. | `npm run verify:mainnet`, "the second takes the money back" (invoice #4, Dec 26, 2026) |
| F11 | On mainnet, a stranger who ran Jaunt's transactions first got the 0.02 tip and nothing else. | `npm run verify:mainnet` (invoices #1 and #4, and the take-back, were run by contract `0x6168f573415c22cFBEEE09e1182449FEAd6883A9`) |
| F14 | A real payment went through a confidential swap: NEAR Intents' public status says nothing about it, while the deposit and payout stay public. | `npm run verify:mainnet` (invoices #3 and #Z8UM-GTKB, Dec 27, 2026). That this deposit led to this payout is the builder's word: a confidential swap can't be checked from outside |
| F17 | A receipt can be downloaded as a PDF or an image. It's made in the browser and never shows the payer's Zcash wallet. Opened later on another device, it still has the payment date and transaction, or says they aren't available. | Browser walk (`scripts/e2e_walk.py`), `app/test/pdf.test.ts` |
| F16 | A payer is never moved to a normal swap without choosing it. | `./scripts/e2e-rehearsal.sh`: with no partner key, nothing is sent until the payer picks normal mode |
| F15 | On mainnet, an invoice made with no transaction was paid with real ZEC, and that payment is what put it on chain. | `npm run verify:mainnet` (invoice #Z8UM-GTKB, Dec 27, 2026) |
| F12 | Two windows of one browser can each make a pay code for the same invoice, and neither is lost. The receipt page finds the code that paid, and the take-back page the one holding money. | `app/test/codestore.test.ts`; `scripts/e2e_mistakes.py` in `./scripts/e2e-local.sh` |
| F13 | A payment that is too small, too large or too late comes back with the pay code; an invoice is only ever paid its exact amount. | `scripts/e2e_mistakes.py` on a local chain; `scripts/testnet-mistakes.mts` through the live relay on testnet (Dec 26, 2026). Not yet tried with real money |
| F4 | Every page meets WCAG 2.1 AA checks in light and dark mode, and fits a 375 px phone. | axe-core step in `scripts/e2e_walk.py` |
| F5 | Malformed input to any API route or executor endpoint gets a clean error, never a crash. | `scripts/api_fuzz.py` |

## Privacy: exactly what is and isn't claimed

| Allowed | Why |
|---|---|
| "Pays a BNB Chain invoice from shielded ZEC without revealing which Zcash wallet paid." | The ZEC leaves the shielded pool, BNB Chain only sees NEAR Intents funding a one-time address, and the refund address 1Click publishes is one-time too. Not true for a payer who enters their own refund address. |
| "The merchant is paid in the open." | The invoice and payment are public by design. |
| "Timing and amount can be matched. In confidential mode strangers can't look up which Jaunt address a NEAR Intents deposit paid; in normal mode anyone can." | Stated on the proof page. The deposit address is transparent (`t1…`, checked Dec 19, 2026) and 1Click's status endpoint is public. |

| Banned | Why |
|---|---|
| "Fully private", "untraceable", "anonymous payments" | Timing, amount and the swap route are public. |
| "First" anything | Intent and deposit addresses exist (Daimo Pay, Relay, Eco). What's new here is the shielded ZEC entry with a pay code; say that and nothing broader. |
| "Audited" | It isn't. Tests, fuzzing and Slither are not an audit. |
| "The only one that …" | Other entries have invoices, refunds or receipts. Describe the combination: locked to one invoice, a duplicate can be taken back, a receipt that shows no wallet. |
| "Your money always comes back" | From 90 days after the due date, money the payer hasn't taken back can go to the merchant (C4). A failed swap depends on NEAR Intents' refund. |
| "Free" take-backs | The relay keeps 0.02 USDT, and going back to ZEC costs about $0.26 more plus the spread. |

## Not yet proven (needs mainnet)

- A real refund to a one-time address, restored from its 24 words in a Zcash wallet.
- A payment by someone other than the builder.
- A late or wrong-sized payment taken back on mainnet (done on testnet, F13).
