#!/usr/bin/env bash
# Starts Jaunt's BNB Chain mainnet executor on the VPS, next to the testnet one.
# Run on the VPS from a checkout of this repo:  sudo ./scripts/vps-executor-bsc.sh /root/jaunt-executor-bsc.env
# The env file holds CHAIN_ID=56, RPC_URL, FACTORY_ADDRESS, INVOICE_BOOK, EXECUTOR_PRIVATE_KEY, POLL_MS, MIN_RELAY_TIP.
# It never goes in the repo. The script refuses to start until the mainnet addresses are filled in.
set -euo pipefail
ENV_FILE=${1:?usage: vps-executor-bsc.sh /path/to/jaunt-executor-bsc.env}
NAME=jaunt-executor-bsc
HOST=jaunt-exec-bsc.104-251-218-80.sslip.io
PORT=18789

[ "$(stat -c %a "$ENV_FILE")" = 600 ] || { echo "chmod 600 $ENV_FILE first"; exit 1; }
get() { grep -E "^$1=" "$ENV_FILE" | cut -d= -f2-; }
[ "$(get CHAIN_ID)" = 56 ] || { echo "CHAIN_ID must be 56"; exit 1; }
for k in FACTORY_ADDRESS INVOICE_BOOK; do
  v=$(get $k)
  [[ "$v" =~ ^0x[0-9a-fA-F]{40}$ && "$v" != 0x0000000000000000000000000000000000000000 ]] || { echo "$k isn't set yet (deploy first)"; exit 1; }
done

docker build -q -f executor/Dockerfile -t jaunt-executor .
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" --restart unless-stopped --env-file "$ENV_FILE" \
  -p 127.0.0.1:$PORT:8787 -v jaunt-data-bsc:/data jaunt-executor >/dev/null
for _ in $(seq 1 30); do curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && break; sleep 1; done
curl -sf "http://127.0.0.1:$PORT/health" && echo

CADDYFILE=/etc/caddy/Caddyfile
if [ -f "$CADDYFILE" ] && ! grep -q "$HOST" "$CADDYFILE"; then
  printf '\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$HOST" "$PORT" >>"$CADDYFILE"
  caddy validate --config "$CADDYFILE" && systemctl reload caddy
elif [ ! -f "$CADDYFILE" ]; then
  echo "No $CADDYFILE here. Add this site to your Caddy config:"
  printf '%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$HOST" "$PORT"
fi
echo "mainnet executor: https://$HOST/health"
