import { test } from "node:test";
import assert from "node:assert/strict";
import { validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { formatPayCode, newPayKeys, refundWalletFromCode, zcashAddressFromSeed } from "../src/index.ts";

test("a pay code always gives the same one-time Zcash wallet", async () => {
  const code = formatPayCode(`0x${"11".repeat(32)}`);
  const a = await refundWalletFromCode(code);
  assert.deepEqual(await refundWalletFromCode(code.toUpperCase().replaceAll("-", " ")), a);
  assert.match(a.address, /^u1[02-9ac-hj-np-z]{100,}$/);
  assert.equal(a.phrase.split(" ").length, 24);
  assert.ok(validateMnemonic(a.phrase, wordlist));
});

test("two payments never share a refund address", async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) seen.add((await refundWalletFromCode(newPayKeys().code)).address);
  assert.equal(seen.size, 20);
});

test("only a full 64-byte seed is accepted", async () => {
  await assert.rejects(zcashAddressFromSeed(new Uint8Array(32)));
});
