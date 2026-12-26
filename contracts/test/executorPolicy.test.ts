import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { keccak256, toHex, parseUnits, type Address } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { fallbackDate, invoiceAction, transferAction } from "@jaunt/sdk";
import { createExecutor, MemoryStore } from "@jaunt/executor";

describe("executor policy", async () => {
  const { viem, networkHelpers } = await network.create();
  const [payerWallet, merchant, executorWallet] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const factory = await viem.deployContract("JauntFactory");
  const book = await viem.deployContract("InvoiceBook");
  const usd = await viem.deployContract("MockERC20");
  const M = merchant.account.address;
  const price = parseUnits("25", 18);
  const tip = parseUnits("0.02", 18);

  const make = (store = new MemoryStore(), extra: Record<string, unknown> = {}) =>
    createExecutor({ publicClient, walletClient: executorWallet, factory: factory.address, store, invoiceBook: book.address, retryMs: 0, ...extra });

  async function invoice(days = 1n) {
    const now = (await publicClient.getBlock()).timestamp;
    const expiry = now + days * 86_400n;
    await book.write.create([usd.address, price, M, expiry, keccak256(toHex("o"))], { account: merchant.account });
    return { id: (await book.read.count()) - 1n, expiry };
  }
  const key = () => privateKeyToAccount(generatePrivateKey()).address as Address;
  const pay = (id: bigint, k: Address, expiry: bigint, over: Partial<Parameters<typeof invoiceAction>[0]> = {}) =>
    invoiceAction({ book: book.address, invoiceId: id, token: usd.address, amount: price, maxTip: tip, receiptKey: k, fallbackTo: M, expiry: fallbackDate(expiry), ...over });
  const nonce = () => publicClient.getTransactionCount({ address: executorWallet.account.address });

  it("refuses actions that aren't a matching invoice payment", async () => {
    const ex = make();
    const { id, expiry } = await invoice();
    const k = key();
    await assert.rejects(ex.register(transferAction({ token: usd.address, to: M, amount: price, maxTip: tip, ref: keccak256(toHex("r")), expiry }), k), /only runs invoice payments/);
    await assert.rejects(ex.register(pay(id, k, expiry, { amount: price - 1n }), k), /amount or token/);
    await assert.rejects(ex.register(pay(id, k, expiry, { fallbackTo: payerWallet.account.address }), k), /payee/);
    // The fallback must start exactly 90 days after the due date: not a second off, and not the old rule.
    for (const e of [expiry, fallbackDate(expiry) - 1n, fallbackDate(expiry) + 1n]) await assert.rejects(ex.register(pay(id, k, expiry, { expiry: e }), k), /90 days after/);
    await assert.rejects(ex.register(pay(999n, k, expiry), k), /no such invoice/);
    const ok = await ex.register(pay(id, k, expiry), k);
    assert.equal(ok.status, "waiting");
  });

  it("stops retrying when the invoice was paid another way, and sweeps 90 days after the due date", async () => {
    const ex = make();
    const { id, expiry } = await invoice();
    const a = key();
    const b = key();
    const ia = await ex.register(pay(id, a, expiry), a);
    const ib = await ex.register(pay(id, b, expiry), b);
    // Both payers fund the same invoice. One payment runs; the other can never run.
    await usd.write.mint([ia.vault, price + tip]);
    await usd.write.mint([ib.vault, price + tip]);
    let out = await ex.tick();
    const st = (v: Address) => out.find((i) => i.vault === v)!.status;
    assert.deepEqual([st(ia.vault), st(ib.vault)].sort(), ["executed", "failed"]);
    const before = await nonce();
    out = await ex.tick();
    assert.equal(await nonce(), before, "no retries for a permanent failure");

    // 90 days after the due date the stuck payment goes to the merchant as credit.
    await networkHelpers.time.increaseTo(fallbackDate(expiry) + 1n);
    const merchantBefore = await usd.read.balanceOf([M]);
    out = await ex.tick();
    const failedVault = st(ia.vault) === "swept" ? ia.vault : ib.vault;
    assert.equal(out.find((i) => i.vault === failedVault)!.status, "swept");
    assert.equal((await usd.read.balanceOf([M])) - merchantBefore, price + tip);
  });

  it("caps how many payments wait at once", async () => {
    const ex = make(new MemoryStore(), { maxWaiting: 2 });
    for (let n = 0; n < 2; n++) {
      const { id, expiry } = await invoice();
      const k = key();
      await ex.register(pay(id, k, expiry), k);
    }
    const { id, expiry } = await invoice();
    const k = key();
    await assert.rejects(ex.register(pay(id, k, expiry), k), /full/);
  });
});
