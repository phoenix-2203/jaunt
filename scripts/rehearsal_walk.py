"""Mainnet rehearsal in a browser: the real pay page, real 1Click quotes, and a stand-in Noir
extension that records what it is asked to send. No ZEC moves. Run via scripts/e2e-rehearsal.sh."""
import json, os, re, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("APP_URL", "http://localhost:3200")
INV = os.environ["INVOICE_ID"]
OWN = "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs"  # stands in for the payer's own address, which must never leave the browser
RPC = "http://127.0.0.1:8546"
BSC_USD = "0x55d398326f99059fF775485246999027B3197955"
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
""" % (OWN, OWN)

def rpc(method, *params):
    r = urllib.request.Request(RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": list(params)}).encode(), {"content-type": "application/json"})
    j = json.loads(urllib.request.urlopen(r, timeout=30).read())
    assert "error" not in j, j
    return j["result"]

def word(v): return (v[2:] if isinstance(v, str) else f"{v:x}").lower().rjust(64, "0")
def mint(to, amount):  # TestUSD.mint stands in for NEAR Intents' delivery
    rpc("eth_sendTransaction", {"from": rpc("eth_accounts")[0], "to": BSC_USD, "data": "0x40c10f19" + word(to) + word(amount)})
def balance(a): return int(rpc("eth_call", {"to": BSC_USD, "data": "0x70a08231" + word(a)}, "latest"), 16)

def choose_normal(pg):
    """This server has no partner key, so NEAR Intents won't give a confidential quote. Nothing is sent until the payer picks normal mode."""
    expect(pg.get_by_text("strangers can't look up which invoice your ZEC paid")).to_be_visible(timeout=30000)
    pg.get_by_role("button", name="Pay with Noir").click()
    expect(pg.get_by_text("Confidential mode isn't available right now.")).to_be_visible(timeout=60000)
    assert pg.evaluate("window.__noirSent") == [], "nothing may be sent without the payer's choice"
    pg.get_by_role("button", name="Use normal mode").click()
    expect(pg.get_by_text("Normal mode: anyone with the deposit address")).to_be_visible()

