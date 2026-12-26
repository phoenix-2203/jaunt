import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { encodeErrorResult, keccak256, parseAbi, toHex, parseUnits, type Address } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { fallbackDate, hashAction, invoicePayment, newPayKeys, predictVault, reclaimInnerHash, transferAction, type FallbackRule, type PayKeys } from "@jaunt/sdk";
import { createExecutor, MemoryStore } from "@jaunt/executor";

const DAY = 86_400n;

describe("the merchant fallback starts 90 days after the due date", async () => {
  const { viem, networkHelpers } = await network.create();
  const [, merchant, executorWallet, stranger] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const factory = await viem.deployContract("JauntFactory");
  const book = await viem.deployContract("InvoiceBook");
  const usd = await viem.deployContract("MockERC20");
  const codeHash = await factory.read.vaultCodeHash();
  const chainId = BigInt(await publicClient.getChainId());
  const M = merchant.account.address;
  const price = parseUnits("25", 18);
  const tip = parseUnits("0.02", 18);
  const bal = (a: Address) => usd.read.balanceOf([a]);

  const make = (extra: Record<string, unknown> = {}) =>
    createExecutor({ publicClient, walletClient: executorWallet, factory: factory.address, store: new MemoryStore(), invoiceBook: book.address, retryMs: 0, ...extra });
  async function invoice() {
    const due = (await publicClient.getBlock()).timestamp + DAY;
    await book.write.create([usd.address, price, M, due, keccak256(toHex("o"))], { account: merchant.account });
    return { id: (await book.read.count()) - 1n, token: usd.address as Address, payee: M as Address, amount: price, expiry: due };
  }
  type Inv = Awaited<ReturnType<typeof invoice>>;
  function plan(inv: Inv, keys: PayKeys = newPayKeys()) {
    const action = invoicePayment({ book: book.address, invoice: inv, receiptKey: keys.receiptKey, rule: keys.rule, maxTip: tip });
    return { keys, action, vault: predictVault(factory.address, codeHash, action, keys.reclaimKey) };
  }
  type Plan = ReturnType<typeof plan>;
  /** The payer takes everything back through the relay, holding no BNB. */
  async function takeBack(ex: ReturnType<typeof make>, p: Plan) {
    const home = privateKeyToAccount(generatePrivateKey()).address;
    const amount = (await bal(p.vault)) - tip;
    const nowSec = (await publicClient.getBlock()).timestamp;
    const next = transferAction({ token: usd.address, to: home, amount, maxTip: tip, ref: keccak256(toHex("back")), expiry: nowSec + 3600n });
    const nonce = await factory.read.reclaimNonce([p.vault]);
    const sig = await privateKeyToAccount(p.keys.reclaimPrivateKey).signMessage({ message: { raw: reclaimInnerHash(chainId, factory.address, p.vault, nonce, hashAction(next)) } });
    await ex.relayReclaim(p.action, p.keys.reclaimKey, next, sig);
    assert.equal(await bal(home), amount);
    assert.equal(await bal(p.vault), 0n);
  }
  const sweepByStranger = (p: Plan) => factory.write.fallbackToPayee([p.action, p.keys.reclaimKey], { account: stranger.account });
  const status = (out: { vault: Address; status: string }[], p: Plan) => out.find((i) => i.vault === p.vault)!.status;

  it("a late payment can't execute, and the payer can take it back", async () => {
    const ex = make();
    const inv = await invoice();
    const p = plan(inv);
    assert.equal(p.action.expiry, inv.expiry + 90n * DAY);
    await ex.register(p.action, p.keys.reclaimKey, p.vault);
    // The swap lands one second too late. The action itself is still live; the invoice isn't.
    await networkHelpers.time.increaseTo(inv.expiry + 1n);
    await usd.write.mint([p.vault, price + tip]);
    // The factory passes on the reason: InvoiceBook's own InvoiceExpired for this invoice.
    const refusal = encodeErrorResult({ abi: parseAbi(["error InvoiceExpired(uint256 id)"]), errorName: "InvoiceExpired", args: [inv.id] });
    await assert.rejects(factory.write.execute([p.action, p.keys.reclaimKey], { account: stranger.account }), new RegExp(refusal));
    assert.equal(status(await ex.tick(), p), "pastDue");
    assert.equal((await book.read.invoice([inv.id])).paid, false);
    await networkHelpers.time.increaseTo(inv.expiry + 45n * DAY);
    await takeBack(ex, p);
    assert.equal(await bal(M), 0n);
  });

  it("a duplicate can't go to the merchant on day 1 or day 89, and can on day 90", async () => {
    const ex = make();
    const inv = await invoice();
    const [first, taken, left] = [plan(inv), plan(inv), plan(inv)];
    for (const p of [first, taken, left]) await ex.register(p.action, p.keys.reclaimKey, p.vault);
    await usd.write.mint([first.vault, price + tip]);
    assert.equal(status(await ex.tick(), first), "executed");
    await usd.write.mint([taken.vault, price + tip]);
    await usd.write.mint([left.vault, price + tip]);
    await ex.tick();
    const paid = await bal(M);

    for (const day of [1n, 89n]) {
      await networkHelpers.time.increaseTo(inv.expiry + day * DAY);
      for (const p of [taken, left]) await assert.rejects(sweepByStranger(p), /NotExpired/);
      const out = await ex.tick();
      assert.deepEqual([status(out, taken), status(out, left)], ["failed", "failed"]);
      assert.equal(await bal(M), paid, `nothing moved on day ${day}`);
    }
    await takeBack(ex, taken); // still theirs on day 89

    // The last second of day 90 is still the payer's; the next one isn't.
    await networkHelpers.time.setNextBlockTimestamp(fallbackDate(inv.expiry));
    await assert.rejects(sweepByStranger(left), /NotExpired/);
    await networkHelpers.time.increaseTo(fallbackDate(inv.expiry) + 1n);
    assert.equal(status(await ex.tick(), left), "swept");
    assert.equal((await bal(M)) - paid, price + tip);
  });

  it("after day 90 anyone can send stuck money to the merchant", async () => {
    const inv = await invoice();
    const p = plan(inv);
    await networkHelpers.time.increaseTo(fallbackDate(inv.expiry) + 1n);
    await usd.write.mint([p.vault, price]);
    const before = await bal(M);
    await sweepByStranger(p);
    assert.equal((await bal(M)) - before, price);
  });

  it("unfunded payments leave the queue at the due date", async () => {
    const ex = make({ maxWaiting: 2 });
    const inv = await invoice();
    const [late, never] = [plan(inv), plan(inv)];
    for (const p of [late, never]) await ex.register(p.action, p.keys.reclaimKey, p.vault);
    const more = await invoice();
    const extra = plan(more);
    await assert.rejects(ex.register(extra.action, extra.keys.reclaimKey), /full/);

    await networkHelpers.time.increaseTo(inv.expiry + 1n);
    const next = plan(await invoice());
    await ex.tick();
    await ex.register(next.action, next.keys.reclaimKey, next.vault);
    // Nobody can queue a payment for an invoice that's past due.
    const tooLate = plan(inv);
    await assert.rejects(ex.register(tooLate.action, tooLate.keys.reclaimKey), /past due/);

    // Money that lands after the due date is still found and swept on day 90.
    await usd.write.mint([late.vault, price]);
    await networkHelpers.time.increaseTo(fallbackDate(inv.expiry) + 1n);
    const out = await ex.tick();
    assert.deepEqual([status(out, late), status(out, never)], ["swept", "expired"]);
  });

  it("the old rule is accepted only where it's allowed", async () => {
    const inv = await invoice();
    const old = plan(inv, newPayKeys(1 as FallbackRule));
    assert.equal(old.action.expiry, inv.expiry);
    assert.notEqual(old.vault, plan(inv, { ...old.keys, rule: 2 }).vault);
    await assert.rejects(make().register(old.action, old.keys.reclaimKey), /90 days after/);
    const testnet = make({ acceptLegacyRule: true });
    await testnet.register(old.action, old.keys.reclaimKey, old.vault);
    await usd.write.mint([old.vault, price + tip]);
    assert.equal(status(await testnet.tick(), old), "executed");
  });
});
