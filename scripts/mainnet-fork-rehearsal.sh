#!/usr/bin/env bash
# Mainnet deploy rehearsal on a local fork of BNB Chain mainnet (chain 56): deploys the real Jaunt
# module exactly as `npm run deploy:bsc` will, runs preflight against real BSC-USD, starts the executor
# with mainnet settings, and pays one 25 BSC-USD invoice end to end. Nothing touches the real chain.
# Usage: ./scripts/mainnet-fork-rehearsal.sh   (BSC_FORK_URL overrides the RPC to fork from)
set -euo pipefail
set -m
cd "$(dirname "$0")/.."
LOGS=${LOGS:-$PWD/.e2e}; mkdir -p "$LOGS"
rm -f "$LOGS/payments.json" # from another run's chain
FORK=${BSC_FORK_URL:-https://bsc-rpc.publicnode.com}
RPC=http://127.0.0.1:8547
# Hardhat's well-known local accounts #0 and #1: deployer and executor on the fork only.
K0=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
K1=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
pids=()
cleanup() { for p in "${pids[@]}"; do kill -- "-$p" 2>/dev/null || kill "$p" 2>/dev/null || true; done; rm -f "$LOGS/fork-intents.json"; }
trap cleanup EXIT
for port in 8547 8788; do
  if curl -s -o /dev/null "http://127.0.0.1:$port"; then echo "port $port is in use"; exit 1; fi
done
(cd contracts && exec npx hardhat node --fork "$FORK" --chain-id 56 --port 8547 >"$LOGS/fork56.log" 2>&1) & pids+=($!)
for _ in $(seq 1 90); do curl -sf -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' $RPC >/dev/null && break; sleep 1; done
echo "fork up: $(curl -s -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}' $RPC)"

# 1. Deploy with the production profile, like deploy:bsc.
(cd contracts && npx hardhat build --build-profile production >/dev/null)
rm -rf contracts/ignition/deployments/fork-rehearsal
start=$(date +%s)
(cd contracts && echo y | BSC_RPC_URL=$RPC DEPLOYER_PRIVATE_KEY=$K0 \
  npx hardhat ignition deploy ignition/modules/Jaunt.ts --network bsc --build-profile production --deployment-id fork-rehearsal >"$LOGS/deployfork.log" 2>&1)
addr() { node -e "console.log(require('./contracts/ignition/deployments/fork-rehearsal/deployed_addresses.json')['$1'])"; }
FACTORY=$(addr 'Jaunt#JauntFactory'); BOOK=$(addr 'Jaunt#InvoiceBook')
echo "deployed in $(( $(date +%s) - start ))s: factory $FACTORY  book $BOOK"

# 2. Executor with mainnet settings.
(cd executor && CHAIN_ID=56 RPC_URL=$RPC FACTORY_ADDRESS=$FACTORY INVOICE_BOOK=$BOOK EXECUTOR_PRIVATE_KEY=$K1 \
  STORE_PATH="$LOGS/fork-intents.json" PORT=8788 POLL_MS=2000 exec npm start >"$LOGS/executorfork.log" 2>&1) & pids+=($!)
for _ in $(seq 1 30); do curl -sf http://127.0.0.1:8788/health >/dev/null && break; sleep 1; done

# 3. Preflight: the same read-only checks the real deploy gets.
(cd app && CHAIN_ID=56 RPC_URL=$RPC FACTORY=$FACTORY BOOK=$BOOK TOKEN=0x55d398326f99059fF775485246999027B3197955 \
  EXECUTOR_URL=http://127.0.0.1:8788 node --experimental-strip-types ../scripts/preflight.mts)

# 4. One payment end to end in real BSC-USD.
(cd app && RPC_URL=$RPC FACTORY=$FACTORY BOOK=$BOOK EXECUTOR_URL=http://127.0.0.1:8788 EVIDENCE_OUT="$LOGS/fork-evidence.json" node --experimental-strip-types ../scripts/fork_pay.mts)

# 5. The judges' mainnet check, run on this fork's payment.
(cd app && RPC_URL=$RPC EVIDENCE="$LOGS/fork-evidence.json" node --experimental-strip-types ../scripts/verify-mainnet.mts)
rm -rf contracts/ignition/deployments/fork-rehearsal
echo "mainnet fork rehearsal: pass"