def open_payment(ctx, base, inv):
    """A payer opens the invoice, saves a pay code and gets a real quote with Noir."""
    pg = ctx.new_page()
    pg.goto(f"{base}/pay/bsc/{inv}")
    expect(pg.get_by_text("25.00 USDT")).to_be_visible(timeout=30000)
    pg.get_by_role("button", name="Make my pay code").click()
    pg.get_by_role("button", name="I saved it. Continue").click()
    choose_normal(pg)
    with pg.expect_response(re.compile(r"/api/quote$"), timeout=60000) as qr:
        pg.get_by_role("button", name="Pay with Noir").click()
    assert qr.value.ok, qr.value.json()
    expect(pg.get_by_text("Sent from Noir.")).to_be_visible(timeout=30000)
    return pg, qr.value.json()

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
    choose_normal(pg)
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

    # The published refund address is a fresh shielded one, not the payer's own.
    refund = body["signed"]["quoteRequest"]["refundTo"]
    assert refund.startswith("u1") and refund != OWN, refund

    # A deposit address 1Click didn't sign is refused before Noir is asked for anything.
    ctx3 = b.new_context(); ctx3.add_init_script(NOIR)
    def tamper(route):
        r = route.fetch(); j = r.json()
        if "signed" not in j: return route.fulfill(response=r)
        j["signed"]["quote"]["depositAddress"] = j["quote"]["depositAddress"] = OWN
        route.fulfill(response=r, json=j)
    pt = ctx3.new_page(); pt.route("**/api/quote", tamper)
    pt.goto(f"{BASE}/pay/bsc/{INV}")
    pt.get_by_role("button", name="Make my pay code").click()
    pt.get_by_role("button", name="I saved it. Continue").click()
    choose_normal(pt)
    pt.get_by_role("button", name="Pay with Noir").click()
    expect(pt.get_by_text("signature on this quote doesn't check out")).to_be_visible(timeout=60000)
    assert pt.evaluate("window.__noirSent") == []

    # With no executor answering, the page offers no way to pay real money. Once one answers, it does.
    ctx4 = b.new_context(); ctx4.add_init_script(NOIR)
    pn = ctx4.new_page(); pn.route("**/api/register", lambda r: r.abort())
    pn.goto(f"{BASE}/pay/bsc/{INV}")
    pn.get_by_role("button", name="Make my pay code").click()
    pn.get_by_role("button", name="I saved it. Continue").click()
    expect(pn.get_by_text("paying is switched off")).to_be_visible(timeout=30000)
    expect(pn.get_by_role("button", name="Pay with Noir")).to_have_count(0)
    expect(pn.get_by_role("button", name="Get a live quote")).to_have_count(0)
    pn.unroute("**/api/register")
    pn.get_by_role("button", name="Try again").click()
    expect(pn.get_by_role("button", name="Pay with Noir")).to_be_visible(timeout=30000)

    # A second person opens the same invoice and gets a quote too. Both payments then arrive.
    ctx2 = b.new_context(); ctx2.add_init_script(NOIR)
    pg2, body2 = open_payment(ctx2, BASE, INV)
    pg2.on("pageerror", lambda e: errors.append(str(e)))
    assert body2["vault"] != body["vault"] and body2["signed"]["quoteRequest"]["refundTo"] != refund
    amount = 25 * 10**18
    mint(body["vault"], amount + 2 * 10**16)
    expect(pg.get_by_role("link", name="Open my receipt")).to_be_visible(timeout=60000)
    mint(body2["vault"], amount + 2 * 10**16)
    expect(pg2.get_by_text("Already paid by someone else")).to_be_visible(timeout=60000)
    expect(pg2.get_by_role("link", name="Open my receipt")).to_have_count(0)
    pg2.screenshot(path=os.environ.get("SHOTS_DIR", ".") + "/rehearsal-duplicate.png", full_page=True)

    # The second payer takes it back as ZEC, holding no BNB.
    pg2.get_by_role("link", name="Take it back").click()
    with pg2.expect_response(re.compile(r"/api/rescue-quote$"), timeout=60000) as rq:
        pg2.get_by_role("button", name="Get a live rate").click()
    rescue = rq.value.json()
    assert rq.value.ok, rescue
    req, dep = rescue["signed"]["quoteRequest"], rescue["signed"]["quote"]["depositAddress"]
    assert req["amount"] == str(amount) and req["recipient"] == body2["signed"]["quoteRequest"]["refundTo"], req
    assert req["refundTo"].lower() not in (body["vault"].lower(), body2["vault"].lower()), req
    expect(pg2.get_by_text("You'll receive about")).to_be_visible(timeout=30000)
    pg2.screenshot(path=os.environ.get("SHOTS_DIR", ".") + "/rehearsal-rescue.png", full_page=True)
    pg2.get_by_role("button", name="Take it back as ZEC").click()
    expect(pg2.get_by_text("Sent to NEAR Intents to become ZEC.")).to_be_visible(timeout=60000)
    assert balance(dep) == amount and balance(body2["vault"]) == 0, (balance(dep), balance(body2["vault"]))

    # If that swap fails, the USDT comes back to a hold address, and the same pay code moves it again.
    mint(req["refundTo"], 24 * 10**18)
    pg2.reload()
    expect(pg2.get_by_text("Hold address")).to_be_visible(timeout=30000)
    pg2.get_by_role("button", name="Take it back as USDT on BNB Chain instead").click()
    home = "0x" + "5e" * 20
    pg2.get_by_label("Your BNB Chain address").fill(home)
    # A bot copies the relay's transaction and gets in first: the relay reports failure, though the money moved.
    # The page must believe the chain.
    def beaten(route):
        r = route.fetch(); assert r.ok, r.text()
        route.fulfill(status=422, content_type="application/json", body=json.dumps({"error": "reclaim reverted"}))
    pg2.route("**/api/reclaim", beaten)
    pg2.get_by_role("button", name="Take it back", exact=True).click()
    expect(pg2.get_by_text(re.compile("^Taken back"))).to_be_visible(timeout=60000)
    assert balance(home) == 24 * 10**18 - 2 * 10**16, balance(home)
    pg2.get_by_role("button", name="Show its 24 words").click()
    words = pg2.get_by_label("Recovery phrase").inner_text().split()
    assert len(words) == 24
    pg2.set_viewport_size({"width": 390, "height": 844})
    assert pg2.evaluate("document.documentElement.scrollWidth") <= 390
    pg2.screenshot(path=os.environ.get("SHOTS_DIR", ".") + "/rehearsal-wallet-phone.png", full_page=True)

    # An invoice in another token is refused outright.
    pw = ctx.new_page()
    pw.goto(f"{BASE}/pay/bsc/{os.environ['WRONG_ID']}")
    expect(pw.get_by_text("a token Jaunt doesn't pay in")).to_be_visible(timeout=30000)
    assert not errors, errors
    b.close()
print("rehearsal: no confidential quote means nothing is sent until the payer picks normal mode, quote kept across reload, wrong-token invoice refused, real quote for the predicted vault, Noir asked to send exactly it from shielded funds, 1Click shows it pending")
print("rescue: two people paid one invoice, one was settled, the other came back through a signed ZEC quote with no BNB; one-time refund addresses; unsigned deposit address refused; failed-swap money recovered from the hold address")
