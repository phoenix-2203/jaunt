import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { keccak256, toHex, parseUnits } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { invoiceAction } from "@jaunt/sdk";
import { createExecutor, MemoryStore } from "@jaunt/executor";

describe("executor under overlapping ticks", async () => {
  const { viem } = await network.create();
  const [, merchant, executorWallet] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const factory = await viem.deployContract("JauntFactory");
  const book = await viem.deployContract("InvoiceBook");
  const usd = await viem.deployContract("MockERC20");
  const now = (await publicClient.getBlock()).timestamp;

  it("sends one execute transaction when two ticks overlap", async () => {
    const ex = createExecutor({ publicClient, walletClient: executorWallet, factory: factory.address, store: new MemoryStore() });
    const key = privateKeyToAccount(generatePrivateKey()).address;
    await book.write.create([usd.address, parseUnits("25", 18), merchant.account.address, now + 86_400n, keccak256(toHex("o"))], { account: merchant.account });
    const a = invoiceAction({ book: book.address, invoiceId: 0n, token: usd.address, amount: parseUnits("25", 18), maxTip: parseUnits("0.02", 18), receiptKey: key, fallbackTo: merchant.account.address, expiry: now + 86_400n });
    const intent = await ex.register(a, key);
    await usd.write.mint([intent.vault, parseUnits("25.02", 18)]);

    const nonceBefore = await publicClient.getTransactionCount({ address: executorWallet.account.address });
    const [r1, r2] = await Promise.all([ex.tick(), ex.tick()]);
    const nonceAfter = await publicClient.getTransactionCount({ address: executorWallet.account.address });
    assert.equal(nonceAfter - nonceBefore, 1, "only one transaction should be sent");
    assert.equal(r1[0].status === "executed" || r2[0].status === "executed", true);
    const stored = (await ex.tick())[0];
    assert.equal(stored.status, "executed");
    assert.equal(stored.lastError, undefined);
  });
});
