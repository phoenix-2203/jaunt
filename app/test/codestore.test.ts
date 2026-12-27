import { test } from "node:test";
import assert from "node:assert/strict";
import { newPayKeys, payKeysFromCode, receiptFor } from "@jaunt/sdk";
import { codeThatPaid, codeWithMoney, dropCode, keepCode, keepRescue, keptCodes, rescueOf, tabCode, setTabCode, type Stores } from "../src/lib/codestore.ts";

class FakeStorage {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}
/** Two windows of one browser: one localStorage, a sessionStorage each. */
const twoWindows = () => {
  const local = new FakeStorage() as unknown as Storage;
  return [0, 1].map(() => ({ local, session: new FakeStorage() as unknown as Storage })) as [Stores, Stores];
};
const quote = (vault: string) => ({ vault, fundAmount: "1" });

test("a second window's pay code doesn't replace the first, and each keeps its own quote", () => {
  const [a, b] = twoWindows();
  const [ka, kb] = [newPayKeys(2), newPayKeys(2)];
  const ia = keepCode(97, "4", a, ka.code, { remember: true });
  const ib = keepCode(97, "4", b, kb.code, { remember: true });
  keepCode(97, "4", a, ka.code, { quote: quote("0xa") });
  keepCode(97, "4", b, kb.code, { quote: quote("0xb") });
  for (const w of [a, b]) {
    const kept = Object.fromEntries(keptCodes(97, "4", w).map((c) => [c.id, c]));
    assert.deepEqual(Object.keys(kept).sort(), [ia, ib].sort());
    assert.equal(kept[ia].code, ka.code);
    assert.equal(kept[ia].quote?.vault, "0xa");
    assert.equal(kept[ib].quote?.vault, "0xb");
  }
  assert.equal(keptCodes(97, "5", a).length, 0);
  assert.equal(keptCodes(56, "4", a).length, 0);
});

test("a code kept for the tab only never reaches localStorage, even when its quote is saved", () => {
  const [a, b] = twoWindows();
  const k = newPayKeys(2);
  keepCode(56, "0", a, k.code, { remember: false });
  keepCode(56, "0", a, k.code, { quote: quote("0xa") });
  assert.equal(a.local!.length, 0);
  assert.equal(keptCodes(56, "0", a)[0].quote?.vault, "0xa");
  assert.equal(keptCodes(56, "0", b).length, 0);
});

test("codes saved before the change move over with their quote and rescue, and nothing is lost", () => {
  const [a] = twoWindows();
  const k = newPayKeys(2);
  a.local!.setItem("jaunt:pay:56:4", k.code);
  a.local!.setItem("jaunt:quote:56:4", JSON.stringify(quote("0xa")));
  a.local!.setItem("jaunt:rescue:56:4", "0xdeposit");
  const [c, ...rest] = keptCodes(56, "4", a);
  assert.equal(rest.length, 0);
  assert.equal(c.code, k.code);
  assert.equal(c.quote?.vault, "0xa");
  assert.equal(rescueOf(56, "4", a, c.id)?.deposit, "0xdeposit");
  assert.equal(rescueOf(56, "4", a, c.id)?.zcashAddress, undefined);
  keepRescue(56, "4", a, c.id, { deposit: "0xnew", zcashAddress: "u1mine" });
  assert.deepEqual(rescueOf(56, "4", a, c.id), { deposit: "0xnew", zcashAddress: "u1mine" });
  assert.equal(a.local!.getItem("jaunt:pay:56:4"), null);
  assert.equal(keptCodes(56, "4", a).length, 1);
});

test("an older tab still using the old slot adds a code instead of replacing one", () => {
  const [a] = twoWindows();
  const [k1, k2] = [newPayKeys(2), newPayKeys(2)];
  a.local!.setItem("jaunt:pay:97:9", k1.code);
  keptCodes(97, "9", a);
  a.local!.setItem("jaunt:pay:97:9", k2.code);
  assert.deepEqual(keptCodes(97, "9", a).map((c) => c.code).sort(), [k1.code, k2.code].sort());
});

test("something unreadable in the old slot is left where it is", () => {
  const [a] = twoWindows();
  a.local!.setItem("jaunt:pay:97:1", "not a code");
  assert.equal(keptCodes(97, "1", a).length, 0);
  assert.equal(a.local!.getItem("jaunt:pay:97:1"), "not a code");
});

test("the receipt page's pick is the code whose receipt is on chain", () => {
  const ks = [newPayKeys(2), newPayKeys(2), newPayKeys(2)].map((keys) => ({ keys }));
  const of = (k: { receiptKey: `0x${string}` }) => receiptFor(4n, k.receiptKey);
  assert.equal(codeThatPaid(ks, of(ks[1].keys), of), ks[1]);
  assert.equal(codeThatPaid(ks, of(newPayKeys(2)), of), undefined);
  assert.equal(codeThatPaid(ks, undefined, of), undefined);
});

test("the reclaim page's pick is the code holding money, and this tab's own first", () => {
  assert.equal(codeWithMoney([{ id: "a", amount: 0n }, { id: "b", amount: 2n }, { id: "c", amount: 5n }]), "c");
  assert.equal(codeWithMoney([{ id: "a", amount: 0n }, { id: "b", amount: 2n }, { id: "c", amount: 5n }], "b"), "b");
  assert.equal(codeWithMoney([{ id: "a", amount: 0n }, { id: "b", amount: 2n }], "a"), "b");
  assert.equal(codeWithMoney([{ id: "a", amount: 0n }], "a"), undefined);
});

test("each tab remembers its own code, and forgetting one leaves the other", () => {
  const [a, b] = twoWindows();
  const ia = keepCode(97, "4", a, newPayKeys(2).code, { remember: true });
  const ib = keepCode(97, "4", b, newPayKeys(2).code, { remember: true });
  setTabCode(97, "4", a, ia);
  setTabCode(97, "4", b, ib);
  assert.equal(tabCode(97, "4", a), ia);
  assert.equal(tabCode(97, "4", b), ib);
  dropCode(97, "4", a, ia);
  assert.deepEqual(keptCodes(97, "4", a).map((c) => c.id), [ib]);
});

test("blocked storage doesn't throw", () => {
  const boom = new Proxy({}, { get: () => { throw new Error("blocked"); } }) as Storage;
  const s = { local: boom, session: boom };
  assert.doesNotThrow(() => keepCode(97, "4", s, newPayKeys(2).code, { remember: true }));
  assert.deepEqual(keptCodes(97, "4", s), []);
  assert.deepEqual(keptCodes(97, "4", {}), []);
  assert.equal(payKeysFromCode(newPayKeys(2).code).rule, 2);
});
