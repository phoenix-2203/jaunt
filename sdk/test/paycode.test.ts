import { test } from "node:test";
import assert from "node:assert/strict";
import { toEventSelector } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { invoiceBookAbi, jauntFactoryViewAbi, newPayKeys, parsePayCode, payKeysFromCode, payKeysFromSecret } from "../src/index.ts";

const SECRET = "0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff" as const;

test("pay code formats, parses and derives the same keys", () => {
  const k = payKeysFromSecret(SECRET);
  assert.equal(k.code, "jaunt2-00112233-44556677-8899aabb-ccddeeff-00112233-44556677-8899aabb-ccddeeff");
  assert.equal(parsePayCode(k.code.toUpperCase().replace(/-/g, " ")).secret, SECRET);
  const again = payKeysFromCode(k.code);
  assert.equal(again.reclaimKey, k.reclaimKey);
  assert.equal(again.receiptKey, k.receiptKey);
  assert.equal(privateKeyToAccount(k.reclaimPrivateKey).address, k.reclaimKey);
  assert.notEqual(k.reclaimKey, k.receiptKey);
});

test("pay code rejects damaged input", () => {
  assert.throws(() => parsePayCode("hello"), /not a Jaunt pay code/);
  assert.throws(() => parsePayCode("jaunt1-0011"), /damaged/);
});

test("new pay codes are random", () => {
  assert.notEqual(newPayKeys().code, newPayKeys().code);
});

test("event ABIs match the contract signatures", () => {
  const ev = (abi: readonly { type: string; name?: string }[], n: string) => abi.find((x) => x.type === "event" && x.name === n)!;
  assert.equal(
    toEventSelector(ev(jauntFactoryViewAbi, "Executed") as never),
    toEventSelector("Executed(address,bytes32,address,bytes32,uint256,uint256,address)"),
  );
  assert.equal(
    toEventSelector(ev(invoiceBookAbi, "InvoicePaid") as never),
    toEventSelector("InvoicePaid(uint256,bytes32)"),
  );
});
