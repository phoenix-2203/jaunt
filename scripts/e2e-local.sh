#!/usr/bin/env bash
# One-command local check: a Hardhat chain posing as BNB testnet (97), the contracts, the executor,
# the app, then a headless browser walking the payer flow. E2E_PROD=1 runs a production build. Uses Hardhat's public dev keys only.
set -euo pipefail
set -m
cd "$(dirname "$0")/.."
ROOT=$PWD
LOGS=${LOGS:-$ROOT/.e2e}; mkdir -p "$LOGS"
rm -f "$LOGS/intents.json" "$LOGS/payments.json" # from another run's chain
K0=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 # deployer
K1=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d # executor
K2=0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a # simulator and demo merchant
pids=()
# Each service runs in its own process group so cleanup stops its children too (next spawns a server).
cleanup() { for p in "${pids[@]}"; do kill -- "-$p" 2>/dev/null || kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT

for port in 8545 8787 3100; do
  if curl -s -o /dev/null "http://127.0.0.1:$port"; then echo "port $port is already in use; stop the old run first"; exit 1; fi
done

wait_for() { for _ in $(seq 1 240); do curl -sf "$1" >/dev/null 2>&1 && return 0; sleep 1; done; echo "timed out waiting for $1"; exit 1; }

(cd contracts && npx hardhat node --chain-id 97 >"$LOGS/node.log" 2>&1) & pids+=($!)
for _ in $(seq 1 60); do curl -sf -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:8545 >/dev/null && break; sleep 1; done

rm -rf contracts/ignition/deployments/local-e2e
(cd contracts && echo y | BSC_TESTNET_RPC_URL=http://127.0.0.1:8545 DEPLOYER_PRIVATE_KEY=$K0 \
  npx hardhat ignition deploy ignition/modules/JauntTestnet.ts --network bscTestnet --deployment-id local-e2e >"$LOGS/deploy.log" 2>&1)
addr() { node -e "console.log(require('./contracts/ignition/deployments/local-e2e/deployed_addresses.json')['$1'])"; }
(cd contracts && echo y | BSC_TESTNET_RPC_URL=http://127.0.0.1:8545 DEPLOYER_PRIVATE_KEY=$K0 \
  npx hardhat ignition deploy ignition/modules/LinkBook.ts --network bscTestnet --deployment-id local-e2e >>"$LOGS/deploy.log" 2>&1)
FACTORY=$(addr 'Jaunt#JauntFactory'); BOOK=$(addr 'Jaunt#InvoiceBook'); TOKEN=$(addr 'JauntTestnet#TestUSD'); LINK_BOOK=$(addr 'LinkBook#LinkBook')
echo "factory $FACTORY  book $BOOK  token $TOKEN"

(cd executor && INVOICE_BOOK=$BOOK LINK_BOOK=$LINK_BOOK INVOICE_TOKEN=$TOKEN CHAIN_ID=97 RPC_URL=http://127.0.0.1:8545 EXECUTOR_PRIVATE_KEY=$K1 FACTORY_ADDRESS=$FACTORY PORT=8787 POLL_MS=2000 \
  STORE_PATH="$LOGS/intents.json" node --experimental-strip-types src/server.ts >"$LOGS/executor.log" 2>&1) & pids+=($!)
wait_for http://127.0.0.1:8787/health

(cd app && export NEXT_PUBLIC_BSC_FACTORY= NEXT_PUBLIC_BSC_BOOK= NEXT_PUBLIC_BSC_EXECUTOR_URL= NEXT_PUBLIC_BSC_TESTNET_RPC_URL=http://127.0.0.1:8545 NEXT_PUBLIC_BSC_TESTNET_FACTORY=$FACTORY NEXT_PUBLIC_BSC_TESTNET_BOOK=$BOOK NEXT_PUBLIC_BSC_TESTNET_LINK_BOOK=$LINK_BOOK NEXT_PUBLIC_BSC_LINK_BOOK= \
  NEXT_PUBLIC_BSC_TESTNET_TOKEN=$TOKEN NEXT_PUBLIC_BSC_TESTNET_EXECUTOR_URL=http://127.0.0.1:8787 SIMULATOR_PRIVATE_KEY=$K2
  if [ "${E2E_PROD:-}" = 1 ]; then npx next build >"$LOGS/build.log" 2>&1 && exec npx next start -p 3100 >"$LOGS/app.log" 2>&1
  else exec npx next dev -p 3100 >"$LOGS/app.log" 2>&1; fi) & pids+=($!)
wait_for http://127.0.0.1:3100/app

APP_URL=http://localhost:3100 SHOTS_DIR="$LOGS/shots" TOKEN=$TOKEN python3 scripts/e2e_walk.py
APP_URL=http://localhost:3100 SHOTS_DIR="$LOGS/shots" TOKEN=$TOKEN BOOK=$BOOK python3 scripts/e2e_mistakes.py
APP_URL=http://localhost:3100 SHOTS_DIR="$LOGS/shots" TOKEN=$TOKEN BOOK=$BOOK LINK_BOOK=$LINK_BOOK python3 scripts/e2e_mistakes.py
APP_URL=http://localhost:3100 python3 scripts/api_fuzz.py
