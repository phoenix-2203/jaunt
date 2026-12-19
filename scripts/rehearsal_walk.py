"""Mainnet rehearsal in a browser: the real pay page, real 1Click quotes, and a stand-in Noir
extension that records what it is asked to send. No ZEC moves. Run via scripts/e2e-rehearsal.sh."""
import json, os, re, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("APP_URL", "http://localhost:3200")
INV = os.environ["INVOICE_ID"]
REFUND = "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs"  # a public address; a real Noir gives the payer's u1
NOIR = """
(() => {
  window.__noirSent = [];
  const zcash = {
    on() {}, removeListener() {},
    async request({ method, params }) {
      if (method === 'zcash_requestAccounts' || method === 'zcash_getAccounts')
        return { transparent: '%s', shielded: '%s', accounts: [] };
      if (method === 'zcash_sendTransaction') { window.__noirSent.push(params[0]); return 'ab'.repeat(32); }
      throw new Error('unexpected ' + method);
    },
  };
  window.noirwallet = { isNoirWallet: true, version: 'stand-in', zcash };
})();
""" % (REFUND, REFUND)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)
    ctx = b.new_context()
    ctx.add_init_script(NOIR)
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{BASE}/pay/bsc/{INV}")
    expect(pg.get_by_text("25.00 USDT")).to_be_visible(timeout=30000)
    pg.get_by_role("button", name="Make my pay code").click()
    pg.get_by_role("button", name="I saved it. Continue").click()
    with pg.expect_response(re.compile(r"/api/quote$"), timeout=60000) as qr:
        pg.get_by_role("button", name="Pay with Noir").click()
    resp = qr.value
    body = resp.json()
    assert resp.ok, body
    q = body["quote"]
    expect(pg.get_by_text("Sent from Noir.")).to_be_visible(timeout=30000)
    sent = pg.evaluate("window.__noirSent")
    assert len(sent) == 1, sent
    s = sent[0]
    assert s["to"] == q["depositAddress"], (s, q["depositAddress"])
    assert s["amount"] == q["amountInFormatted"], (s, q["amountInFormatted"])
    assert s["fundingSource"] == "shielded", s
    assert body["fundAmount"] == str(25 * 10**18 + 2 * 10**16), body["fundAmount"]
    assert q["amountOut"] == body["fundAmount"]
    print("deposit address", q["depositAddress"], "ZEC", q["amountInFormatted"], "withdrawFee", q.get("withdrawFee"))
    # The tracker asks 1Click for this deposit's status, which must be a real, pending swap.
    st = json.loads(urllib.request.urlopen(f"{BASE}/api/status?depositAddress={q['depositAddress']}", timeout=30).read())
    assert st["status"] == "PENDING_DEPOSIT", st
    pg.screenshot(path=os.environ.get("SHOTS_DIR", ".") + "/rehearsal-noir.png", full_page=True)

    # Reloading must show the same payment, not issue a new deposit address you might pay twice.
    quotes = []
    pg.on("request", lambda r: quotes.append(r.url) if r.url.endswith("/api/quote") else None)
    pg.reload()
    expect(pg.get_by_text("Sent from Noir.")).to_be_visible(timeout=30000)
    pg.wait_for_timeout(3000)
    assert not quotes, f"reload asked for a new quote: {quotes}"

    # An invoice in another token is refused outright.
    pw = ctx.new_page()
    pw.goto(f"{BASE}/pay/bsc/{os.environ['WRONG_ID']}")
    expect(pw.get_by_text("a token Jaunt doesn't pay in")).to_be_visible(timeout=30000)
    assert not errors, errors
    b.close()
print("rehearsal: quote kept across reload, wrong-token invoice refused, real quote for the predicted vault, Noir asked to send exactly it from shielded funds, 1Click shows it pending")
