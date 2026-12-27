import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { network } from "hardhat";
import { keccak256, parseUnits, toHex, type Hex, type PublicClient } from "viem";
import { linkInvoiceId, linkMemo, newLinkSecret, type LinkTerms } from "@jaunt/sdk";
import { createPayments } from "@jaunt/executor/payments";

describe("the executor's record of which transaction paid each invoice", async () => {
  const { viem, networkHelpers } = await network.create();
  const [bot, merchant] = await viem.getWalletClients();
  const pc = await viem.getPublicClient();
  const stored = await viem.deployContract("InvoiceBook");
  const book = await viem.deployContract("LinkBook");
  const impostor = await viem.deployContract("LinkBook");
  const usd = await viem.deployContract("MockERC20");
  const chainId = BigInt(await pc.getChainId());
  await usd.write.mint([bot.account.address, parseUnits("1000", 18)]);
  for (const b of [stored, book, impostor]) await usd.write.approve([b.address, 2n ** 255n]);
  const path = () => `${mkdtempSync(`${tmpdir()}/jaunt-pay-`)}/payments.json`;
  const make = (p: string, extra: Record<string, unknown> = {}) =>
    createPayments({ publicClient: pc as unknown as PublicClient, invoiceBook: { address: stored.address, from: 0n }, linkBook: { address: book.address, from: 0n }, path: p, step: 50n, ...extra });

  async function terms(): Promise<LinkTerms> {
    return { token: usd.address, payee: merchant.account.address, amount: parseUnits("5", 18), expiry: (await pc.getBlock()).timestamp + 86_400n, memo: linkMemo(newLinkSecret(), "x") };
  }
  /** Paid straight on the book by somebody who isn't the executor, as a bot does. */
  async function pay(b = book) {
    const t = await terms();
    const tx = await b.write.pay([t, keccak256(toHex("receipt"))]);
    const { timestamp } = await pc.getBlock({ blockNumber: (await pc.getTransactionReceipt({ hash: tx })).blockNumber });
    return { id: linkInvoiceId(chainId, b.address, t), tx, time: Number(timestamp) };
  }

  it("finds payments anybody made, in both books, however long ago, and keeps them over a restart", async () => {
    const a = await pay();
    const due = (await pc.getBlock()).timestamp + 86_400n;
    await stored.write.create([usd.address, parseUnits("5", 18), merchant.account.address, due, toHex(0, { size: 32 })]);
    const oldTx = await stored.write.pay([0n, keccak256(toHex("r"))]);
    await networkHelpers.mine(500);
    const p = path();
    const first = make(p);
    await first.tick();
    const got = await first.get(book.address, a.id);
    assert.deepEqual([got?.tx, got?.time], [a.tx, a.time]);
    assert.equal((await first.get(stored.address.toLowerCase(), 0n))?.tx, oldTx);
    const again = make(p);
    assert.equal((await again.get(book.address, a.id))?.tx, a.tx, "from the file, before reading anything");
    const b = await pay();
    await again.tick();
    assert.equal((await again.get(book.address, b.id))?.tx, b.tx);
  });

  it("ignores the same event from any other contract, even in a list of known transactions", async () => {
    const fake = await pay(impostor);
    const x = make(path(), { known: [fake.tx] });
    await x.tick();
    assert.equal(await x.get(impostor.address, fake.id), undefined);
    assert.equal(await x.get(book.address, fake.id), undefined);
  });

  /** A node that only keeps recent blocks, like the free mainnet ones. */
  const forgetful = (keep: bigint) =>
    new Proxy(pc, {
      get: (t, k) =>
        k === "getLogs"
          ? async (a: { fromBlock: bigint }) => {
              if ((await pc.getBlockNumber()) - a.fromBlock > keep) throw new Error("Archive requests require a personal token");
              return pc.getLogs(a as never);
            }
          : Reflect.get(t, k),
    }) as unknown as PublicClient;

  it("backfills old payments from known transactions, and fills the rest from another node", async () => {
    const [a, b] = [await pay(), await pay()];
    await networkHelpers.mine(400);
    const c = await pay();
    const p = path();
    const x = make(p, { publicClient: forgetful(60n), known: [a.tx] });
    await x.tick();
    assert.equal((await x.get(book.address, a.id))?.tx, a.tx, "from the known list");
    assert.equal((await x.get(book.address, c.id))?.tx, c.tx, "recent, from the node");
    assert.equal(await x.get(book.address, b.id), undefined);
    assert.ok((await x.status()).missingBlocks > 0, "and it says some blocks are missing");
    const y = make(p, { publicClient: forgetful(60n), older: [pc] });
    for (let i = 0; i < 20 && (await y.status()).missingBlocks; i++) await y.tick();
    assert.equal((await y.get(book.address, b.id))?.tx, b.tx, "found later on a node that has it");
    assert.equal((await y.status()).missingBlocks, 0);
  });

  it("a damaged file is rebuilt from the chain", async () => {
    const a = await pay();
    const p = path();
    writeFileSync(p, "{oops");
    const x = make(p);
    for (let i = 0; i < 5; i++) await x.tick(50);
    assert.equal((await x.get(book.address, a.id))?.tx, a.tx);
    assert.ok(JSON.parse(readFileSync(p, "utf8")).payments.some((q: { tx: Hex }) => q.tx === a.tx));
  });
});
