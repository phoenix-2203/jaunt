#!/usr/bin/env bash
# Updates a running Jaunt executor container to this checkout's code. Run on the VPS, from the repo:
#   sudo ./scripts/vps-update-executor.sh [container, default jaunt-executor]
# Keeps the container's settings, ports and data. If the new one isn't healthy, the old one is put back.
set -euo pipefail
cd "$(dirname "$0")/.."
NAME=${1:-jaunt-executor}
OLD="$NAME-old"
docker inspect "$NAME" >/dev/null || { echo "no container called $NAME here (see: docker ps)"; exit 1; }
if docker inspect "$OLD" >/dev/null 2>&1; then echo "$OLD already exists; check it, then: docker rm $OLD"; exit 1; fi

ENV_FILE=$(mktemp); chmod 600 "$ENV_FILE"; trap 'rm -f "$ENV_FILE"' EXIT
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$NAME" \
  | grep -E '^(CHAIN_ID|RPC_URL|FACTORY_ADDRESS|INVOICE_BOOK|EXECUTOR_PRIVATE_KEY|POLL_MS|MIN_RELAY_TIP|MAX_WAITING|ALLOW_ORIGIN|STORE_PATH|PORT)=' >"$ENV_FILE"
PUBLISH=()
while read -r p; do [ -n "$p" ] && PUBLISH+=(-p "$p"); done < <(docker inspect -f '{{range $c, $b := .HostConfig.PortBindings}}{{range $b}}{{if .HostIp}}{{.HostIp}}:{{end}}{{.HostPort}}:{{$c}}{{println}}{{end}}{{end}}' "$NAME")
[ ${#PUBLISH[@]} -gt 0 ] || { echo "$NAME publishes no port; update it by hand"; exit 1; }
NET=$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$NAME")

IMAGE="jaunt-executor:$(git rev-parse --short HEAD)"
docker build -q -f executor/Dockerfile -t "$IMAGE" .
docker stop "$NAME" >/dev/null
docker rename "$NAME" "$OLD"
back() { echo "putting the old executor back"; docker rm -f "$NAME" >/dev/null 2>&1 || true; docker rename "$OLD" "$NAME"; docker start "$NAME" >/dev/null; exit 1; }
docker run -d --name "$NAME" --restart unless-stopped --network "$NET" --env-file "$ENV_FILE" --volumes-from "$OLD" "${PUBLISH[@]}" "$IMAGE" >/dev/null || back
for _ in $(seq 1 30); do
  H=$(docker exec "$NAME" node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>r.text()).then(console.log)" 2>/dev/null || true)
  if [[ "$H" == *fallbackDelaySeconds* ]]; then
    echo "$H"
    echo "updated. When you're happy with it: docker rm $OLD"
    exit 0
  fi
  sleep 1
done
docker logs --tail 20 "$NAME" || true
back
