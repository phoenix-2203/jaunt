#!/usr/bin/env bash
# Runs Jaunt's BNB Smart Chain mainnet executor on the VPS, next to the testnet one. From this repo, on the VPS:
#   sudo ./scripts/vps-executor-bsc.sh prepare        prints this server's public key; share that line
#   sudo ./scripts/vps-executor-bsc.sh start <text>   takes the executor's key, encrypted to that public key, and starts it
#   sudo ./scripts/vps-executor-bsc.sh start          starts it again with the settings already on this server
# The executor's key is never shown, and is stored only in /root/.jaunt/executor-bsc.env (mode 600).
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=${JAUNT_DIR:-/root/.jaunt}
ENV_FILE=$DIR/executor-bsc.env
LOCK=$DIR/unlock.pem
NAME=jaunt-executor-bsc
TESTNET=jaunt-executor
PORT=18789
HOST=jaunt-exec-bsc.104-251-218-80.sslip.io
TESTNET_HOST=jaunt-exec.104-251-218-80.sslip.io
FACTORY=0x8914a780af469CbA642584FA70641474C4e24526
BOOK=0xd5b568f29b84069B6A7AAEAD12b95db4D2340A65
EXECUTOR=0xb77E6195F7B300E2983E85C741e08C421b07A14C
umask 077
mkdir -p "$DIR"

case "${1:-}" in
prepare)
  [ -f "$LOCK" ] || openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out "$LOCK" 2>/dev/null
  echo "Share this one line. It's public and can only be used to encrypt:"
  echo
  openssl pkey -in "$LOCK" -pubout -outform DER | base64 -w0
  echo
  exit 0
  ;;
start) ;;
*) sed -n '2,6p' "$0"; exit 1 ;;
esac

if [ -n "${2:-}" ]; then
  [ -f "$LOCK" ] || { echo "run prepare on this server first"; exit 1; }
  KEY=$(printf %s "$2" | base64 -d | openssl pkeyutl -decrypt -inkey "$LOCK" -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256) \
    || { echo "that text wasn't encrypted to this server's key"; exit 1; }
  [[ "$KEY" =~ ^0x[0-9a-fA-F]{64}$ ]] || { echo "the decrypted text isn't a key"; exit 1; }
  printf '%s\n' CHAIN_ID=56 RPC_URL=https://bsc-dataseed.bnbchain.org FACTORY_ADDRESS=$FACTORY INVOICE_BOOK=$BOOK \
    "EXECUTOR_PRIVATE_KEY=$KEY" POLL_MS=6000 MIN_RELAY_TIP=10000000000000000 PORT=8787 >"$ENV_FILE"
  unset KEY
fi
[ -f "$ENV_FILE" ] || { echo "no settings yet: run prepare, then start <text>"; exit 1; }

echo "building…"
docker build -q -f executor/Dockerfile -t jaunt-executor-bsc:latest . >/dev/null
docker rm -f "$NAME" >/dev/null 2>&1 || true
# Listen where the testnet one listens, so the same web server can reach both.
BIND=127.0.0.1
if docker inspect "$TESTNET" >/dev/null 2>&1; then
  BIND=$(docker inspect -f '{{range .HostConfig.PortBindings}}{{range .}}{{.HostIp}}{{end}}{{end}}' "$TESTNET")
fi
docker run -d --name "$NAME" --restart unless-stopped --env-file "$ENV_FILE" -p "${BIND:+$BIND:}$PORT:8787" -v jaunt-data-bsc:/data jaunt-executor-bsc:latest >/dev/null
H=
for _ in $(seq 1 30); do
  H=$(docker exec "$NAME" node -e "fetch('http://127.0.0.1:8787/health').then(r=>r.text()).then(console.log)" 2>/dev/null || true)
  [ -n "$H" ] && break
  sleep 1
done
[[ "$H" == *"$EXECUTOR"* && "$H" == *'"chainId":56'* ]] || { echo "the executor didn't come up as expected: ${H:-no answer}"; docker logs --tail 20 "$NAME"; docker rm -f "$NAME" >/dev/null; exit 1; }
echo "running: $H"
rm -f "$LOCK"

# Web address: copy the testnet site's block in the Caddyfile, with the new name and port.
CADDY=${CADDYFILE:-$(grep -rlsF "$TESTNET_HOST" /etc/caddy /root /opt /home /srv --include='Caddyfile*' 2>/dev/null | head -1 || true)}
if [ -z "$CADDY" ]; then
  printf '\nAdd this site to your Caddy config, then reload Caddy:\n\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$HOST" "$PORT"
  exit 0
fi
if grep -qF "$HOST" "$CADDY"; then
  echo "$HOST is already in $CADDY"
else
  TARGET=$(grep -F -A15 "$TESTNET_HOST" "$CADDY" | grep -m1 -oE 'reverse_proxy +[^ {]+' | awk '{print $2}')
  case "$TARGET" in
    *:18787) TARGET="${TARGET%:18787}:$PORT" ;;
    *) TARGET="127.0.0.1:$PORT" ;;
  esac
  cp "$CADDY" "$CADDY.before-jaunt-bsc"
  printf '\n%s {\n\treverse_proxy %s\n}\n' "$HOST" "$TARGET" >>"$CADDY"
  echo "added $HOST -> $TARGET to $CADDY"
fi
if command -v caddy >/dev/null && caddy reload --config "$CADDY" >/dev/null 2>&1; then echo "caddy reloaded"
elif systemctl reload caddy 2>/dev/null; then echo "caddy reloaded"
elif C=$(docker ps --format '{{.Names}} {{.Image}}' | awk '/caddy/{print $1; exit}') && [ -n "$C" ] && docker exec "$C" caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1; then echo "caddy reloaded"
else echo "Reload Caddy yourself to finish."; fi
echo "check: curl https://$HOST/health"
