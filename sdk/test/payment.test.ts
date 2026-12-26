import { test } from "node:test";
import assert from "node:assert/strict";
import type { Address } from "viem";
import { fallbackDate, invoiceAction, invoicePayment, newPayKeys, payKeysFromCode, predictVault } from "../src/index.ts";

const A = "0x00000000000000000000000000000000000000aa" as Address;
const invoice = { id: 7n, token: A, payee: A, amount: 25n, expiry: 1_800_000_000n };
const HASH = `0x${"22".repeat(32)}` as const;

test("the fallback date is the due date plus exactly 90 days, and never overflows", () => {
  assert.equal(fallbackDate(1_800_000_000n), 1_800_000_000n + 7_776_000n);
  assert.equal(fallbackDate(2n ** 64n - 1n), 2n ** 64n - 1n);
  assert.equal(fallbackDate(1_800_000_000n, 1), 1_800_000_000n);
});

test("pay codes from before the 90-day rule keep their address", () => {
  const code = `jaunt1-${"0011223344556677".repeat(4)}`;
  const old = payKeysFromCode(code);
  assert.equal(old.rule, 1);
  // Exactly the action the app built before the change.
  const before = invoiceAction({ book: A, invoiceId: 7n, token: A, amount: 25n, maxTip: 20_000_000_000_000_000n, receiptKey: old.receiptKey, fallbackTo: A, expiry: invoice.expiry });
  const now = invoicePayment({ book: A, invoice, receiptKey: old.receiptKey, rule: old.rule });
  assert.equal(predictVault(A, HASH, now, old.reclaimKey), predictVault(A, HASH, before, old.reclaimKey));
});

test("new pay codes say which rule they use, and round-trip", () => {
  const k = newPayKeys();
  assert.match(k.code, /^jaunt2-/);
  assert.deepEqual(payKeysFromCode(k.code.toUpperCase().replaceAll("-", " ")), k);
  assert.equal(k.rule, 2);
});
