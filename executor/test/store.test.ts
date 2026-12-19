import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getAddress, keccak256, toHex, type Address } from "viem";
import { FileStore } from "../src/store.ts";
import type { Intent } from "../src/executor.ts";

const A = "0x1111111111111111111111111111111111111111" as Address;
function intent(n: number): Intent {
  const vault = getAddress(`0x${n.toString(16).padStart(40, "0")}`);
  return {
    action: { token: A, amount: 25n * 10n ** 18n, maxTip: 1n, target: A, data: "0x", ref: keccak256(toHex(n)), fallbackTo: A, expiry: 9_999_999_999n },
    reclaimKey: A,
    vault,
    actionHash: keccak256(toHex(`h${n}`)),
    createdAt: n,
    status: "waiting",
  };
}

test("50 saves at once all land, and survive a restart", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "jaunt-")), "intents.json");
  const s = new FileStore(path);
  await Promise.all(Array.from({ length: 50 }, (_, n) => s.put(intent(n + 1))));
  const again = new FileStore(path);
  const all = await again.all();
  assert.equal(all.length, 50);
  assert.equal(all.find((i) => i.createdAt === 7)!.action.amount, 25n * 10n ** 18n);
});

test("a corrupt store file stops the executor instead of being overwritten", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "jaunt-")), "intents.json");
  await writeFile(path, "{ not json");
  const s = new FileStore(path);
  await assert.rejects(s.all(), /can't read/);
  await assert.rejects(s.put(intent(1)), /can't read/);
  assert.equal(await readFile(path, "utf8"), "{ not json");
});
