import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertQuote, verifyQuoteSignature, type OneClickQuoteResponse } from "../src/index.ts";

const real = JSON.parse(readFileSync(new URL("./fixtures/1click-quote.json", import.meta.url), "utf8")) as OneClickQuoteResponse;

test("1Click's signature is checked on a real quote, and any change breaks it", () => {
  assert.ok(verifyQuoteSignature(real));
  assertQuote(real, { recipient: real.quoteRequest.recipient as string, amount: real.quoteRequest.amount as string });
  const swap = (part: "quote" | "quoteRequest", k: string, v: string) => ({ ...real, [part]: { ...real[part], [k]: v } }) as OneClickQuoteResponse;
  for (const bad of [swap("quote", "depositAddress", "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs"), swap("quote", "amountIn", "1"), swap("quoteRequest", "recipient", "0x0"), swap("quoteRequest", "refundTo", "t1x")])
    assert.equal(verifyQuoteSignature(bad), false);
  assert.throws(() => assertQuote(real, { recipient: "0x000000000000000000000000000000000000dEaD" }), /different recipient/);
  assert.throws(() => assertQuote({ ...real, quoteRequest: { ...real.quoteRequest, appFees: [{ recipient: "x", fee: 100 }] } }, {}), /extra fee/);
});
