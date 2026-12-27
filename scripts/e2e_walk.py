"""Walks the whole Jaunt payer flow in a headless browser against a local chain.

Run it through scripts/e2e-local.sh, which starts the chain, contracts, executor and app.
Needs: pip install playwright && python -m playwright install chromium (or set CHROME_PATH).
"""
import os, re, sys
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("APP_URL", "http://localhost:3000")
SHOTS = os.environ.get("SHOTS_DIR", "e2e-shots")
os.makedirs(SHOTS, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
    pg = ctx.new_page()
    errors = []
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.on("pageerror", lambda e: errors.append(str(e)))

    resp = pg.goto(f"{BASE}/app")
    h = resp.headers
    assert "frame-ancestors 'none'" in h.get("content-security-policy", ""), "missing CSP"
    assert h.get("referrer-policy") == "no-referrer", "missing Referrer-Policy"
    pg.get_by_label("Note for the payer").fill("Logo design, invoice 118")
    pg.get_by_role("button", name="Create a demo invoice").click()
    expect(pg.get_by_text(re.compile(r"Invoice #[2-9A-Z]{4}-[2-9A-Z]{4} is ready"))).to_be_visible(timeout=60000)
    pg.screenshot(path=f"{SHOTS}/1-created.png", full_page=True)
    link = pg.get_by_label("Pay link", exact=True).inner_text()
    pg.get_by_role("link", name="Open pay page").click()
    assert "#n=" in pg.url and "?n=" not in pg.url, f"note must ride in the fragment: {pg.url}"
    expect(pg.get_by_text("matches the invoice")).to_be_visible(timeout=20000)
    pg.get_by_role("button", name="Make my pay code").click()
    code = pg.get_by_label("Your pay code").inner_text()
    assert code.startswith("jaunt2-")
    pg.screenshot(path=f"{SHOTS}/2-code.png", full_page=True)
    pg.get_by_role("button", name="I saved it. Continue").click()
    pg.screenshot(path=f"{SHOTS}/3-fund.png", full_page=True)
    pg.get_by_role("button", name="Simulate the ZEC swap").click()
    expect(pg.get_by_role("link", name="Open my receipt")).to_be_visible(timeout=90000)
    pg.screenshot(path=f"{SHOTS}/4-paid.png", full_page=True)
    url = pg.url
    # The merchant's list on /app shows the invoice as paid.
    pm = ctx.new_page()
    pm.goto(f"{BASE}/app")
    expect(pm.get_by_role("heading", name="Your invoices")).to_be_visible(timeout=20000)
    expect(pm.locator(".tag.ok", has_text="Paid").first).to_be_visible(timeout=20000)
    # A backup opened on another device brings the invoice back, with its note.
    with pm.expect_download() as dl: pm.get_by_role("button", name="Save a backup").click()
    p2 = b.new_context().new_page()
    p2.goto(f"{BASE}/app")
    p2.locator("input[type=file]").set_input_files(dl.value.path())
    expect(p2.get_by_text("1 invoice opened.")).to_be_visible()
    expect(p2.locator(".tag.ok", has_text="Paid").first).to_be_visible(timeout=20000)
    p2.get_by_role("link", name="Pay link").first.click()
    expect(p2.get_by_text("matches the invoice")).to_be_visible(timeout=20000)
    # A damaged link is refused, never read as another address.
    bad = url.split("#")[0]
    p2.goto(bad[:-9] + ("A" if bad[-9] != "A" else "B") + bad[-8:])
    expect(p2.get_by_text("incomplete or damaged")).to_be_visible(timeout=20000)
    p2.context.close()
    pm.close()
    pg.get_by_role("link", name="Open my receipt").click()
    expect(pg.get_by_text("Paid with this pay code")).to_be_visible(timeout=20000)
    pg.get_by_label("Check phrase from the merchant").fill("order 118, Dec 18")
    # Receipts are made in the browser, as a PDF and as a picture.
    for button, start in (("Download PDF", b"%PDF-1.4"), ("Download image", b"\x89PNG")):
        with pg.expect_download(timeout=30000) as got: pg.get_by_role("button", name=button).click()
        made = got.value.path().read_bytes()
        assert made.startswith(start) and len(made) > 20000, (button, len(made))
        if start == b"%PDF-1.4": assert b"(Logo design, invoice 118) Tj" in made and b"(TESTNET RECEIPT." in made, "the PDF has the note and says it's testnet"
    pg.get_by_role("button", name="Make a proof link").click()
    pg.get_by_role("link", name="Open it").click()
    expect(pg.get_by_text("Valid", exact=True)).to_be_visible(timeout=20000)
    pg.screenshot(path=f"{SHOTS}/5-verified.png", full_page=True)
    proof = pg.url
    # Tampered phrase must fail.
    pg.goto(proof.replace("Dec%2018", "Dec%2019"))
    expect(pg.get_by_text("Not valid")).to_be_visible(timeout=20000)

    # A different browser (no stored code) entering a wrong code sees it isn't theirs.
    pg2 = b.new_context().new_page()
    pg2.goto(url.replace("/pay/", "/receipt/").split("?")[0])
    pg2.get_by_label("Your pay code").fill("jaunt1-" + "ab"*32)
    pg2.get_by_role("button", name="Use pay code").click()
    expect(pg2.get_by_text("paid, but not with this pay code")).to_be_visible(timeout=20000)

    # Reclaim: a second payer's address for the same (already paid) invoice gets funded.
    # They get it back with their pay code through the relay, with no BNB of their own.
    import secrets, json as _json, urllib.request as _u
    rpc = os.environ.get("RPC_URL", "http://127.0.0.1:8545")
    token = os.environ["TOKEN"]
    def rpc_call(method, params):
        req = _u.Request(rpc, data=_json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), headers={"content-type": "application/json"})
        return _json.loads(_u.urlopen(req).read())["result"]
    def balance(addr):
        data = "0x70a08231" + addr[2:].lower().rjust(64, "0")
        return int(rpc_call("eth_call", [{"to": token, "data": data}, "latest"]), 16)
    # A code from before the 90-day rule: it must still work.
    code_b = "jaunt1-" + secrets.token_hex(32)
    pg3 = b.new_context().new_page()
    pg3.on("pageerror", lambda e: errors.append(str(e)))
    pg3.goto(url.replace("/pay/", "/reclaim/").split("#")[0])
    pg3.get_by_label("Your pay code").fill(code_b)
    pg3.get_by_role("button", name="Use pay code").click()
    expect(pg3.get_by_text("There's nothing to reclaim")).to_be_visible(timeout=20000)
    vault = pg3.locator("a[href*='/address/0x']").first.get_attribute("href").rsplit("/", 1)[1]
    amount = 7 * 10**18
    data = "0x40c10f19" + vault[2:].lower().rjust(64, "0") + hex(amount)[2:].rjust(64, "0")
    funder = rpc_call("eth_accounts", [])[5]
    rpc_call("eth_sendTransaction", [{"from": funder, "to": token, "data": data}])
    refund_to = "0x" + secrets.token_hex(20)
    pg3.reload()
    pg3.get_by_label("Your pay code").fill(code_b)
    pg3.get_by_role("button", name="Use pay code").click()
    expect(pg3.get_by_text("After that, it can go to the merchant.")).to_be_visible()
    pg3.get_by_label("Your BNB Chain address").fill(refund_to)
    pg3.get_by_role("button", name="Reclaim").click()
    try:
        expect(pg3.get_by_text("Sent back.")).to_be_visible(timeout=60000)
    except AssertionError:
        pg3.screenshot(path=f"{SHOTS}/fail-reclaim.png", full_page=True)
        print("page errors:", errors)
        raise
    got = balance(refund_to)
    assert got == amount - 2 * 10**16, f"refund got {got}"
    assert balance(vault) == 0
    pg3.screenshot(path=f"{SHOTS}/7-reclaimed.png", full_page=True)

    # Merchant flow with a browser wallet: an injected EIP-1193 provider backed by the local chain's
    # unlocked account #4, which also has to be switched from another network first.
    wallet_js = """
    (() => {
      const rpc = %s; let chain = '0x1';
      const send = async (method, params) => {
        const r = await fetch(rpc, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params})});
        const j = await r.json(); if (j.error) throw j.error; return j.result;
      };
      window.ethereum = { request: async ({method, params}) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [(await send('eth_accounts', []))[4]];
        if (method === 'eth_chainId') return chain;
        if (method === 'wallet_switchEthereumChain') { chain = params[0].chainId; return null; }
        return send(method, params);
      }};
    })();
    """ % _json.dumps(rpc)
    wctx = b.new_context()
    wctx.add_init_script(wallet_js)
    pw = wctx.new_page()
    pw.on("pageerror", lambda e: errors.append(str(e)))
    pw.goto(f"{BASE}/app")
    # The wallet only gives its address. Making the invoice sends nothing and asks for no signature.
    sent = []
    pw.expose_function("noteCall", lambda m: sent.append(m))
    pw.evaluate("(() => { const r = window.ethereum.request; window.ethereum.request = (a) => { window.noteCall(a.method); return r(a); }; })()")
    pw.get_by_role("button", name="Get my link").click()
    expect(pw.get_by_text("Enter the BNB Chain address where you want to be paid.")).to_be_visible()
    pw.get_by_role("button", name="Use my wallet's address").click()
    expect(pw.get_by_label("Your BNB Chain address")).to_have_value(re.compile("^0x[0-9a-fA-F]{40}$"), timeout=20000)
    pw.get_by_label("Amount (tUSDT)").fill("12.50")
    pw.get_by_role("button", name="Get my link").click()
    expect(pw.get_by_text(re.compile(r"Invoice #[2-9A-Z]{4}-[2-9A-Z]{4} is ready"))).to_be_visible(timeout=60000)
    assert not [m for m in sent if "send" in m.lower() or "sign" in m.lower()], sent
    pw.get_by_role("link", name="Open pay page").click()
    expect(pw.get_by_text("12.50 tUSDT")).to_be_visible(timeout=20000)

    # Four days later the invoice is past due: the same payer is told not to send, and how long they have.
    from datetime import datetime, timedelta
    pw.get_by_role("button", name="Make my pay code").click()
    pw.get_by_role("button", name="I saved it. Continue").click()
    expect(pw.get_by_role("button", name="Simulate the ZEC swap")).to_be_visible(timeout=20000)
    due = pw.locator("dt", has_text="Due by").locator("xpath=following-sibling::dd").inner_text()
    due_at = datetime.strptime(due.replace(" at ", ", ").replace("Sept", "Sep"), "%d %b %Y, %H:%M")
    last_day = (due_at + timedelta(days=90)).strftime("%-d %b %Y").replace("Sep ", "Sept ")
    pw.clock.set_fixed_time(due_at + timedelta(days=4))
    pw.reload()
    expect(pw.get_by_text("past its due date")).to_be_visible(timeout=20000)
    expect(pw.get_by_text(f"take it back before {last_day}")).to_be_visible()
    expect(pw.get_by_role("button", name="Simulate the ZEC swap")).to_have_count(0)
    pw.screenshot(path=f"{SHOTS}/9-past-due.png", full_page=True)

    # Accessibility (axe-core, WCAG 2 A/AA) and phone overflow on every page, light and dark.
    axe = os.path.join(os.path.dirname(__file__), "..", "node_modules", "axe-core", "axe.min.js")
    pages = ["/", "/app", url.split("#")[0], url.split("#")[0].replace("/pay/", "/receipt/"), url.split("#")[0].replace("/pay/", "/reclaim/"), proof, "/proof", "/build"]
    problems = []
    axe_checks = 0
    for scheme in ["light", "dark"]:
        for width in [1280, 375]:
            c2 = b.new_context(viewport={"width": width, "height": 900}, color_scheme=scheme)
            for path in pages:
                pa = c2.new_page()
                pa.goto(path if path.startswith("http") else BASE + path)
                pa.wait_for_timeout(2500)
                if width == 375:
                    sw = pa.evaluate("document.documentElement.scrollWidth")
                    if sw > 375:
                        problems.append(f"{scheme} {path}: phone overflow {sw}px")
                    continue
                # reveal everything that scroll-in animations would show, so axe checks it too
                pa.evaluate("document.querySelectorAll('[data-reveal]').forEach(e => e.classList.add('in'))")
                pa.wait_for_timeout(1200)
                pa.add_script_tag(path=axe)
                res = pa.evaluate("axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa']}})")
                axe_checks += sum(len(x["nodes"]) for x in res["passes"])
                for v in res["violations"]:
                    problems.append(f"{scheme} {path}: {v['id']} ({v['impact']}) x{len(v['nodes'])}: {v['nodes'][0]['target']} {v['nodes'][0].get('failureSummary','')[:160]}")
            c2.close()
    print(f"axe: {axe_checks} element checks passed across {len(pages)} pages, light and dark")
    assert axe_checks > 200, "axe didn't run"
    if problems:
        print("\n".join(problems))
    assert not problems, f"{len(problems)} accessibility or layout problems"

    # Phone width check.
    ph = b.new_context(viewport={"width": 375, "height": 800}, color_scheme="dark").new_page()
    ph.goto(url)
    ph.wait_for_timeout(3000)
    ph.screenshot(path=f"{SHOTS}/6-phone-dark.png", full_page=True)
    sw = ph.evaluate("document.documentElement.scrollWidth")
    assert sw <= 375, f"phone page overflows: scrollWidth {sw}"
    assert not errors, f"console errors: {errors}"
    b.close()
    print("e2e: invoice created, paid through the executor, receipt proven, tampering rejected, reclaim relayed, an invoice made with no transaction or signature, its backup opened elsewhere, a damaged link refused")
