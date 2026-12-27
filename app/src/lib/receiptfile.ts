import QRCode from "qrcode";
import type { JauntChain } from "./chains";
import { fmtAmount, short } from "./format";
import { invoiceName, type Invoice } from "./invoice";
import { makePdf, type PdfPage } from "./pdf";
import { NOT_FOUND, type Settlement } from "./settlement";

/** What goes on a receipt. All of it is public on BNB Chain except the note, which the holder already has. */
export type ReceiptFacts = {
  chain: JauntChain;
  invoice: Invoice;
  /** The invoice as its link names it. */
  id: string;
  note?: string;
  /** Without it the receipt says it isn't available. */
  settled?: Settlement;
  /** Where anyone can check it against the chain, and what that page shows. */
  checkUrl: string;
};

const W = 1240;
const H = 1754;
const M = 110;
// A receipt is paper, so it uses the core colours, which are the same in either theme.
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const SANS = '"DM Sans Variable", system-ui, sans-serif';
const MONO = '"Martian Mono Variable", ui-monospace, monospace';

const utc = (sec: number | bigint) => `${new Date(Number(sec) * 1000).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" })} UTC`;

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  // By character, so a long word or a script without spaces still wraps; back up to a space when there is one.
  for (const ch of text) {
    if (line && ctx.measureText(line + ch).width > width) {
      const cut = line.lastIndexOf(" ");
      const keep = cut > 0 && ch !== " " ? cut : line.length;
      lines.push(line.slice(0, keep).trim());
      line = line.slice(keep).trimStart();
    }
    line += ch;
  }
  return line.trim() ? [...lines, line.trim()] : lines;
}

