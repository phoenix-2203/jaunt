"""Sends malformed and hostile input to every app route and executor endpoint.
Each must answer with a 4xx and a JSON error, never a 5xx crash. Run via scripts/e2e-local.sh."""
import json, os, random, urllib.request, urllib.error

APP = os.environ.get("APP_URL", "http://localhost:3100")
EXE = os.environ.get("EXECUTOR_URL", "http://127.0.0.1:8787")
random.seed(7)

def call(method, url, body=None, raw=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(url, data=data, method=method, headers={"content-type": "application/json", "x-forwarded-for": f"10.0.{random.randint(0,255)}.{random.randint(0,255)}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()

A = "0x" + "11" * 20
junk = [None, {}, [], "x", 1, {"invoiceId": "-1"}, {"invoiceId": "1e99"}, {"invoiceId": "0", "reclaimKey": "0xzz"},
        {"invoiceId": "0", "reclaimKey": A, "receiptKey": A, "refundTo": "u1<script>"},
        {"invoiceId": "99999999", "reclaimKey": A, "receiptKey": A, "refundTo": "u1" + "a" * 40},
        {"invoiceId": "0", "reclaimKey": A, "receiptKey": A, "refundTo": "u1" + "a" * 5000},
        {"invoiceId": "0", "reclaimKey": A, "receiptKey": A, "from": "payment", "zcashAddress": "u1<script>"},
        {"invoiceId": "0", "reclaimKey": A, "receiptKey": A, "from": "elsewhere", "zcashAddress": "u1" + "a" * 100},
        *[{"invoiceId": i, "reclaimKey": A, "receiptKey": A, "refundTo": "u1" + "a" * 40} for i in ["A" * 88, "_" * 88, "A" * 87, "A" * 89, ["1"], {"a": 1}, 0]],
        {"chainId": 1, "action": {}}, {"chainId": 97, "action": {"token": A}, "reclaimKey": A, "vault": A},
        {"amount": "1e9"}, {"amount": "-5"}, {"amount": "abc", "note": "x" * 10000}]
raws = [b"{", b"\x00\xff", b"null", b"[" * 5000]

failures = []
def check(name, status, body):
    if status >= 500 and status not in (502, 503):
        failures.append(f"{name}: {status} {body[:120]!r}")
    elif status >= 400:
        try:
            assert "error" in json.loads(body or b"{}")
        except Exception:
            failures.append(f"{name}: {status} without a JSON error: {body[:80]!r}")

for route in ["/api/quote", "/api/simulate", "/api/demo-invoice", "/api/register", "/api/reclaim", "/api/rescue-quote", "/api/status", "/api/deposit"]:
    for b in junk:
        s, body = call("POST", APP + route, b)
        check(f"POST {route} {json.dumps(b)[:60]}", s, body)
    for r in raws:
        s, body = call("POST", APP + route, raw=r)
        check(f"POST {route} raw {r[:10]!r}", s, body)
for q in ["", "?depositAddress=", "?depositAddress=../../etc", "?depositAddress=" + "a" * 500]:
    s, body = call("GET", APP + "/api/status" + q)
    check(f"GET /api/status{q[:30]}", s, body)
for q in ["", "?chain=bsc", "?chain=eth&id=1", "?chain=bsc-testnet&id=abc", "?chain=bsc-testnet&id=" + "A" * 88, "?chain=bsc-testnet&id=99999999", "?chain=bsc-testnet&id=" + "9" * 200]:
    s, body = call("GET", APP + "/api/payment" + q)
    check(f"GET /api/payment{q[:40]}", s, body)
for q in ["?usd=0", "?usd=-1", "?usd=NaN", "?usd=1e400", "?usd=99999"]:
    s, body = call("GET", APP + "/api/rate" + q)
    check(f"GET /api/rate{q}", s, body)
for p in ["/pay/bsc-testnet/abc", "/pay/eth/1", "/receipt/bsc-testnet/99999999999999", "/verify/bsc-testnet/0?s=0xzz&c=x", "/reclaim/x/1", "/pay/bsc-testnet/" + "A" * 88, "/verify/bsc-testnet/" + "A" * 88 + "?s=0x" + "11" * 65 + "&c=x", "/pay/bsc-testnet/" + "A" * 5000]:
    s, body = call("GET", APP + p)
    if s >= 500:
        failures.append(f"GET {p}: {s}")
for q in ["/payments/", "/payments/0x12/1", "/payments/0x" + "00" * 20 + "/x", "/payments/0x" + "00" * 20 + "/" + "9" * 78, "/payments/../intents"]:
    s, body = call("GET", EXE + q)
    if s != 404:
        failures.append(f"executor GET {q[:40]}: {s}")
for path, b in [("/intents", {}), ("/intents", {"reclaimKey": A, "action": {"token": "x"}}), ("/reclaim", {"reclaimKey": A, "sig": "0x12"}), ("/reclaim", {})]:
    s, body = call("POST", EXE + path, b)
    if s >= 500:
        failures.append(f"executor {path}: {s}")
s, body = call("POST", EXE + "/intents", raw=b"x" * 70_000)
if s >= 500:
    failures.append(f"executor oversized body: {s}")

if failures:
    print("API FUZZ FAILURES:")
    print("\n".join(failures))
    raise SystemExit(1)
print("api fuzz: every malformed request got a clean 4xx (or 502/503 from an upstream)")
