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
| `EXECUTOR_PRIVATE_KEY` | the executor wallet's key |

The blueprint uses a 1 GB disk (paid plan) so waiting payments survive restarts. On a free plan, remove the `disk` block: payments still go through, because the pay page re-registers every time a payer opens it, but a restart forgets payments nobody reopens until their due date.

**Any Docker host:**

```sh
docker build -f executor/Dockerfile -t jaunt-executor .
docker run -d -p 8787:8787 -v jaunt-data:/data \
  -e CHAIN_ID=97 -e RPC_URL=https://bsc-testnet-rpc.publicnode.com \
  -e FACTORY_ADDRESS=0x… -e INVOICE_BOOK=0x… -e EXECUTOR_PRIVATE_KEY=0x… jaunt-executor
```

Check it: `curl https://<executor>/health` returns its chain, factory, invoice book and address.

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

Only after step 4 passes and a testnet payment has gone through end to end.

1. Deploy with `npm run deploy:bsc` (`BSC_RPC_URL`, deployer with about 0.005 BNB). No `TestUSD` on mainnet; invoices use real BSC-USD.
2. A second executor with `CHAIN_ID=56`, the mainnet addresses, and its own key holding about 0.005 BNB.
3. In Vercel set `NEXT_PUBLIC_BSC_FACTORY`, `NEXT_PUBLIC_BSC_BOOK`, `NEXT_PUBLIC_BSC_EXECUTOR_URL`, optionally `ONE_CLICK_JWT`, and redeploy.
4. Preflight with `CHAIN_ID=56`.
5. First real payment: a small invoice (5 USDT) paid from shielded ZEC with Noir. Record every hash in `app/src/data/proof.ts`.
