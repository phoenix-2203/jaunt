import { test } from "node:test";
import assert from "node:assert/strict";
import { zeroAddress } from "viem";
import {
  BSC_USD,
  ONE_CLICK_ASSETS,
  formatZec,
  hashAction,
  invoiceAction,
  transferAction,
  zecToBscQuoteBody,
  zip321Uri,
} from "../src/index.ts";

test("formatZec trims trailing zeros", () => {
  assert.equal(formatZec(100_000_000n), "1");
  assert.equal(formatZec(3_776_854n), "0.03776854");
  assert.equal(formatZec(1_000n), "0.00001");
  assert.equal(formatZec(0n), "0");
  assert.throws(() => formatZec(-1n));
});

test("zip321Uri builds a scannable payment URI", () => {
  assert.equal(
    zip321Uri("t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs", 3_776_854n, "Jaunt invoice 42"),
    "zcash:t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs?amount=0.03776854&label=Jaunt%20invoice%2042",
  );
});

test("quote body asks for EXACT_OUTPUT ZEC to BSC-USD at the vault, refunded on Zcash", () => {
  const vault = "0x8ba1f109551bD432803012645Ac136ddd64DBA72";
  const body = zecToBscQuoteBody({
    vault,
    amountOut: 25n * 10n ** 18n,
    refundTo: "u1example",
    deadline: new Date("2026-12-20T00:00:00Z"),
  });
  assert.equal(body.swapType, "EXACT_OUTPUT");
  assert.equal(body.originAsset, ONE_CLICK_ASSETS.ZEC);
  assert.equal(body.destinationAsset, ONE_CLICK_ASSETS.BSC_USDT);
  assert.equal(body.amount, "25000000000000000000");
  assert.equal(body.recipient, vault);
  assert.equal(body.refundTo, "u1example");
  assert.equal(body.refundType, "ORIGIN_CHAIN");
  assert.equal(body.dry, false);
});

test("action hashes change with any field", () => {
  const base = transferAction({
    token: BSC_USD,
    to: "0x8ba1f109551bD432803012645Ac136ddd64DBA72",
    amount: 10n,
    maxTip: 1n,
    ref: `0x${"11".repeat(32)}`,
    expiry: 1_800_000_000n,
  });
  const h = hashAction(base);
  assert.notEqual(h, hashAction({ ...base, amount: 11n }));
  assert.notEqual(h, hashAction({ ...base, maxTip: 2n }));
  assert.notEqual(h, hashAction({ ...base, expiry: 1_800_000_001n }));
  assert.notEqual(h, hashAction({ ...base, fallbackTo: zeroAddress }));
});

test("invoice actions commit the receipt as their ref", () => {
  const a = invoiceAction({
    book: "0x1111111111111111111111111111111111111111",
    invoiceId: 7n,
    token: BSC_USD,
    amount: 25n,
    maxTip: 1n,
    receiptKey: "0x2222222222222222222222222222222222222222",
    fallbackTo: "0x3333333333333333333333333333333333333333",
    expiry: 1_800_000_000n,
  });
  assert.equal(a.target, "0x1111111111111111111111111111111111111111");
  assert.ok(a.data.startsWith("0x"));
  assert.ok(a.data.includes(a.ref.slice(2)), "pay calldata carries the receipt");
});
