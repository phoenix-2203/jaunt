import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { encodeAbiParameters, keccak256, toHex, parseUnits, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { fallbackDate, hashAction, invoicePayment, linkInvoiceId, linkMemo, newLinkSecret, newPayKeys, predictVault, receiptFor, receiptProofInnerHash, reclaimInnerHash, transferAction, type Action, type LinkTerms } from "@jaunt/sdk";
import { createExecutor, MemoryStore, type Intent } from "@jaunt/executor";

describe("link invoices", async () => {
  const { viem } = await network.create();
  const [, merchant, relay] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const factory = await viem.deployContract("JauntFactory");
  const oldBook = await viem.deployContract("InvoiceBook");
  const book = await viem.deployContract("LinkBook");
  const usd = await viem.deployContract("MockERC20");
  const codeHash = await factory.read.vaultCodeHash();
  const chainId = BigInt(await publicClient.getChainId());
  const price = parseUnits("25", 18);
  const tip = parseUnits("0.02", 18);
  const minTip = parseUnits("0.01", 18);
  const M = merchant.account.address;

  const make = (extra: Record<string, unknown> = {}) =>
    createExecutor({ publicClient, walletClient: relay, factory: factory.address, store: new MemoryStore(), invoiceBook: oldBook.address, linkBook: book.address, token: usd.address, minTip, retryMs: 0, ...extra });

  async function link(over: Partial<LinkTerms> = {}) {
    const now = (await publicClient.getBlock()).timestamp;
    const t: LinkTerms = { token: usd.address, payee: M, amount: price, expiry: now + 86_400n, memo: linkMemo(newLinkSecret(), "logo"), ...over };
    return { ...t, id: linkInvoiceId(chainId, book.address, t), link: true as const };
  }
  const payment = (inv: Awaited<ReturnType<typeof link>>, k = newPayKeys()) => ({ k, a: invoicePayment({ book: book.address, invoice: inv, receiptKey: k.receiptKey, rule: 2 }) });
  const nonce = () => publicClient.getTransactionCount({ address: relay.account.address });

  it("the SDK's link id matches the contract", async () => {
    const { id, link: _, ...t } = await link();
    assert.equal(await book.read.idOf([t]), id);
  });

  it("a link invoice is paid in one transaction, with nothing on chain before it", async () => {
    const ex = make();
    const inv = await link();
    const { a, k } = payment(inv);
    const before = await usd.read.balanceOf([M]);
    const i = await ex.register(a, k.reclaimKey);
    assert.equal(i.payBy, Number(inv.expiry));
    await usd.write.mint([i.vault, price + tip]);
    const n = await nonce();
    const [done] = await ex.tick();
    assert.equal(done.status, "executed");
    assert.equal((await nonce()) - n, 1);
    assert.equal((await usd.read.balanceOf([M])) - before, price);
    assert.equal(await book.read.receiptOf([inv.id]), receiptFor(inv.id, k.receiptKey));
    const ch = keccak256(toHex("check"));
    const sig = await privateKeyToAccount(k.receiptPrivateKey).signMessage({ message: { raw: receiptProofInnerHash(chainId, book.address, inv.id, ch) } });
    assert.equal(await book.read.verifyReceipt([inv.id, ch, sig]), true);
    await assert.rejects(ex.register(payment(inv).a, newPayKeys().reclaimKey), /already paid/);
  });

  it("a second payment of a link invoice is not run, and comes back through the relay", async () => {
    const ex = make();
    const inv = await link();
    const [p1, p2] = [payment(inv), payment(inv)];
    const [i1, i2] = [await ex.register(p1.a, p1.k.reclaimKey), await ex.register(p2.a, p2.k.reclaimKey)];
    await usd.write.mint([i1.vault, price + tip]);
    await usd.write.mint([i2.vault, price + tip]);
    const st = (await ex.tick()).map((i) => i.status).sort();
    assert.deepEqual(st, ["executed", "failed"]);
    const left = (await usd.read.balanceOf([i1.vault])) > 0n ? { i: i1, ...p1 } : { i: i2, ...p2 };
    const home = privateKeyToAccount(newPayKeys().reclaimPrivateKey).address;
    const next = transferAction({ token: usd.address, to: home, amount: price, maxTip: tip, ref: keccak256(toHex("back")), expiry: inv.expiry });
    await ex.relayReclaim(left.a, left.k.reclaimKey, next, await sign(left.k.reclaimPrivateKey, left.i.vault, next), minTip);
    assert.equal(await usd.read.balanceOf([home]), price);
  });
  const sign = (pk: Hex, vault: Address, next: Action) => privateKeyToAccount(pk).signMessage({ message: { raw: reclaimInnerHash(chainId, factory.address, vault, 0n, hashAction(next)) } });

  it("the executor refuses link payments that don't match, are late, or can't pay for their gas", async () => {
    const ex = make();
    const inv = await link();
    const { a, k } = payment(inv);
    const no = (x: Action, why: RegExp) => assert.rejects(ex.register(x, k.reclaimKey), why);
    await no({ ...a, amount: price - 1n }, /amount or token/);
    await no({ ...a, fallbackTo: relay.account.address }, /payee/);
    await no({ ...a, ref: keccak256(toHex("x")) }, /receipt as ref/);
    await no({ ...a, expiry: fallbackDate(inv.expiry) + 1n }, /90 days/);
    await no({ ...a, expiry: inv.expiry }, /90 days/);
    await no({ ...a, maxTip: 0n }, /tip of at least/);
    const fake = await viem.deployContract("MockERC20");
    await no(payment(await link({ token: fake.address })).a, /that token/);
    await no(payment(await link({ expiry: 1n })).a, /past due/);
    await no({ ...a, target: usd.address }, /only runs invoice payments/);
  });

  it("a payment with no room for the tip waits instead of costing the relay", async () => {
    const ex = make();
    const inv = await link();
    const { a, k } = payment(inv);
    const i = await ex.register(a, k.reclaimKey);
    await usd.write.mint([i.vault, price]);
    const n = await nonce();
    assert.equal((await ex.tick())[0].status, "waiting");
    assert.equal(await nonce(), n);
    await usd.write.mint([i.vault, tip]);
    assert.equal((await ex.tick())[0].status, "executed");
  });

  it("the relay won't take a tip in a worthless token or run a costly call", async () => {
    const ex = make();
    const fake = await viem.deployContract("MockERC20");
    const inv = await link();
    const { a, k } = payment(inv);
    const vault = predictVault(factory.address, codeHash, a, k.reclaimKey);
    await fake.write.mint([vault, price]);
    await usd.write.mint([vault, price]);
    const n = await nonce();
    const cheat = transferAction({ token: fake.address, to: M, amount: 1n, maxTip: tip, ref: a.ref, expiry: inv.expiry });
    await assert.rejects(ex.relayReclaim(a, k.reclaimKey, cheat, await sign(k.reclaimPrivateKey, vault, cheat), minTip), /that token/);
    const burner = await viem.deployContract("GasBurner");
    const burn: Action = { ...transferAction({ token: usd.address, to: M, amount: 1n, maxTip: tip, ref: a.ref, expiry: inv.expiry }), target: burner.address, data: encodeAbiParameters([{ type: "address" }], [usd.address]) };
    await assert.rejects(ex.relayReclaim(a, k.reclaimKey, burn, await sign(k.reclaimPrivateKey, vault, burn), minTip), /more gas/);
    assert.equal(await nonce(), n, "neither cost the relay anything");
  });

  it("a flood of unpaid links makes way for real payments, and a parked one can come back", async () => {
    const store = new MemoryStore();
    const ex = make({ store, maxWaiting: 3 });
    const old: { i: Intent; p: ReturnType<typeof payment> }[] = [];
    for (let n = 0; n < 3; n++) {
      const p = payment(await link());
      old.push({ i: await ex.register(p.a, p.k.reclaimKey), p });
    }
    const fresh = payment(await link());
    await assert.rejects(ex.register(fresh.a, fresh.k.reclaimKey), /full/);
    for (const { i } of old) i.createdAt -= 2 * 86_400_000;
    await usd.write.mint([old[0].i.vault, 1n]); // money arrived here: it must never be parked
    await ex.register(fresh.a, fresh.k.reclaimKey);
    assert.deepEqual(old.map(({ i }) => i.status), ["waiting", "parked", "waiting"]);
    await usd.write.mint([old[1].i.vault, price + tip]);
    assert.equal((await ex.tick()).find((i) => i.vault === old[1].i.vault)!.status, "parked");
    await ex.register(old[1].p.a, old[1].p.k.reclaimKey);
    assert.equal((await ex.tick()).find((i) => i.vault === old[1].i.vault)!.status, "executed");
  });
});
