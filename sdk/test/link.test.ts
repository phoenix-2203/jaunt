import { test } from "node:test";
import assert from "node:assert/strict";
import { checkWords, decodeLinkRef, encodeLinkRef, LINK_REF, linkInvoiceId, linkMemo, linkName, newLinkSecret, type LinkTerms } from "../src/index.ts";

const book = "0x1111111111111111111111111111111111111111";
const token = "0x55d398326f99059fF775485246999027B3197955";
const secret = newLinkSecret();
const t: LinkTerms = { token, payee: "0x82B812C09dede4aE2D440b56cd4c4727C5C5c92A", amount: 150n * 10n ** 16n, expiry: 1_800_000_000n, memo: linkMemo(secret, "Logo design") };

test("a link carries every term and gives them back", () => {
  const ref = encodeLinkRef(56n, book, t);
  assert.match(ref, LINK_REF);
  assert.deepEqual(decodeLinkRef(56n, book, token, ref), t);
  for (const amount of [1n, 2n ** 48n - 1n]) {
    const u = { ...t, amount: amount * 10n ** 16n };
    assert.deepEqual(decodeLinkRef(56n, book, token, encodeLinkRef(56n, book, u)), u);
  }
});

test("a damaged link is refused, never read as another payee", () => {
  const ref = encodeLinkRef(56n, book, t);
  let accepted = 0;
  for (let i = 0; i < ref.length; i++) for (const c of "Ab3_-") if (ref[i] !== c && decodeLinkRef(56n, book, token, ref.slice(0, i) + c + ref.slice(i + 1))) accepted++;
  assert.equal(accepted, 0);
  assert.equal(decodeLinkRef(56n, book, token, ref.slice(0, -1)), undefined);
  assert.equal(decodeLinkRef(56n, book, token, `${ref}A`), undefined);
  assert.equal(decodeLinkRef(97n, book, token, ref), undefined, "another network");
  assert.equal(decodeLinkRef(56n, token, token, ref), undefined, "another contract");
});

test("only whole cents and sane dates fit in a link", () => {
  for (const bad of [{ amount: 0n }, { amount: 1n }, { amount: 2n ** 48n * 10n ** 16n }, { expiry: 0n }, { expiry: 2n ** 40n }]) assert.throws(() => encodeLinkRef(56n, book, { ...t, ...bad }));
});

test("the same terms with another secret make another invoice, and hide the note", () => {
  const other = { ...t, memo: linkMemo(newLinkSecret(), "Logo design") };
  assert.notEqual(linkInvoiceId(56n, book, t), linkInvoiceId(56n, book, other));
  assert.equal(linkMemo(secret, " Logo design "), t.memo);
  assert.notEqual(linkMemo(secret, "Logo designs"), t.memo);
  assert.throws(() => linkMemo("0x12", "x"));
});

test("a link's short name has no look-alike characters", () => {
  assert.match(linkName(encodeLinkRef(56n, book, t)), /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
});

test("check words are the same for one address in any letter case, and differ for another", async () => {
  const w = await checkWords(t.payee);
  assert.equal(w.length, 4);
  assert.deepEqual(w, await checkWords(t.payee.toLowerCase() as typeof t.payee));
  assert.notDeepEqual(w, await checkWords("0x82B812C09dede4aE2D440b56cd4c4727C5C5c92b" as typeof t.payee));
  // Fixed for good: people will have shared their words.
  assert.deepEqual(await checkWords("0x000000000000000000000000000000000000dEaD"), WORDS);
});
const WORDS = ["pole", "excess", "this", "air"];
