import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { getAddress, keccak256, parseUnits, stringToHex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { decodeLinkRef, encodeLinkRef, linkInvoiceId, linkMemo, newLinkSecret, newPayKeys, receiptFor, receiptProofInnerHash } from "@jaunt/sdk";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { createBilling, NETWORKS, openLedger, parseConfig } from "@jaunt/mcp";

describe("the MCP server's billing against a real LinkBook", async () => {
  const { viem, networkHelpers } = await network.create();
  const [payer, owner] = await viem.getWalletClients();
  const client = await viem.getPublicClient();
  const book = await viem.deployContract("LinkBook");
  const usd = await viem.deployContract("MockERC20");
  const id = (await client.getChainId()) as 97;
  // The same code, pointed at this local chain.
  const cfg = {
    ...parseConfig({ network: "bsc-testnet", payee: "0x82B812C09dede4aE2D440b56cd4c4727C5C5c92A", max_amount: 50 }),
    payee: getAddress(owner.account.address),
    network: { ...NETWORKS["bsc-testnet"], id, token: getAddress(usd.address), linkBook: getAddress(book.address) },
  };
  const billing = createBilling(cfg, openLedger(`${mkdtempSync(`${tmpdir()}/jaunt-list-`)}/invoices.jsonl`), client as unknown as PublicClient);
  const termsOf = (link: string) => decodeLinkRef(BigInt(id), cfg.network.linkBook, cfg.network.token, new URL(link).pathname.split("/")[3])!;

  it("open until it's really paid, then paid, and the payer's proof checks out", async () => {
    const { link } = billing.createInvoice({ amount: 5, note: "Report", due_days: 1 });
    assert.equal((await billing.checkInvoice({ link })).status, "open");
    const terms = termsOf(link);
    const invoiceId = linkInvoiceId(BigInt(id), cfg.network.linkBook, terms);
    const keys = newPayKeys();
    await usd.write.mint([payer.account.address, parseUnits("5", 18)]);
    // Money sent straight to the owner isn't this invoice being paid.
    await usd.write.mint([owner.account.address, parseUnits("5", 18)]);
    assert.equal((await billing.checkInvoice({ link })).status, "open");
    await usd.write.approve([book.address, terms.amount]);
    await book.write.pay([terms, receiptFor(invoiceId, keys.receiptKey)]);
    assert.equal((await billing.checkInvoice({ link })).status, "paid");

    const proof = async (phrase: string, pk = keys.receiptPrivateKey) => {
      const s = await privateKeyToAccount(pk).signMessage({ message: { raw: receiptProofInnerHash(BigInt(id), cfg.network.linkBook, invoiceId, keccak256(stringToHex(phrase))) } });
      return `${link.split("#")[0].replace("/pay/", "/verify/")}?c=${encodeURIComponent(phrase)}&s=${s}`;
    };
    const ok = await billing.verifyReceipt({ link: await proof("blue kite") });
    assert.deepEqual([ok.valid, ok.check_phrase], [true, "blue kite"]);
    assert.equal((await billing.verifyReceipt({ link: await proof("blue kite", newPayKeys().receiptPrivateKey) })).valid, false, "somebody who didn't pay");
    assert.equal((await billing.verifyReceipt({ link: (await proof("blue kite")).replace("blue%20kite", "red%20kite") })).valid, false, "another phrase");
  });

  it("billed 50, paid their own 1: really paid on chain, and still refused", async () => {
    const { link } = billing.createInvoice({ amount: 50, note: "Website", due_days: 1 });
    const { timestamp } = await client.getBlock();
    const own = { token: cfg.network.token, payee: cfg.payee, amount: parseUnits("1", 18), expiry: timestamp + 86_400n, memo: linkMemo(newLinkSecret(), "Website") };
    await usd.write.mint([payer.account.address, own.amount]);
    await usd.write.approve([book.address, own.amount]);
    await book.write.pay([own, receiptFor(linkInvoiceId(BigInt(id), cfg.network.linkBook, own), newPayKeys().receiptKey)]);
    const theirs = link.split("#")[0].replace(/[^/]+$/, encodeLinkRef(BigInt(id), cfg.network.linkBook, own));
    await assert.rejects(billing.checkInvoice({ link: theirs }), /didn't make that invoice/);
    assert.equal((await billing.checkInvoice({ link })).status, "open");
  });

  it("an unpaid invoice expires", async () => {
    const { link } = billing.createInvoice({ amount: 5, note: "", due_days: 1 });
    await networkHelpers.time.increase(2 * 86_400);
    assert.equal((await billing.checkInvoice({ link })).status, "expired");
  });
});
