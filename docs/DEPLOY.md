# Deploying Jaunt

Testnet first, then mainnet. Each step says who does it. Nothing secret goes in the repo or in chat.

## 1. Contracts (BNB testnet)

Needs tBNB on the deployer address (about 0.05 is plenty).

```sh
cd contracts
npx hardhat keystore set DEPLOYER_PRIVATE_KEY   # or export it in your shell for this command only
export BSC_TESTNET_RPC_URL=https://bsc-testnet-rpc.publicnode.com
npm run deploy:testnet
cat ignition/deployments/bsc-testnet/deployed_addresses.json
```

This deploys `JauntFactory`, `InvoiceBook` and the valueless `TestUSD`. Optional, with a free BscScan/Etherscan key in `ETHERSCAN_API_KEY`:

```sh
npm run verify:testnet
```

## 2. Executor (Render, Railway or any Docker host)

The executor watches funded Jaunt addresses and pays their invoices. It needs its own key with a little gas (0.01 tBNB lasts hundreds of payments).

**Render:** New, then Blueprint, then this repo. `render.yaml` sets everything except three values you type into Render's dashboard:

| Variable | Value |
|---|---|
| `FACTORY_ADDRESS` | `Jaunt#JauntFactory` from step 1 |
| `INVOICE_BOOK` | `Jaunt#InvoiceBook` from step 1 |
| `LINK_BOOK` | optional: `LinkBook#LinkBook`, from `ignition/modules/LinkBook.ts`. Defaults to Jaunt's own deployment for the chain |
| `INVOICE_TOKEN` | optional: the only token it runs payments and take-backs in. Defaults to BSC-USD on mainnet |
| `LOGS_RPC_URLS` | optional: nodes for the record of payments, best at searching first, then ones with older blocks. Defaults to public nodes. The record is `payments.json`, next to `STORE_PATH`; it can always be rebuilt from the chain |
| `EXECUTOR_PRIVATE_KEY` | the executor wallet's key |

The blueprint uses a 1 GB disk (paid plan) so waiting payments survive restarts. On a free plan, remove the `disk` block: payments still go through, because the pay page re-registers every time a payer opens it, but a restart forgets payments nobody reopens.

**Any Docker host:**

```sh
docker build -f executor/Dockerfile -t jaunt-executor .
docker run -d -p 8787:8787 -v jaunt-data:/data \
  -e CHAIN_ID=97 -e RPC_URL=https://bsc-testnet-rpc.publicnode.com \
  -e FACTORY_ADDRESS=0x… -e INVOICE_BOOK=0x… -e EXECUTOR_PRIVATE_KEY=0x… jaunt-executor
```

Check it: `curl https://<executor>/health` returns its chain, factory, invoice book, address and `fallbackDelaySeconds` (7776000). On testnet the app makes new-style pay codes only once the executor reports that value, so update the executor whenever you like: nothing breaks in between. To update a running container, run `sudo ./scripts/vps-update-executor.sh` from the repo on that host; it keeps the settings and data, and rolls back if the new one is not healthy.

## 3. App (Vercel)

New Project, then import this repo, with **Root Directory** `app` (Vercel installs the workspace from the repo root). Environment variables:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_BSC_TESTNET_FACTORY` | from step 1 |
| `NEXT_PUBLIC_BSC_TESTNET_BOOK` | from step 1 |
| `NEXT_PUBLIC_BSC_TESTNET_TOKEN` | `JauntTestnet#TestUSD` from step 1 |
| `NEXT_PUBLIC_BSC_TESTNET_EXECUTOR_URL` | the executor's URL from step 2 |
| `SIMULATOR_PRIVATE_KEY` | the simulator wallet's key (testnet only; it mints TestUSD and creates demo invoices) |

Leave the mainnet (`NEXT_PUBLIC_BSC_*`) values empty until step 5. `NEXT_PUBLIC_*` values are baked in at build time, so redeploy after changing them.

## 4. Preflight

Read-only; sends nothing.

```sh
(cd contracts && npx hardhat build --build-profile production)
cd app && CHAIN_ID=97 RPC_URL=https://bsc-testnet-rpc.publicnode.com \
  FACTORY=0x… BOOK=0x… TOKEN=0x… EXECUTOR_URL=https://<executor> SIMULATOR=0x<simulator address> \
  node --experimental-strip-types ../scripts/preflight.mts
```

Then walk it by hand: `/app`, Create a demo invoice, Open pay page, Make my pay code, Simulate the ZEC swap, Open my receipt, Make a proof link.

## 5. Mainnet

