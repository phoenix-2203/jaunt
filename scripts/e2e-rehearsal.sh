#!/usr/bin/env bash
# Mainnet rehearsal: a local chain reporting chain id 56, the real contracts, a test token at the
# real BSC-USD address, the app in production mode, live 1Click quotes and a stand-in Noir wallet.
# Two people pay the same invoice; the second takes the money back as ZEC. Every quote is a real, unfunded
# 1Click quote whose signature the browser checks. No money moves.
set -euo pipefail
set -m
cd "$(dirname "$0")/.."
LOGS=${LOGS:-$PWD/.e2e}; mkdir -p "$LOGS/shots"
rm -f "$LOGS/payments.json" # from another run's chain
K0=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
K1=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
pids=()
cleanup() { for p in "${pids[@]}"; do kill -- "-$p" 2>/dev/null || kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT
for port in 8546 8789 3200; do
  if curl -s -o /dev/null "http://127.0.0.1:$port"; then echo "port $port is in use"; exit 1; fi
done
(cd contracts && exec npx hardhat node --chain-id 56 --port 8546 >"$LOGS/node56.log" 2>&1) & pids+=($!)
for _ in $(seq 1 60); do curl -sf -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:8546 >/dev/null && break; sleep 1; done
rm -rf contracts/ignition/deployments/local-rehearsal
(cd contracts && echo y | BSC_RPC_URL=http://127.0.0.1:8546 DEPLOYER_PRIVATE_KEY=$K0 \
  npx hardhat ignition deploy ignition/modules/Jaunt.ts --network bsc --deployment-id local-rehearsal >"$LOGS/deploy56.log" 2>&1)
addr() { node -e "console.log(require('./contracts/ignition/deployments/local-rehearsal/deployed_addresses.json')['$1'])"; }
FACTORY=$(addr 'Jaunt#JauntFactory'); BOOK=$(addr 'Jaunt#InvoiceBook')
SETUP=$(cd app && RPC_URL=http://127.0.0.1:8546 BOOK=$BOOK node --experimental-strip-types ../scripts/rehearsal_setup.mts)
INVOICE_ID=$(node -e "console.log(JSON.parse(process.argv[1]).invoiceId)" "$SETUP")
WRONG_ID=$(node -e "console.log(JSON.parse(process.argv[1]).wrongTokenId)" "$SETUP")
echo "factory $FACTORY  book $BOOK  invoice $INVOICE_ID"
rm -f "$LOGS/rehearsal-intents.json"
(cd executor && CHAIN_ID=56 RPC_URL=http://127.0.0.1:8546 FACTORY_ADDRESS=$FACTORY INVOICE_BOOK=$BOOK EXECUTOR_PRIVATE_KEY=$K1 \
  STORE_PATH="$LOGS/rehearsal-intents.json" PORT=8789 POLL_MS=2000 exec npm start >"$LOGS/executor56.log" 2>&1) & pids+=($!)
(cd app && export NEXT_PUBLIC_BSC_RPC_URL=http://127.0.0.1:8546 NEXT_PUBLIC_BSC_FACTORY=$FACTORY NEXT_PUBLIC_BSC_BOOK=$BOOK \
  NEXT_PUBLIC_BSC_TESTNET_FACTORY= NEXT_PUBLIC_BSC_TESTNET_BOOK= NEXT_PUBLIC_BSC_TESTNET_TOKEN= NEXT_PUBLIC_BSC_EXECUTOR_URL=http://127.0.0.1:8789 SIMULATOR_PRIVATE_KEY=
  npx next build >"$LOGS/build56.log" 2>&1 && exec npx next start -p 3200 >"$LOGS/app56.log" 2>&1) & pids+=($!)
for _ in $(seq 1 240); do curl -sf http://127.0.0.1:3200/app >/dev/null && break; sleep 1; done
APP_URL=http://localhost:3200 INVOICE_ID=$INVOICE_ID WRONG_ID=$WRONG_ID SHOTS_DIR="$LOGS/shots" python3 scripts/rehearsal_walk.py
