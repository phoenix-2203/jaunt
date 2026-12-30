import test from "node:test";
import assert from "node:assert/strict";
import { rpcNodes } from "../src/lib/rpc.ts";

test("each network has more than one node, and a named node goes first", () => {
  for (const id of [56, 97] as const) {
    assert.ok(rpcNodes(id).length > 1);
    assert.equal(new Set(rpcNodes(id).map((u) => new URL(u).hostname)).size, rpcNodes(id).length);
    assert.deepEqual(rpcNodes(id, "https://mine.example"), ["https://mine.example", ...rpcNodes(id)]);
    assert.deepEqual(rpcNodes(id, rpcNodes(id)[1]).length, rpcNodes(id).length);
  }
});

test("a local chain is never mixed with a public one", () => {
  assert.deepEqual(rpcNodes(97, "http://127.0.0.1:8545"), ["http://127.0.0.1:8545"]);
});
