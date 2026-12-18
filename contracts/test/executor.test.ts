import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { keccak256, toHex, parseUnits } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { hashAction, invoiceAction, predictVault, reclaimInnerHash, transferAction } from "@jaunt/sdk";
import { createExecutor, MemoryStore, parseAction } from "@jaunt/executor";

describe("executor", async () => {
  const { viem, networkHelpers } = await network.create();
  const [, merchant, executorWallet] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const factory = await viem.deployContract("JauntFactory");
  const book = await viem.deployContract("InvoiceBook");
  const usd = await viem.deployContract("MockERC20");
  const key = privateKeyToAccount(generatePrivateKey()).address;
  const now = (await publicClient.getBlock()).timestamp;

  const ex = createExecutor({ publicClient, walletClient: executorWallet, factory: factory.address, store: new MemoryStore() });

  it("waits until the vault is funded, then pays the invoice and keeps the tip", async () => {
    await book.write.create([usd.address, parseUnits("25", 18), merchant.account.address, now + 86_400n, keccak256(toHex("o"))], { account: merchant.account });
    const a = invoiceAction({
      book: book.address,
      invoiceId: 0n,
      token: usd.address,
      amount: parseUnits("25", 18),
      maxTip: parseUnits("0.02", 18),
      receiptKey: key,
      fallbackTo: merchant.account.address,
      expiry: now + 90n * 86_400n,
    });
    const intent = await ex.register(a, key);
    assert.equal(intent.vault, predictVault(factory.address, await factory.read.vaultCodeHash(), a, key));

    let [i] = await ex.tick();
    assert.equal(i.status, "waiting");

    await usd.write.mint([intent.vault, parseUnits("25.02", 18)]);
    [i] = await ex.tick();
    assert.equal(i.status, "executed");
    assert.ok(i.txHash);
    assert.equal((await book.read.invoice([0n])).paid, true);
    assert.equal(await usd.read.balanceOf([executorWallet.account.address]), parseUnits("0.02", 18));
  });

  it("rejects a claimed vault that does not match the action and key", async () => {
    const a = transferAction({ token: usd.address, to: merchant.account.address, amount: 1n, maxTip: 0n, ref: keccak256(toHex("x")), expiry: now + 86_400n });
    await assert.rejects(ex.register(a, key, "0x000000000000000000000000000000000000dEaD"), /does not match/);
  });

  it("marks intents expired after their expiry", async () => {
    const ex2 = createExecutor({ publicClient, walletClient: executorWallet, factory: factory.address, store: new MemoryStore() });
    const a = transferAction({ token: usd.address, to: merchant.account.address, amount: 5n, maxTip: 0n, ref: keccak256(toHex("late")), expiry: now + 100n });
    await ex2.register(a, key);
    await networkHelpers.time.increase(1_000);
    const [i] = await ex2.tick();
    assert.equal(i.status, "expired");
  });

  it("parses JSON actions and rejects malformed ones", () => {
    const raw = {
      token: usd.address,
      amount: "10",
      maxTip: "1",
      target: usd.address,
      data: "0x",
      ref: keccak256(toHex("r")),
      fallbackTo: merchant.account.address,
      expiry: "1800000000",
    };
    assert.equal(parseAction(raw).amount, 10n);
    assert.throws(() => parseAction({ ...raw, token: "nope" }), /not an address/);
    assert.throws(() => parseAction({ token: usd.address, amount: "1", maxTip: "0", target: usd.address, data: "0x", ref: "0x12", fallbackTo: usd.address, expiry: "1" }), /32 bytes/);
  });

  it("relays a payer's signed reclaim and keeps only the capped tip", async () => {
    const payer = privateKeyToAccount(generatePrivateKey());
    const a = transferAction({ token: usd.address, to: merchant.account.address, amount: parseUnits("9", 18), maxTip: 0n, ref: keccak256(toHex("x")), expiry: now + 86_400n });
    const vault = predictVault(factory.address, await factory.read.vaultCodeHash(), a, payer.address);
    await usd.write.mint([vault, parseUnits("3", 18)]);
    const refund = privateKeyToAccount(generatePrivateKey()).address;
    const tip = parseUnits("0.02", 18);
    const next = transferAction({ token: usd.address, to: refund, amount: parseUnits("3", 18) - tip, maxTip: tip, ref: keccak256(toHex("refund")), expiry: now + 86_400n });
    const chainId = BigInt(await publicClient.getChainId());
    const sig = await payer.signMessage({ message: { raw: reclaimInnerHash(chainId, factory.address, vault, 0n, hashAction(next)) } });

    await assert.rejects(ex.relayReclaim(a, payer.address, next, sig, parseUnits("0.05", 18)), /tip of at least/);
    const before = await usd.read.balanceOf([executorWallet.account.address]);
    await ex.relayReclaim(a, payer.address, next, sig, parseUnits("0.01", 18));
    assert.equal(await usd.read.balanceOf([refund]), parseUnits("3", 18) - tip);
    assert.equal((await usd.read.balanceOf([executorWallet.account.address])) - before, tip);
    await assert.rejects(ex.relayReclaim(a, payer.address, next, sig, 0n));
  });
});