Only after step 4 passes and a testnet payment has gone through end to end. Rehearse first: `./scripts/mainnet-fork-rehearsal.sh` deploys this exact module to a local fork of BNB Chain mainnet, runs preflight, starts the executor with mainnet settings and pays a 25 BSC-USD invoice. Last run (Dec 22, 2026, fork block 140,790,355): all preflight checks pass, the merchant got 25 BSC-USD, the executor kept the 0.02 tip, the Jaunt address was left empty.

**Gas, measured:** deploying the factory and invoice book costs 2,097,113 gas; creating an invoice 140,944; executing a payment through a new Jaunt address 335,625. BNB Chain's gas price on Dec 22, 2026 was 0.05 gwei, so deploying costs about 0.0001 BNB and each payment about 0.00002 BNB.

**Funding (owner):**

| Wallet | Address | Send | Why |
|---|---|---|---|
| Mainnet executor, which also deploys | `0xb77E6195F7B300E2983E85C741e08C421b07A14C` | 0.002 BNB | deploys two contracts (2.1M gas, about 0.0001 BNB at 0.05 gwei), then pays gas for payments (336k gas each). The contracts have no owner, so the deployer has no special powers |
| A new Noir wallet, used only for these tests | its shielded address | about 0.012 ZEC (~$10 at Dec 26 quotes) | a 2 USDT test (0.0026), one 2 USDT invoice paid twice (2 × 0.0026), an underpaid swap that refunds (0.001), Zcash fees and a margin. Expect to lose $1 to $1.50 in fees and spread; the rest comes back as USDT and ZEC |

The executor's key is fresh and only for mainnet; it lives in the gitignored `.secrets/mainnet-keys.json` and never goes in the repo or in chat. The testnet keys are never used on mainnet.

**Funding from one address:** the owner runs `npm run fund new` on their own computer, sends about 11 USDT and 0.003 BNB (BEP-20) to the address it prints, then runs `npm run fund go <u1 address>`. After a yes for each step, it sends the executor its BNB and swaps the USDT to shielded ZEC through 1Click. `npm run fund back <0x address>` returns what's left.

**Steps:**

1. Deploy: **done Dec 26, 2026** (factory `0x8914a780af469CbA642584FA70641474C4e24526`, book `0xd5b568f29b84069B6A7AAEAD12b95db4D2340A65`, 0.0001 BNB, Sourcify exact match). To repeat elsewhere: in `contracts/`, `BSC_RPC_URL=https://bsc-dataseed.bnbchain.org DEPLOYER_PRIVATE_KEY=<the executor's key> npm run deploy:bsc`, then `npx hardhat ignition verify bsc-mainnet --network bsc`. If the RPC refuses a request midway, run it again: Ignition resumes.
2. Executor on the VPS, from the repo: `sudo ./scripts/vps-executor-bsc.sh prepare` prints a public key. Encrypt the executor's key to it, then run `sudo ./scripts/vps-executor-bsc.sh start <encrypted text>`. It starts a second container next to the testnet one, adds `jaunt-exec-bsc.104-251-218-80.sslip.io` to the Caddyfile and reloads Caddy. The key is never shown.
3. App: the mainnet addresses and executor URL are built in (`app/src/lib/chains.ts`), so Vercel needs nothing. `NEXT_PUBLIC_BSC_FACTORY`, `NEXT_PUBLIC_BSC_BOOK` and `NEXT_PUBLIC_BSC_EXECUTOR_URL` override them; empty values switch mainnet off. The pay page doesn't offer a way to pay until the executor confirms the payment.
4. Preflight with `CHAIN_ID=56`, `TOKEN=0x55d398326f99059fF775485246999027B3197955` and the executor URL. Every line must say ok.
5. Real payments, in this order. (a) A 2 USDT invoice, paid with Noir (NEAR Intents won't deliver less than about 1.05 USDT). Wait for paid, then make a proof link. (b) One 2 USDT invoice, opened in two browser profiles; get both quotes before sending either, because the app won't quote a paid invoice. Pay both. One settles; on the other, choose *Take it back* and send it back as ZEC. Keep the invoice at 2 USDT or more: 1Click's minimum for the way back is about 1.08 USDT. (c) Send less ZEC than a quote asks for, and wait for the refund to the one-time address. (d) Restore that pay code's 24 words in a Zcash wallet and check the refund and the rescued ZEC are there.
6. Record the Zcash transaction, the 1Click deposit address, the BSC delivery transaction and the execute transaction in `app/src/data/proof.ts` and the README.

## Second address for the site

Some networks can't reach `jauntpay.vercel.app` (one Nigerian provider timed out on Dec 26, 2026). `sudo ./scripts/vps-site.sh` on the VPS serves the same site at `https://jaunt.104-251-218-80.sslip.io` by passing requests to the main one. Pay codes kept in a browser belong to one address, so a payer who switches must enter theirs.
