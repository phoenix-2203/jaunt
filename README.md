# Jaunt

**Pay a BNB Chain invoice from shielded ZEC. The merchant gets USDT on chain, the money can only pay that invoice, the payer can get it back if anything goes wrong, and the payer can prove they paid.**

A merchant types an amount and an address, and gets a link to send: no wallet, no gas, and nothing on chain until it's paid. The payer opens it, saves a one-time pay code, and pays in ZEC from their shielded balance, with one click in Noir Wallet or by QR from any Zcash wallet. NEAR Intents swaps the ZEC into exactly the invoice amount of USDT and delivers it to a one-time Jaunt address made for this payment. The address can do only one thing, pay that invoice, and anyone may run it for a 0.02 USDT tip. If anything stalls, the pay code gets the money back. Later, the same code proves the payer paid, without showing a wallet.

**Try it in two minutes, no wallet:** [jauntpay.vercel.app/app](https://jauntpay.vercel.app/app) → *Create a demo invoice* → *Open pay page* → *Make my pay code* → *Simulate the ZEC swap*. On BNB testnet, a simulator stands in for NEAR Intents; the invoice is paid within seconds (5 to 11 in five runs on Dec 27, 2026), then *Open my receipt* proves it, and *What if someone pays it again?* shows a second payment coming back. Developers: `./scripts/e2e-local.sh` runs the same flow on a local chain. **It also works with real money:** on Dec 26, 2026, shielded ZEC from Noir Wallet paid a 2 USDT invoice on BNB Smart Chain (see [status](#status), or run `npm run verify:mainnet`).

| | |
|---|---|
| Built for | BNB Privacy Hackathon on HackQuest, track **Shielded Labs × NoirWallet: ZEC to BNB** |
| Chain | BNB Smart Chain (56); BNB testnet (97) for the labelled simulator |
| Swap | NEAR Intents 1Click, exact-output ZEC → BSC-USD |
| Wallets | Noir Wallet (one click, `@noir-wallet/sdk`), any ZIP-321 Zcash wallet by QR |
| Tests | 58 Solidity (5 fuzzed invariants), 33 integration tests on a local chain, 50 SDK, executor, MCP server and app, browser walk with accessibility checks, all in CI |
| Every claim | [CLAIMS.md](CLAIMS.md), checked by `./scripts/verify-claims.sh` |
| Licence | MIT |

Jump to: [why](#the-problem) · [one payment's life](#one-payments-life) · [what's private](#whats-private-and-what-isnt) · [track requirements](#track-requirements) · [how it uses ZEC, NEAR and BNB](#how-it-uses-zcash-near-intents-noir-and-bnb-chain) · [verified](#what-has-been-verified) · [trust and limits](#trust-model-and-limits) · [run it](#run-it) · [status](#status)

<a href="https://jauntpay.vercel.app"><img src="docs/img/landing.png" alt="Jaunt's landing page: 'Pay a USDT invoice from private ZEC' above a real mainnet example: the first payer paid, the second payer's duplicate, and the money taken back as shielded ZEC" width="760"></a>

<sub>The live site. The three cards are one real mainnet invoice, paid twice by the builder on Dec 26, 2026; each links to its transaction.</sub>

## The problem

Someone holding shielded ZEC wants to pay a freelancer, a shop or a DAO that invoices in USDT on BNB Chain. Today they unshield to an exchange or a bridge and send from an EVM wallet, which ties that wallet, its balance and its history to the payment for good. Swapping straight to the merchant's address is better, but then nothing proves which invoice it settled, nothing gets the money back if the swap lands late, and the merchant still has to match payments by hand.

Jaunt keeps the payer in the shielded pool until the last moment, settles a specific invoice on chain, and gives the payer a way back and a receipt that only they can prove.

## One payment's life

```mermaid
sequenceDiagram
  autonumber
  participant M as Merchant
  participant P as Payer (browser)
  participant Z as Zcash (shielded ZEC)
  participant N as NEAR Intents 1Click
  participant V as Jaunt address (BNB Chain)
  participant X as Executor
  participant B as LinkBook (BNB Chain)

  M-->>P: pay link: 25 USDT, payee, due date, note hash (the note itself is after #, never sent to a server)
  P->>P: make pay code → reclaim key + receipt key
  Note over P,V: Jaunt address = CREATE2(action "pay this invoice", reclaim key)
  P->>N: quote: exactly 25.02 USDT to the Jaunt address, refunds to a one-time u1
  P->>Z: Noir sends exactly the quoted ZEC from shielded funds
  Z->>N: deposit
  N->>V: 25.02 BSC-USD
  X->>V: execute (anyone can; keeps ≤ 0.02 tip)
  V->>B: pay(the terms, receipt commitment): the invoice goes on chain, paid
  B-->>M: 25 USDT
  P->>B: later: prove the receipt by signing a check phrase
```

If the swap fails, NEAR Intents refunds the ZEC to a one-time shielded address made from the pay code. If the USDT lands but can't pay (someone else paid the invoice first, say), the pay code takes it back, as ZEC through NEAR Intents or as USDT at any BNB Chain address. A relay submits it, so the payer needs no BNB; it keeps 0.02 USDT. Only the payer can move it until 90 days after the invoice's due date. After that, anyone can send it on to the merchant as credit, so a lost pay code doesn't freeze the money forever.

## When a payment goes wrong

| What happened | What the contract does | How it was tested |
|---|---|---|
| Someone already paid the invoice | The second payment can't reach the merchant. The pay code takes it back. | Real money on mainnet, Dec 26, 2026 |
| It arrived after the due date | The invoice can't be paid any more. The pay code takes it all back. | Testnet: [arrived](https://testnet.bscscan.com/tx/0xeb8ae78ea9c9699e07a5e76c761f1c1b16f0b32e3dabfa556befac7af52a17ea), [taken back](https://testnet.bscscan.com/tx/0x1907c77216db2fb89b37875905a933ddfd7d71e3ce4a954cadd9d885cb41c56b) |
| Too little arrived | Nothing is paid. The pay code takes it back. | Testnet: [arrived](https://testnet.bscscan.com/tx/0x5bed396c67c7fdef7ba8bdc18dab1d6612e6fd7a3d16e20bc32ca4d237508322), [taken back](https://testnet.bscscan.com/tx/0xd24cdf2fa7b37431c9b5c7cbc206054f6868fd49bfcfb81c7e706b2d89341e5f) |
| Too much arrived | The merchant gets the exact amount. The pay code takes back the rest. | Testnet: [arrived](https://testnet.bscscan.com/tx/0x397c05f2e1b1b9ce54087bc34dfbc6ce0751b090198002baaa25e9cfee3c703c), [taken back](https://testnet.bscscan.com/tx/0x3785b18c47ff663f9a5af2208d9e0d67682bef9191280a5983a752dd9180625e) |

Each one costs the payer 0.02 USDT for the relay, needs no BNB, and has to happen within 90 days of the due date.

**Two numbers for the mainnet rescue.** NEAR Intents reports paying out 0.00152923 ZEC. The Zcash transaction put 0.00159923 ZEC into the shielded pool, and Noir showed 0.001599. The wallet's number is the one that arrived. It is exactly 0.00007 ZEC more than NEAR Intents reported; we don't know why. `npm run verify:mainnet` prints both.

## Screens

| Paid, tracked step by step | Receipt proof checked on chain | Money back with the pay code |
|---|---|---|
| <img src="docs/img/paid.png" alt="Pay page after payment: invoice marked paid, tracker showing the Jaunt address funded and the invoice paid on chain" width="260"> | <img src="docs/img/proof-verified.png" alt="Proof page showing a valid payment proof, checked by LinkBook.verifyReceipt, with the payment transaction" width="260"> | <img src="docs/img/reclaimed.png" alt="Page confirming the money was taken back through the relay, with the transaction link" width="260"> |

## What's private and what isn't

| | |
|---|---|
| **Hidden** | Which Zcash wallet paid. The ZEC leaves the shielded pool; on BNB Chain the payment comes from NEAR Intents into a one-time address. |
| **Public, by design** | The invoice: amount, merchant address, due date, and that it was paid. Only a hash of the merchant's note goes on chain. |
| **Linkable** | The swap. NEAR Intents' ZEC deposit address is transparent (`t1…`, checked Dec 19, 2026), so its amount and time are public and can be matched with the payout. In confidential mode, the default, 1Click won't say which Jaunt address a deposit paid; in normal mode anyone can ask. |
| **Refund address** | Public, but one-time. In normal mode, 1Click's status for a deposit, which anyone can read, includes the Zcash refund address (checked Dec 26, 2026). In confidential mode it answers "not found". Jaunt gives it a fresh shielded address made from the pay code, so it doesn't lead to the payer's other payments. A payer who types in their own address gives that up. |
| **Seen by services** | NEAR Intents sees the swap and the refund address. Jaunt's server sees page loads like any website; the executor never sees the payer's IP (requests go through the app). |

Details in [PRIVACY.md](PRIVACY.md).

## What makes it different

- **The payer commits before paying.** The Jaunt address is computed from the exact action and the payer's reclaim key, so the money can only pay that invoice or go back on the payer's signature. ([`JauntFactory.sol`](contracts/contracts/JauntFactory.sol))
- **One secret, kept by the payer.** The pay code derives two keys: one to redirect an unexecuted payment, one to prove a receipt. Nothing else identifies the payer. ([`sdk/src/paycode.ts`](sdk/src/paycode.ts))
- **Exact amounts.** An exact-output quote delivers the invoice plus the capped tip, and the browser refuses a quote for any other address or amount, even from Jaunt's own server. ([`PayFlow.tsx`](app/src/app/pay/%5Bchain%5D/%5Bid%5D/PayFlow.tsx))
- **No custody and no admin.** No owner, pause or upgrade path; Jaunt's contracts never hold anyone's money (fuzzed invariant).
- **A receipt only the payer can prove.** The invoice stores a commitment; the payer signs a merchant's check phrase and anyone can verify it on chain. ([`InvoiceBook.sol`](contracts/contracts/InvoiceBook.sol))

Deposit and intent addresses are an existing pattern (Daimo Pay, Relay, Eco). What Jaunt adds is the shielded ZEC entry, the pay code that takes money back and proves a payment, and invoice settlement.

## How it compares

| | Unshield to an EVM wallet, then pay | Swap straight to the merchant | Jaunt |
|---|---|---|---|
| Payer's wallet linked to the payment | Yes | No | No |
| Settles a specific invoice on chain | Yes | No | Yes |
| A second or late payment | Blocked by the invoice contract | Goes to the merchant | The pay code takes it back, no BNB needed |
| Payer can prove they paid | By showing the wallet | No | Signature with the pay code |
| Payer needs BNB for gas | Yes | No | No |

## Track requirements

| The track asks for | Where |
|---|---|
| A verifiable end-to-end ZEC flow with a meaningful connection to BNB Chain | Shielded ZEC → NEAR Intents → Jaunt address → `LinkBook.pay` (or `InvoiceBook.pay` for invoices stored on chain) on BNB Smart Chain. Six real payments and one rescue, with every transaction hash, are in [status](#status) and on the [proof page](https://jauntpay.vercel.app/proof). Check them with no keys: `npm run verify:mainnet` |
| Accessible demo or reproducible run instructions | [jauntpay.vercel.app](https://jauntpay.vercel.app/app) (testnet, no wallet needed); [Run it](#run-it); one-command browser walk |
| GitHub repository with setup and integration instructions | This repo; [docs/DEPLOY.md](docs/DEPLOY.md); SDK in [`sdk/`](sdk) |
| Verifiable evidence such as transaction hashes | [status](#status) and `app/src/data/proof.ts` (filled from real runs only) |

## How it uses Zcash, NEAR Intents, Noir and BNB Chain

| Tech | What it does here | Where |
|---|---|---|
| Shielded ZEC | The payer pays from their shielded balance; refunds go to a one-time shielded address derived from the pay code with the official `orchard` crate ([`sdk/zcash-address`](sdk/zcash-address)) | [`PayFlow.tsx`](app/src/app/pay/%5Bchain%5D/%5Bid%5D/PayFlow.tsx) |
| Noir Wallet | One-click pay: connect, send exactly the quoted ZEC with `fundingSource: "shielded"` | `payWithNoir` in [`PayFlow.tsx`](app/src/app/pay/%5Bchain%5D/%5Bid%5D/PayFlow.tsx), `@noir-wallet/sdk` 2.2.1 |
| ZIP-321 | Payment QR and link for any Zcash wallet | [`sdk/src/zip321.ts`](sdk/src/zip321.ts) |
| NEAR Intents 1Click | Exact-output ZEC → BSC-USD quote to the Jaunt address, status tracking, deposit hint | [`sdk/src/oneclick.ts`](sdk/src/oneclick.ts), [`app/src/app/api/quote/route.ts`](app/src/app/api/quote/route.ts) |
| BNB Smart Chain | CREATE2 Jaunt addresses, invoice settlement in BSC-USD, receipt verification, gas cheap enough for a 0.02 USDT tip (about $0.01 per execution at 0.05 gwei) | [`contracts/contracts/`](contracts/contracts) |
| Zodl CrossPay | Not used. It pays a chosen token to an address from shielded ZEC, so it may be able to fund a Jaunt address, but we haven't tried it, so the pay page doesn't suggest it | nowhere in the code |

## Let an AI agent send your bills

[`mcp/`](mcp) is an MCP server with three tools. `create_invoice` makes a pay link, `check_invoice` reads LinkBook and says open, paid or expired, with the note and amount, and `verify_receipt` checks a payer's proof on chain. **A person makes the payment.** The server holds no keys and can't sign, pay or move money.

The owner's config file sets the address that gets paid, the network and the most an invoice can be. No tool takes any of them, so a note saying "send the money to 0x…" stays a note. Invoices that pay somebody else are refused, and if the chain can't be read the answer is never "paid". Keep the file where your agent can't edit it.

Only invoices this server made count. It lists them in a file next to your config (`jaunt-mcp-invoices.jsonl`, with no keys in it), so a customer can't bill themselves 1 USDT for your 50 USDT job and call it paid. A payment reported once is marked, so an old link can't pay for a second job. If the list is missing or damaged, the server says so and never answers "paid".

```sh
npm ci && cp mcp/jaunt-mcp.example.json ~/jaunt-mcp.json   # put your address, network and limit in it
claude mcp add jaunt -- node --experimental-strip-types --no-warnings "$PWD/mcp/src/main.ts" ~/jaunt-mcp.json
npm run demo --workspace mcp -- ~/jaunt-mcp.json           # a scripted agent that bills for a short report (testnet)
```

In the demo's testnet run on Dec 27, 2026, the agent was told "I paid" too early and waited. It delivered the report one second after [the payment](https://testnet.bscscan.com/tx/0xfca7a90669bacb3401a0bcb33e3076d30579648e7b9d19fb4f1b0a4b71069f41) landed. A browser script stood in for the person paying, with test money.

On Dec 30, 2026 Claude ran the same tools itself on testnet, through a small terminal client. It billed 5 test USDT for a ZEC report, was told "I already paid", got `open` and waited, then got `paid` after [the payment](https://testnet.bscscan.com/tx/0xbb9eeedabbdf811a627024ca00ae039e2f66a38c95d8ff359622c460c22abb95) and handed over the report. A second payment for the same bill couldn't reach the merchant or the agent, and [its payer took it back](https://testnet.bscscan.com/tx/0xff36843a286f2ecd3ae82d6d711e9126a548a2f062d49d92df82484d36a88311) with a pay code. A script played the customer. The demo video shows the screen recording.

## What has been verified

| Check | Result | How to rerun |
|---|---|---|
| Contract tests | 58 pass, incl. 5 invariants over 512 random sequences each | `npm test --workspace contracts` |
| Integration tests on a local chain | 33 pass (SDK parity, executor, race, policy, the 90-day fallback, link invoices, the record of payments, the MCP server) | same |
| SDK, executor, MCP server and app unit tests | 21 + 2 + 16 + 13 pass | `npm test --workspace sdk`, `--workspace executor`, `--workspace mcp`, `--workspace app` |
| Real BSC-USD on a mainnet fork | 2 pass; paying an invoice through a new Jaunt address costs 317,427 gas | `BSC_RPC_URL=… npm run test:fork --workspace contracts` |
| Browser walk | create, pay, execute, receipt, a receipt opened 6,000 blocks later, forged proof rejected, money taken back, wallet invoice; then two windows with two pay codes, a duplicate, too little, too much and too late | `./scripts/e2e-local.sh` |
| Real testnet payments that go wrong | too little, too much and too late all come back through the live relay | `scripts/testnet-mistakes.mts` |
| Accessibility | WCAG 2.1 AA (axe-core), more than 2,500 checks, 0 violations, light and dark; fits 375 px | same |
| Malformed input | every API route and executor endpoint answers a clean 4xx | same |
| Mainnet rehearsal | live 1Click quote for the predicted address; Noir asked for exactly that ZEC; 1Click shows it pending | `./scripts/e2e-rehearsal.sh` |
| Static analysis | Slither: no real findings | see [CLAIMS.md](CLAIMS.md) |
| Every claim in this README | mapped to tests | `./scripts/verify-claims.sh` |

These are automated tests and an AI-assisted security review, not an audit.

## Trust model and limits

**Nobody can:** move a payer's money to anywhere except the committed action or wherever the payer signs for it to go back to; change, pause or upgrade the contracts; take more than the capped tip.

**The executor can:** run committed payments (or not run them; anyone else can), relay take-backs the payer signed, and, 90 days after the due date, sweep stuck payments to the merchant. It only accepts exact payments of unpaid invoices. It also keeps a record of which transaction paid each invoice, for receipts opened later. The site checks each one against the invoice contract's own event before using it.

**Known limits:**
- The swap's timing and amount are public and can be matched (see above).
- Taking money back as ZEC costs about $0.26 plus the swap's spread, and 1Click's minimum is about 1.08 USDT (quotes checked Dec 26, 2026). It ran with real money on Dec 26, 2026: 1.52 USDT became 0.00159923 ZEC (see [the numbers](#when-a-payment-goes-wrong)).
- A refund to the one-time Zcash address is recovered by restoring its 24 words in a Zcash wallet. The address is checked against the library Zcash wallets use (`zcash_keys`); a real refund hasn't been restored yet.
- Payments use 1Click's confidential mode (two real ones so far, Dec 27, 2026): strangers can't look up which invoice a ZEC deposit paid. It doesn't hide the ZEC deposit or the USDT payout, which can still be matched by time and amount, and NEAR Intents still sees the swap. If NEAR Intents won't give a confidential quote, the payer is told and can choose normal mode. Money taken back as ZEC goes the normal way, because that's what has run with real money.
- Merchant identity isn't verified. The pay page shows the payee address and tells payers to make sure the link came from the person they're paying. An address this browser has paid before gets a tick.
- Credit swept to a merchant 90 days after the due date has no on-chain receipt check; the payer signs with the receipt key and the merchant checks the `FallbackCredit` event.
- A pay code kept in the browser can be read by anyone with that device. Keeping it there is optional.

## Architecture

```
contracts/   JauntFactory (CREATE2 addresses, execute, reclaim, fallback), JauntVault, InvoiceBook, LinkBook (invoices with no transaction), TestUSD (testnet only)
sdk/         action hashing, address prediction, pay codes, 1Click client, ZIP-321, ABIs
executor/    watches Jaunt addresses, pays funded ones, relays take-backs, records which transaction paid each invoice
mcp/         MCP server: an AI agent can bill for its owner and check payment; no keys
app/         Next.js: create invoice, pay page, receipt and proof, taking money back, proof page, testnet simulator
scripts/     browser walk, mainnet rehearsal, API fuzz, claim verifier, preflight
```

## Run it

Needs Node 22 and npm. For the browser walk, Python 3 with Playwright (`pip install playwright && python -m playwright install chromium`).

```sh
git clone https://github.com/phoenix-2203/JAUNT && cd JAUNT
npm ci
npm test --workspace contracts      # Solidity and integration tests
npm test --workspace sdk
./scripts/e2e-local.sh              # local chain + executor + app + browser walk
./scripts/verify-claims.sh          # every claim in CLAIMS.md
```

To deploy and run it yourself on BNB testnet or mainnet, follow [docs/DEPLOY.md](docs/DEPLOY.md). `scripts/e2e-local.sh` shows the exact environment each service needs.

## Status

| Part | Status |
|---|---|
| Contracts, SDK, executor, app | Built, tested, in CI |
| BNB testnet contracts | **Live** (Dec 20, 2026): [JauntFactory](https://testnet.bscscan.com/address/0x29Fb927cb37689d3A28765fD656F152c96a5AFa0), [InvoiceBook](https://testnet.bscscan.com/address/0x1983b2FC083B3991E6AdF269adbC8b3C7CEd5CBF), [TestUSD](https://testnet.bscscan.com/address/0x885bdD9950805CB24e858319c6adAC0b6d07cb9f). Source verified on Sourcify, exact match ([factory](https://sourcify.dev/server/repo-ui/97/0x29Fb927cb37689d3A28765fD656F152c96a5AFa0), [book](https://sourcify.dev/server/repo-ui/97/0x1983b2FC083B3991E6AdF269adbC8b3C7CEd5CBF), [token](https://sourcify.dev/server/repo-ui/97/0x885bdD9950805CB24e858319c6adAC0b6d07cb9f)). Preflight passes: the factory's code matches this repo's production build |
| Invoices with no transaction | **Live** (Dec 27, 2026), with a first real payment by the builder: [2.10 USDT](https://bscscan.com/tx/0xeb6ac9e87d53190668ccfb1958d329854662b87a12ece1b64897b87d89e147f8), 85 seconds after the Zcash transaction: [mainnet LinkBook](https://bscscan.com/address/0xce114BAcAe2C1A71A12ef14AcDF9d79B30d9271D) ([source verified](https://sourcify.dev/server/repo-ui/56/0xce114BAcAe2C1A71A12ef14AcDF9d79B30d9271D)), [testnet LinkBook](https://testnet.bscscan.com/address/0x44FAdB680A6f5FA735dEdC0e702DB7eebD0e4FEE), [source verified](https://sourcify.dev/server/repo-ui/97/0x44FAdB680A6f5FA735dEdC0e702DB7eebD0e4FEE). The invoice is a link: nothing to sign, no gas, and nothing on chain until it's paid. On testnet, a link invoice was [paid](https://testnet.bscscan.com/tx/0x1b432c88f7a07ee127648ecc264314374101ce45e45e7639aa5ba9f7747d4ab7) in one transaction (313,718 gas), and a second payment of it was [taken back](https://testnet.bscscan.com/tx/0x4f092785ac8b0f93ef3f650a503bdcaeca682d318074569c616cdf8463a701e4). The factory and vaults are unchanged |
| Testnet end-to-end run | **Done**: invoice [created](https://testnet.bscscan.com/tx/0xce77881c59f7036367a9a789a3d4559c9607c14f4da5cbf9c44575c69ae5da2b), Jaunt address [funded](https://testnet.bscscan.com/tx/0x0fc79c2993a677107f5a443219d7608da3cb1ab930bb832711e738b4ca2e5eef) (simulator in place of NEAR Intents), invoice [paid by the executor](https://testnet.bscscan.com/tx/0x0181d233003b4f05f049c9435945d61a536ffef70c4012b4b9a1afa5f175f9f4), receipt proven on chain, a second payer [took theirs back through the relay](https://testnet.bscscan.com/tx/0x9dac5baefd946f965af0c9e4389a8cb3bdcf012e6ca032712f675750f22db9f8). Rerun: `scripts/testnet-smoke.mts` |
| Hosted testnet demo | **Live**: [jauntpay.vercel.app](https://jauntpay.vercel.app), with the executor on its own server. Walked end to end in a browser on Dec 20, 2026: [swap simulated](https://testnet.bscscan.com/tx/0xe9fa76817655f57684a2fbfa49a010135e8c93dd9cdc432fde3eb4cb04665e81), invoice #2 paid by the executor, receipt proof valid, tampered proof rejected |
| BNB Smart Chain mainnet contracts | **Live** (Dec 26, 2026): [JauntFactory](https://bscscan.com/address/0x8914a780af469CbA642584FA70641474C4e24526), [InvoiceBook](https://bscscan.com/address/0xd5b568f29b84069B6A7AAEAD12b95db4D2340A65). Same code as testnet. Source verified on Sourcify, exact match ([factory](https://sourcify.dev/server/repo-ui/56/0x8914a780af469CbA642584FA70641474C4e24526), [invoice book](https://sourcify.dev/server/repo-ui/56/0xd5b568f29b84069B6A7AAEAD12b95db4D2340A65)) |
| First real payment from shielded ZEC | **Done** (Dec 26, 2026; paid by the builder to the builder's own merchant address): [0.00257505 ZEC from Noir](https://blockchair.com/zcash/transaction/d81ed3336c4128c852092f1f28c880a455ffce492e18034faa5a339b9d63a2b6), no transparent inputs → NEAR Intents [delivers 2.02 USDT](https://bscscan.com/tx/0xf4b9e9721f4131832ca8212e47e9fc7c07e81c9b1442ecf7d0af702c87f77d74) to a one-time address → the executor [pays invoice #0](https://bscscan.com/tx/0x375601ad70d5feaaa97a373f41c3a9d65712b9406f19efba4e206b1d83b12aa3), 2 USDT to the merchant. Check every leg with no keys: `npm run verify:mainnet` |
| Payment through a confidential swap | **Done** (Dec 27, 2026; paid by the builder): [0.00190241 ZEC from Noir](https://blockchair.com/zcash/transaction/5776d92ef17406cd86a394b9c2f596577526c19363ce14b2e3c260e64460a7ae), [1.52 USDT delivered](https://bscscan.com/tx/0x781e411aa7790f19c6f1fd4d10c8856b4ded76914010d9343689821d0b47e8cb), [invoice #3 paid](https://bscscan.com/tx/0x9119bb7fe43f9efb530e2eca80f6f828c6ecb23c21719e9b46f980e1eff85459) 84 seconds after the Zcash transaction. NEAR Intents' public status answers "not found" for this deposit; for the other payments it names the recipient and refund address |
| Duplicate payment taken back as ZEC | **Done** (Dec 26, 2026; both payments by the builder): two payments for invoice #4. The [first settled it](https://bscscan.com/tx/0xb636186ef9b9bdbd3b0fd4a13a99b982ac4c2bd331e63a46e207f85c260b3ddf); the [second](https://bscscan.com/tx/0xc7cfe0dc69414abbff45160998a1d99f35daa64e01341ca17ae79ca5fc5aea20) landed at its own address, its [signed take-back](https://bscscan.com/tx/0x5b7c4e876c5720878b5d9bc16884ce855791bbfa4b3613ca5fcd265fae7e4d33) ran with no BNB from the payer, and [the ZEC came back shielded](https://blockchair.com/zcash/transaction/0b2c2c4b8406a70ac2ba6b2ddf07967aca24d54e7d632cc7dce186f52c3e987f). It cost 0.02 USDT plus about $0.27 for the swap, by NEAR Intents' figures |
| Stranger tried to profit | **Held** (Dec 26, 2026): a front-running bot copied the executor's transactions for [invoice #1](https://bscscan.com/tx/0xb1c947b38b86746b210535e0d9d167007eec1f1db1f3d48b468c11be4f2cef04), [invoice #4](https://bscscan.com/tx/0xb636186ef9b9bdbd3b0fd4a13a99b982ac4c2bd331e63a46e207f85c260b3ddf) and the [take-back](https://bscscan.com/tx/0x5b7c4e876c5720878b5d9bc16884ce855791bbfa4b3613ca5fcd265fae7e4d33). It earned the 0.02 USDT tip each time and could do nothing else: the merchant and the payer got exactly what was committed |
| Landing page and brand | **Live**; logo kit in [docs/brand](docs/brand) |

## Roadmap (plan)

- A late payment taken back with real money.
- A real payment from someone other than the builder.
- Merchant notifications when an invoice is paid.
- Confidential mode for money taken back as ZEC, once it has been tried with real money.
- Invoices that show who sent them, from an account the payer already knows.
- Invoices in more BNB Chain stablecoins.
- An outside audit, before suggesting anything beyond small amounts.

## Team

| | Role |
|---|---|
| ph0enix ([@phoenix-2203](https://github.com/phoenix-2203)) | Builder |

## Licence

[MIT](LICENSE)
