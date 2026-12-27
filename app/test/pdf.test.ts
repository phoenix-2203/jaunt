import { test } from "node:test";
import assert from "node:assert/strict";
import { makePdf } from "../src/lib/pdf.ts";

const jpeg = Uint8Array.from({ length: 300 }, (_, i) => i % 256);
const pdf = makePdf({ jpeg, width: 1240, height: 1754, title: "Jaunt receipt", text: [{ x: 10, y: 20, size: 30, value: "Logo (final) \\ 設計" }], links: [{ x: 1, y: 2, w: 3, h: 4, url: "https://jauntpay.vercel.app/verify?c=a(b)&s=0x12" }] });
const s = Buffer.from(pdf).toString("latin1");

test("every object sits where the PDF's index says", () => {
  assert.ok(s.startsWith("%PDF-1.4\n") && s.endsWith("%%EOF\n"));
  const at = Number(s.match(/startxref\n(\d+)\n/)![1]);
  assert.equal(s.slice(at, at + 4), "xref");
  const offsets = [...s.slice(at).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(offsets.length, 7);
  offsets.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj\n`)));
});

test("the picture is stored as it was given, and text can't break out of its string", () => {
  assert.ok(Buffer.from(pdf).includes(Buffer.from(jpeg)));
  assert.ok(s.includes("(Logo \\(final\\) \\\\ ??) Tj"));
  assert.ok(s.includes("/URI (https://jauntpay.vercel.app/verify?c=a\\(b\\)&s=0x12)"));
});
