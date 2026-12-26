import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { keccak256, toHex, parseUnits, parseEventLogs, type Address } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import {
  hashAction,
  predictVault,
  receiptFor,
  reclaimDigest,
  reclaimInnerHash,
  receiptProofInnerHash,
  invoiceAction,
  transferAction,
  holdAction,
  newPayKeys,
  payKeysFromCode,
  invoiceBookAbi,
  jauntFactoryViewAbi,
} from "@jaunt/sdk";

describe("SDK parity with the deployed contracts", async () => {
  const { viem } = await network.create();
  const [deployer, merchant, executor] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const factory = await viem.deployContract("JauntFactory");
  const book = await viem.deployContract("InvoiceBook");
  const usd = await viem.deployContract("MockERC20");
  const codeHash = await factory.read.vaultCodeHash();
  const chainId = BigInt(await publicClient.getChainId());

  const key = privateKeyToAccount(generatePrivateKey());
  const now = (await publicClient.getBlock()).timestamp;

  it("hashAction, predictVault and receiptFor match the contracts", async () => {
    const a = transferAction({
      token: usd.address,
      to: merchant.account.address,
      amount: parseUnits("10", 18),
      maxTip: parseUnits("0.02", 18),
      ref: keccak256(toHex("ref")),
      expiry: now + 86_400n,
    });
    assert.equal(await factory.read.hashAction([a]), hashAction(a));
    assert.equal(
      (await factory.read.predict([a, key.address])).toLowerCase(),
      predictVault(factory.address, codeHash, a, key.address).toLowerCase(),
    );
    assert.equal(await book.read.receiptFor([42n, key.address]), receiptFor(42n, key.address));
  });

  it("a payment funded at the SDK-predicted address executes", async () => {
    await book.write.create([usd.address, parseUnits("25", 18), merchant.account.address, now + 3n * 86_400n, keccak256(toHex("order"))], {
      account: merchant.account,
    });
    const id = (await book.read.count()) - 1n;
    const a = invoiceAction({
      book: book.address,
      invoiceId: id,
      token: usd.address,
      amount: parseUnits("25", 18),
      maxTip: parseUnits("0.02", 18),
      receiptKey: key.address,
      fallbackTo: merchant.account.address,
      expiry: now + 90n * 86_400n,
    });
    const vault = predictVault(factory.address, codeHash, a, key.address);
    await usd.write.mint([vault, parseUnits("25.02", 18)]);
    await factory.write.execute([a, key.address], { account: executor.account });
    const inv = await book.read.invoice([id]);
    assert.equal(inv.paid, true);
    assert.equal(inv.receipt, a.ref);

    const challenge = keccak256(toHex("prove"));
    const sig = await key.signMessage({ message: { raw: receiptProofInnerHash(chainId, book.address, id, challenge) } });
    assert.equal(await book.read.verifyReceipt([id, challenge, sig]), true);
  });

  it("an SDK-signed reclaim is accepted", async () => {
    const a = transferAction({
      token: usd.address,
      to: merchant.account.address,
      amount: parseUnits("5", 18),
      maxTip: 0n,
      ref: keccak256(toHex("never-runs")),
      expiry: now + 86_400n,
    });
    const vault = predictVault(factory.address, codeHash, a, key.address) as Address;
    await usd.write.mint([vault, parseUnits("5", 18)]);
    const refund = privateKeyToAccount(generatePrivateKey()).address;
    const next = transferAction({ token: usd.address, to: refund, amount: parseUnits("5", 18), maxTip: 0n, ref: keccak256(toHex("r")), expiry: now + 86_400n });

    assert.equal(await factory.read.reclaimDigest([vault, 0n, hashAction(next)]), reclaimDigest(chainId, factory.address, vault, 0n, hashAction(next)));
    const sig = await key.signMessage({ message: { raw: reclaimInnerHash(chainId, factory.address, vault, 0n, hashAction(next)) } });
    await factory.write.reclaim([a, key.address, next, sig], { account: deployer.account });
    assert.equal(await usd.read.balanceOf([refund]), parseUnits("5", 18));
  });

  it("a hold vault obeys only the payer's reclaim: nobody can execute or sweep it", async () => {
    const hold = holdAction(usd.address);
    const vault = predictVault(factory.address, codeHash, hold, key.address) as Address;
    assert.equal((await factory.read.predict([hold, key.address])).toLowerCase(), vault.toLowerCase());
    await usd.write.mint([vault, parseUnits("5", 18)]);
    await assert.rejects(factory.write.execute([hold, key.address], { account: executor.account }), /Expired/);
    await assert.rejects(factory.write.fallbackToPayee([hold, key.address], { account: executor.account }), /NoFallbackAddress/);

    const refund = privateKeyToAccount(generatePrivateKey()).address;
    // Twice, because a second swap back to ZEC can fail too.
    for (const nonce of [0n, 1n]) {
      const next = transferAction({ token: usd.address, to: refund, amount: parseUnits("2", 18), maxTip: 0n, ref: keccak256(toHex("h")), expiry: now + 86_400n });
      const sign = (k: typeof key) => k.signMessage({ message: { raw: reclaimInnerHash(chainId, factory.address, vault, nonce, hashAction(next)) } });
      await assert.rejects(factory.write.reclaim([hold, key.address, next, await sign(privateKeyToAccount(generatePrivateKey()))], { account: executor.account }), /BadReclaimSig/);
      await factory.write.reclaim([hold, key.address, next, await sign(key)], { account: executor.account });
    }
    assert.equal(await usd.read.balanceOf([refund]), parseUnits("4", 18));
  });

  it("a pay code's two derived keys pay, prove and decode end to end", async () => {
    const keys = payKeysFromCode(newPayKeys().code);
    await book.write.create([usd.address, parseUnits("12", 18), merchant.account.address, now + 86_400n, keccak256(toHex("pc"))], {
      account: merchant.account,
    });
    const id = (await book.read.count()) - 1n;
    const a = invoiceAction({
      book: book.address,
      invoiceId: id,
      token: usd.address,
      amount: parseUnits("12", 18),
      maxTip: parseUnits("0.02", 18),
      receiptKey: keys.receiptKey,
      fallbackTo: merchant.account.address,
      expiry: now + 86_400n,
    });
    const vault = predictVault(factory.address, codeHash, a, keys.reclaimKey);
    await usd.write.mint([vault, parseUnits("12.02", 18)]);
    const hash = await factory.write.execute([a, keys.reclaimKey], { account: executor.account });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });

    const [executed] = parseEventLogs({ abi: jauntFactoryViewAbi, eventName: "Executed", logs: receipt.logs });
    assert.equal(executed.args.vault.toLowerCase(), vault.toLowerCase());
    assert.equal(executed.args.tip, parseUnits("0.02", 18));
    const [paid] = parseEventLogs({ abi: invoiceBookAbi, eventName: "InvoicePaid", logs: receipt.logs });
    assert.equal(paid.args.id, id);
    assert.equal(paid.args.receipt, receiptFor(id, keys.receiptKey));

    const challenge = keccak256(toHex("merchant-asks"));
    const signer = privateKeyToAccount(keys.receiptPrivateKey);
    const good = await signer.signMessage({ message: { raw: receiptProofInnerHash(chainId, book.address, id, challenge) } });
    assert.equal(await book.read.verifyReceipt([id, challenge, good]), true);
    const wrong = await privateKeyToAccount(keys.reclaimPrivateKey).signMessage({
      message: { raw: receiptProofInnerHash(chainId, book.address, id, challenge) },
    });
    assert.equal(await book.read.verifyReceipt([id, challenge, wrong]), false);
  });
});
