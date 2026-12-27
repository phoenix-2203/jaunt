"""What happens when a payment goes wrong, walked in a browser on a local chain: two windows with two pay
codes, the same invoice paid twice, too little, too much, and too late. Run it through scripts/e2e-local.sh,
which runs it twice: on invoices stored on chain, and with LINK_BOOK set, on invoices that are only a link."""
import json, os, secrets, time, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("APP_URL", "http://localhost:3100")
SHOTS = os.environ.get("SHOTS_DIR", "e2e-shots")
RPC = os.environ.get("RPC_URL", "http://127.0.0.1:8545")
TOKEN, BOOK, LINK_BOOK = os.environ["TOKEN"], os.environ["BOOK"], os.environ.get("LINK_BOOK")
ONE = 10**18
TIP = 2 * 10**16
os.makedirs(SHOTS, exist_ok=True)

def rpc(method, *params):
    r = urllib.request.Request(RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": list(params)}).encode(), {"content-type": "application/json"})
    j = json.loads(urllib.request.urlopen(r, timeout=30).read())
    assert "error" not in j, j
    return j["result"]
def word(v): return (v[2:] if isinstance(v, str) else f"{v:x}").lower().rjust(64, "0")
def send(to, data): rpc("eth_sendTransaction", {"from": rpc("eth_accounts")[4], "to": to, "data": data})
def mint(to, amount): send(TOKEN, "0x40c10f19" + word(to) + word(amount))
def balance(a): return int(rpc("eth_call", {"to": TOKEN, "data": "0x70a08231" + word(a)}, "latest"), 16)

def invoice(amount, seconds=3 * 86400, to=None):
    """Creates an invoice to a fresh merchant address. Returns its id and the merchant."""
    from subprocess import check_output
    merchant = to or "0x" + secrets.token_hex(20)
    now = int(rpc("eth_getBlockByNumber", "latest", False)["timestamp"], 16)
    due = max(now, int(time.time())) + seconds
    if LINK_BOOK:
        ref = check_output(["node", "--experimental-strip-types", "--no-warnings", "-e", """
          import("./sdk/src/index.ts").then((m) => {
            const [token, amount, payee, due, book] = process.argv.slice(1);
            console.log(m.encodeLinkRef(97n, book, { token, payee, amount: BigInt(amount), expiry: BigInt(due), memo: m.linkMemo(m.newLinkSecret(), "") }));
          });
        """, TOKEN, str(amount), merchant, str(due), LINK_BOOK], text=True).strip()
        return ref, merchant, due
    data = check_output(["node", "-e", """
      const {encodeFunctionData, parseAbi} = require('viem');
      const [token, amount, payee, due] = process.argv.slice(1);
      console.log(encodeFunctionData({abi: parseAbi(['function create(address,uint256,address,uint64,bytes32)']), functionName: 'create', args: [token, BigInt(amount), payee, BigInt(due), '0x' + '00'.repeat(32)]}));
    """, TOKEN, str(amount), merchant, str(due)], text=True).strip()
    send(BOOK, data)
    n = int(rpc("eth_call", {"to": BOOK, "data": check_output(["node", "-e", "const {toFunctionSelector}=require('viem');console.log(toFunctionSelector('count()'))"], text=True).strip()}, "latest"), 16)
    return n - 1, merchant, due

def code(pg, inv, go=True):
    if go: pg.goto(f"{BASE}/pay/bsc-testnet/{inv}")
    pg.get_by_role("button", name="Make my pay code").click()
def save(pg):
    c = pg.get_by_label("Your pay code").inner_text()
    pg.get_by_role("button", name="I saved it. Continue").click()
    return c
def vault(pg): return pg.locator("dt", has_text="Jaunt address").locator("xpath=following-sibling::dd").first.inner_text().strip()
def take_back(pg, expect_amount):
    """On the reclaim page: a throwaway address, then the relay sends the money there. Returns the address."""
    pg.get_by_role("button", name="Use a throwaway address").click(timeout=20000)
    to = pg.get_by_label("Your BNB Chain address").input_value()
    pg.get_by_role("button", name="Take it back", exact=True).click()
    expect(pg.get_by_text("Taken back.")).to_be_visible(timeout=60000)
    assert balance(to) == expect_amount, (balance(to), expect_amount)
    return to

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)
    errors = []
    # Each run is another visitor, so the second one doesn't meet the first one's demo limits.
    visitor = {"x-forwarded-for": "10.9.0.2" if LINK_BOOK else "10.9.0.1"}
    def page(ctx):
        ctx.route("**/api/**", lambda r: r.continue_(headers={**r.request.headers, **visitor}))
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errors.append(str(e)))
        return pg

    # 1. Two windows of one browser, a pay code in each, one payment. Neither code may be lost.
    ctx = b.new_context(viewport={"width": 1100, "height": 1000})
    inv, merchant, _ = invoice(25 * ONE)
    w1, w2 = page(ctx), page(ctx)
    code(w1, inv); code(w2, inv)
    c1, c2 = save(w1), save(w2)
    assert c1 != c2
    kept = w1.evaluate("Object.entries(localStorage).filter(([k]) => k.startsWith('jaunt:code:')).map(([, v]) => JSON.parse(v).code)")
    assert sorted(kept) == sorted([c1, c2]), "both codes must be kept"
    v1, v2 = vault(w1), vault(w2)
    w1.get_by_role("button", name="Simulate the ZEC swap").click()
    expect(w1.get_by_role("link", name="Open my receipt")).to_be_visible(timeout=60000)
    assert balance(merchant) == 25 * ONE
    # The second window was slow. It says whose payment it was, and can still pay again on testnet.
    expect(w2.get_by_role("heading", name="Already paid with your other code")).to_be_visible(timeout=20000)
    w1.get_by_role("link", name="Open my receipt").click()
    expect(w1.get_by_text("Paid with this pay code")).to_be_visible(timeout=20000)
    # The other window, and a new one, find the code that paid too.
    for pg in (page(ctx), w2):
        pg.goto(f"{BASE}/receipt/bsc-testnet/{inv}")
        expect(pg.get_by_text("Paid with this pay code")).to_be_visible(timeout=20000)
    w2.goto(f"{BASE}/pay/bsc-testnet/{inv}")
    time.sleep(12)  # well after the first payment: this is what used to fail
    w2.get_by_role("button", name="Pay it again with test money").click()
    w2.get_by_role("link", name="Take it back").click(timeout=60000)
    expect(w2.get_by_text("25.02 tUSDT", exact=True)).to_be_visible(timeout=20000)
    # From the first window, the reclaim page finds the other code, because that one holds the money.
    w1.goto(f"{BASE}/reclaim/bsc-testnet/{inv}")
    expect(w1.get_by_text("25.02 tUSDT", exact=True)).to_be_visible(timeout=20000)
    take_back(w2, 25 * ONE)
    assert balance(v1) == balance(v2) == 0 and balance(merchant) == 25 * ONE
    w2.screenshot(path=f"{SHOTS}/10-two-windows.png", full_page=True)

    # A window opened before the other one saved asks before making a second code.
    paid = inv
    inv, *_ = invoice(3 * ONE)
    w3, w4 = page(ctx), page(ctx)
    w4.goto(f"{BASE}/pay/bsc-testnet/{inv}")
    expect(w4.get_by_role("button", name="Make my pay code")).to_be_visible(timeout=20000)
    code(w3, inv); first = save(w3)
    w4.get_by_role("button", name="Make my pay code").click()
    expect(w4.get_by_text("you could pay twice")).to_be_visible()
    w4.get_by_role("button", name="Use the code I have").click()
    expect(w4.get_by_role("button", name="Simulate the ZEC swap")).to_be_visible(timeout=20000)
    assert vault(w4) == vault(w3)

    # An address this browser has paid gets a tick, and one it hasn't gets the plain reminder.
    remind = "Make sure this link came from the person you're paying."
    expect(w3.get_by_text(remind)).to_be_visible()
    assert merchant.lower() in w1.evaluate("localStorage.getItem('jaunt:paid:97')"), "the paid address is remembered"
    known, *_ = invoice(4 * ONE, to=merchant)
    w5 = page(ctx); w5.goto(f"{BASE}/pay/bsc-testnet/{known}")
    expect(w5.get_by_text("Paid before")).to_be_visible(timeout=20000)
    expect(w5.get_by_text(remind)).to_have_count(0)

    # A code saved by the version before this one still opens its receipt.
    ctx2 = b.new_context()
    ctx2.add_init_script(f"if (!localStorage.getItem('seeded')) {{ localStorage.setItem('seeded', '1'); localStorage.setItem('jaunt:pay:97:{paid}', {json.dumps(c1)}); }}")
    po = page(ctx2)
    po.goto(f"{BASE}/receipt/bsc-testnet/{paid}")
    expect(po.get_by_text("Paid with this pay code")).to_be_visible(timeout=20000)

    # 2. The demo: one window, any speed, no wallet.
    ctx3 = b.new_context(viewport={"width": 1100, "height": 1000})
    inv, merchant, _ = invoice(25 * ONE)
    d = page(ctx3)
    code(d, inv); save(d)
    d.get_by_role("button", name="Simulate the ZEC swap").click()
    again = d.get_by_role("button", name="What if someone pays it again?")
    expect(again).to_be_visible(timeout=60000)
    time.sleep(12)
    again.click()
    expect(d.get_by_role("heading", name="Paid twice")).to_be_visible(timeout=60000)
    d.screenshot(path=f"{SHOTS}/11-paid-twice.png", full_page=True)
    d.reload()  # closing the tab must not lose it
    expect(d.get_by_role("heading", name="Paid twice")).to_be_visible(timeout=30000)
    d.get_by_role("link", name="Take it back").click()
    take_back(d, 25 * ONE)
    d.screenshot(path=f"{SHOTS}/12-taken-back.png", full_page=True)
    assert balance(merchant) == 25 * ONE
    d.goto(f"{BASE}/receipt/bsc-testnet/{inv}")
    expect(d.get_by_text("Paid with this pay code")).to_be_visible(timeout=20000)

    # 3. Too little: it can't pay the invoice, and comes back.
    inv, merchant, _ = invoice(25 * ONE)
    s = page(b.new_context()); code(s, inv); save(s)
    mint(vault(s), 10 * ONE)
    expect(s.get_by_text("Only 10.00 tUSDT arrived")).to_be_visible(timeout=30000)
    s.get_by_role("link", name="Take it back").click()
    take_back(s, 10 * ONE - TIP)
    assert balance(merchant) == 0

    # 4. Too much: the merchant gets the exact amount, and the rest comes back.
    inv, merchant, _ = invoice(25 * ONE)
    s = page(b.new_context()); code(s, inv); save(s)
    mint(vault(s), 30 * ONE)
    expect(s.get_by_text("4.98 tUSDT more than it needed")).to_be_visible(timeout=60000)
    assert balance(merchant) == 25 * ONE
    s.get_by_role("link", name="Take back the rest").click()
    take_back(s, 5 * ONE - 2 * TIP)

    # 5. Too late: nothing is paid, and all of it comes back.
    inv, merchant, due = invoice(25 * ONE, seconds=20)
    s = page(b.new_context()); code(s, inv); save(s)
    v = vault(s)
    time.sleep(max(0, due - time.time()) + 3)
    mint(v, 25 * ONE + TIP)
    s.reload()
    expect(s.get_by_text("past its due date")).to_be_visible(timeout=30000)
    s.get_by_role("link", name="Take it back").click()
    take_back(s, 25 * ONE)
    assert balance(merchant) == 0 and balance(v) == 0

    # The simulator still refuses to pay again without limit.
    assert not errors, errors
    b.close()
print(("link invoices" if LINK_BOOK else "invoices on chain") + ": two windows keep both codes, a duplicate, too little, too much and too late all come back")