async function draw(f: ReceiptFacts): Promise<{ canvas: HTMLCanvasElement; page: Omit<PdfPage, "jpeg"> }> {
  await Promise.all([400, 500, 700].flatMap((w) => [document.fonts.load(`${w} 40px ${SANS}`), document.fonts.load(`${w} 26px ${MONO}`)])).catch(() => undefined);
  const [INK, SOFT, LINE, PAPER, BAND, GREEN, AMBER] = ["--ink-990", "--ink-600", "--mist-100", "--white", "--mist-50", "--green-400", "--amber-50"].map(token);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const page: Omit<PdfPage, "jpeg"> = { width: W, height: H, title: `Jaunt receipt ${invoiceName(f.id)}`, text: [], links: [] };
  const put = (value: string, x: number, y: number, size: number, opt: { weight?: number; color?: string; mono?: boolean; right?: boolean; /** What copying it gives, if that's more than is shown. */ full?: string } = {}) => {
    ctx.font = `${opt.weight ?? 400} ${size}px ${opt.mono ? MONO : SANS}`;
    ctx.fillStyle = opt.color ?? INK;
    const left = opt.right ? x - ctx.measureText(value).width : x;
    ctx.fillText(value, left, y);
    page.text.push({ x: left, y, size, value: opt.full ?? value });
  };

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  // Jaunt's mark.
  ctx.save();
  ctx.translate(M - 7 * 2, 96 - 5 * 2);
  ctx.scale(2, 2);
  ctx.fillStyle = INK;
  ctx.fill(new Path2D("M7 5 H23 L40 23 H24 Z"));
  ctx.fillStyle = GREEN;
  ctx.fill(new Path2D("M24 25 H40 L23 43 H7 Z"));
  ctx.restore();
  put("jaunt", M + 86, 150, 50, { weight: 700 });
  put("Receipt", W - M, 150, 50, { weight: 500, right: true });

  let y = 230;
  if (!f.chain.live) {
    ctx.fillStyle = AMBER;
    ctx.fillRect(0, y, W, 76);
    put("TESTNET RECEIPT. Test tokens only, no real money.", M, y + 49, 30, { weight: 700 });
    y += 76;
  }

  y += 150;
  put(`${fmtAmount(f.invoice.amount, f.chain.tokenDecimals)} ${f.chain.tokenSymbol}`, M, y, 116, { weight: 400 });
  y += 74;
  ctx.fillStyle = GREEN;
  ctx.beginPath();
  ctx.roundRect(M, y - 38, 126, 56, 28);
  ctx.fill();
  put("Paid", M + 31, y, 30, { weight: 700 });
  if (f.settled) put(utc(f.settled.time), M + 152, y, 30, { color: SOFT });
  y += 70;

  const row = (label: string, lines: { value: string; mono?: boolean; url?: string; full?: string }[]) => {
    ctx.fillStyle = LINE;
    ctx.fillRect(M, y, W - 2 * M, 2);
    y += 54;
    put(label, M, y, 28, { color: SOFT });
    for (const l of lines) {
      const size = l.mono ? 24 : 30;
      put(l.value, M + 270, y, size, { mono: l.mono, full: l.full });
      if (l.url) page.links.push({ x: M + 270, y: y - 30, w: ctx.measureText(l.value).width, h: 42, url: l.url });
      y += 42;
    }
    y -= 10;
  };
  const cols = W - 2 * M - 270;
  ctx.font = `400 30px ${SANS}`;
  row("Invoice", [{ value: invoiceName(f.id) }]);
  if (f.note) {
    ctx.font = `400 30px ${SANS}`;
    row("For", wrap(ctx, f.note, cols).slice(0, 4).map((value) => ({ value })));
  }
  row("Paid to", [{ value: f.invoice.payee, mono: true, url: `${f.chain.explorer}/address/${f.invoice.payee}` }]);
  row("Network", [{ value: f.chain.label }]);
  if (!f.settled) row("Payment", [{ value: `${NOT_FOUND}.` }]);
  else row("Transaction", [{ value: short(f.settled.tx, 26), full: f.settled.tx, mono: true, url: `${f.chain.explorer}/tx/${f.settled.tx}` }]);
  row("Was due by", [{ value: utc(f.invoice.expiry) }]);

  // The part that can't be faked: a link to the live check.
  const box = 400;
  const top = H - box - 70;
  ctx.fillStyle = BAND;
  ctx.fillRect(0, top - 50, W, H - top + 50);
  const qr = QRCode.create(f.checkUrl, { errorCorrectionLevel: "L" }).modules;
  const quiet = 3;
  const cell = Math.floor(box / (qr.size + 2 * quiet));
  const side = cell * (qr.size + 2 * quiet);
  ctx.fillStyle = PAPER;
  ctx.fillRect(M, top, side, side);
  ctx.fillStyle = INK;
  for (let r = 0; r < qr.size; r++) for (let q = 0; q < qr.size; q++) if (qr.get(r, q)) ctx.fillRect(M + (q + quiet) * cell, top + (r + quiet) * cell, cell, cell);
  page.links.push({ x: M, y: top, w: side, h: side, url: f.checkUrl });
  const tx = M + side + 50;
  put("Check it on BNB Chain", tx, top + 50, 36, { weight: 700 });
  ctx.font = `400 28px ${SANS}`;
  let ty = top + 102;
  for (const l of wrap(ctx, f.settled
      ? "A picture can be edited. Scan this code to check the invoice on BNB Chain and open the payment transaction. It never shows the payer's Zcash wallet."
      : "A picture can be edited. Scan this code to check on BNB Chain that the invoice is paid. It never shows the payer's Zcash wallet.", W - M - tx)) {
    put(l, tx, ty, 28, { color: SOFT });
    ty += 40;
  }
  put(`Made with ${window.location.host}`, tx, ty + 26, 26, { color: SOFT });
  return { canvas, page };
}

const blobOf = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("This browser couldn't make the file."))), type, quality));

/** Made in the browser: nothing about the payment is uploaded. */
export async function receiptFile(f: ReceiptFacts, as: "pdf" | "png"): Promise<{ blob: Blob; name: string }> {
  const { canvas, page } = await draw(f);
  const name = `jaunt-receipt-${invoiceName(f.id).slice(1)}.${as}`;
  if (as === "png") return { blob: await blobOf(canvas, "image/png"), name };
  const jpeg = new Uint8Array(await (await blobOf(canvas, "image/jpeg", 0.92)).arrayBuffer());
  return { blob: new Blob([makePdf({ ...page, jpeg })], { type: "application/pdf" }), name };
}

export function save(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
