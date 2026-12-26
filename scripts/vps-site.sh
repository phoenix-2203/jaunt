#!/usr/bin/env bash
# Serves Jaunt's site from the VPS too, for networks that can't reach Vercel. Run on the VPS, from this repo:
#   sudo ./scripts/vps-site.sh
# It passes every request to the main site, so both addresses always show the same version.
set -euo pipefail
MAIN=jauntpay.vercel.app
HOST=${1:-jaunt.104-251-218-80.sslip.io}
CADDY=${CADDYFILE:-/etc/caddy/Caddyfile}
[ -f "$CADDY" ] || { echo "no $CADDY here"; exit 1; }
CODE=$(curl -s -m 20 -o /dev/null -w '%{http_code}' "https://$MAIN" || true)
[ "$CODE" = 200 ] || { echo "this server can't reach $MAIN either (got $CODE)"; exit 1; }

OLD="$CADDY.before-jaunt-site"
cp "$CADDY" "$OLD"
# Drop an earlier block for this host, then write the current one.
awk -v h="$HOST {" '
  $0 == h { skip = 1; depth = 0 }
  skip { depth += gsub(/{/, "{"); depth -= gsub(/}/, "}"); if (depth <= 0) skip = 0; next }
  { print }
' "$OLD" >"$CADDY"
printf '\n%s {\n\tencode gzip\n\treverse_proxy https://%s {\n\t\theader_up Host %s\n\t\theader_up X-Jaunt-Client {remote_host}\n\t}\n}\n' "$HOST" "$MAIN" "$MAIN" >>"$CADDY"

if ! CHECK=$(caddy validate --config "$CADDY" --adapter caddyfile 2>&1); then
  echo "$CHECK" | tail -3
  cp "$OLD" "$CADDY"
  echo "Caddy didn't accept the change, so the old config is back in place."
  exit 1
fi
systemctl reload caddy 2>/dev/null || caddy reload --config "$CADDY"
echo "done. In about 30 seconds: https://$HOST"
