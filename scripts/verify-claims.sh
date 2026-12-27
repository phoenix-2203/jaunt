#!/usr/bin/env bash
# Runs the tests behind every claim in CLAIMS.md and prints each claim with pass or fail.
#   ./scripts/verify-claims.sh            contract, SDK, executor and app tests (about 3 minutes)
#   BSC_RPC_URL=… ./scripts/verify-claims.sh   also the fork tests on real BSC-USD (C10)
#   ./scripts/verify-claims.sh --e2e      also the browser walk on a local chain (needs Playwright)
set -uo pipefail
cd "$(dirname "$0")/.."
OUT=$(mktemp)
echo "running contract tests…"
(cd contracts && npx hardhat test 2>&1) | sed 's/\x1b\[[0-9;]*m//g' >"$OUT"
if [ -n "${BSC_RPC_URL:-}" ]; then
  echo "running fork tests on real BSC-USD…"
  (cd contracts && npm run test:fork 2>&1) | sed 's/\x1b\[[0-9;]*m//g' >>"$OUT"
fi
echo "running SDK, executor, MCP server and app tests…"
UNIT_FAILED=
for w in sdk executor mcp app; do
  LOG=$(mktemp)
  if npm test --workspace $w -- --test-reporter=tap >"$LOG" 2>&1; then echo "$w: pass"; else echo "$w: FAIL"; UNIT_FAILED="$UNIT_FAILED $w"; fi
  sed -n 's/^ok [0-9]* - /    ✔ /p' "$LOG" >>"$OUT"
  rm -f "$LOG"
done
export UNIT_FAILED
node - "$OUT" <<'JS'
const fs = require("fs");
const out = fs.readFileSync(process.argv[2], "utf8");
const claims = JSON.parse(fs.readFileSync("scripts/claims.json", "utf8"));
const passed = (name) => out.split("\n").some((l) => l.includes("✔") && (l.includes(` ${name}(`) || l.includes(` ${name}`)));
let bad = 0;
for (const c of claims) {
  if (c.needs && !process.env[c.needs]) { console.log(`\n${c.id}  skipped (set ${c.needs})\n    ${c.claim}`); continue; }
  const missing = c.tests.filter((t) => !passed(t));
  console.log(`\n${c.id}  ${missing.length ? "FAIL" : "pass"}  (${c.tests.length - missing.length}/${c.tests.length} tests)\n    ${c.claim}`);
  for (const m of missing) console.log(`    missing or failing: ${m}`);
  if (missing.length) bad++;
}
const failing = (out.match(/(\d+) failing/) || [])[1];
if (failing) { console.log(`\n${failing} test(s) failing in the suite`); bad++; }
if (process.env.UNIT_FAILED) { console.log(`\nfailing unit tests:${process.env.UNIT_FAILED}`); bad++; }
console.log(bad ? `\n${bad} claim(s) not proven` : "\nevery claim proven by passing tests");
process.exit(bad ? 1 : 0);
JS
status=$?
rm -f "$OUT"
if [ "${1:-}" = "--e2e" ] && [ $status -eq 0 ]; then ./scripts/e2e-local.sh; status=$?; fi
exit $status
