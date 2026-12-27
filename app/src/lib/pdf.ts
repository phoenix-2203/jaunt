/**
 * A one-page PDF around a picture of the page: enough for a receipt, with no library to download. An invisible copy
 * of the text sits underneath so it can be selected and searched, and links can be clicked.
 */
export type PdfPage = {
  jpeg: Uint8Array;
  /** Pixels of the picture. The page is A4 wide and keeps the picture's shape. */
  width: number;
  height: number;
  title: string;
  /** Text to make selectable, in the picture's pixels, measured from the top left. */
  text: { x: number; y: number; size: number; value: string }[];
  links: { x: number; y: number; w: number; h: number; url: string }[];
};

const A4_WIDTH = 595.28;

/** PDF's built-in fonts only know Latin letters. Others stay visible in the picture and become "?" in the hidden copy. */
const latin = (s: string) => [...s].map((c) => (c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 255 && c.charCodeAt(0) !== 127 ? c : "?")).join("");
const str = (s: string) => `(${latin(s).replace(/[\\()]/g, (c) => `\\${c}`)})`;
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

export function makePdf(p: PdfPage): Uint8Array<ArrayBuffer> {
  const k = A4_WIDTH / p.width;
  const H = p.height * k;
  const n = (v: number) => v.toFixed(2);
  const content = [
    `q ${n(A4_WIDTH)} 0 0 ${n(H)} 0 0 cm /Im0 Do Q`,
    "BT 3 Tr",
    ...p.text.map((t) => `/F1 ${n(t.size * k)} Tf 1 0 0 1 ${n(t.x * k)} ${n(H - t.y * k)} Tm ${str(t.value)} Tj`),
    "ET",
  ].join("\n");
  const annots = p.links.map((l) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${n(l.x * k)} ${n(H - (l.y + l.h) * k)} ${n((l.x + l.w) * k)} ${n(H - l.y * k)}] /A << /S /URI /URI ${str(l.url)} >> >>`);

  const objects: (string | [string, Uint8Array])[] = [
    "<< /Type /Catalog /Pages 2 0 R /Lang (en) >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(A4_WIDTH)} ${n(H)}] /Resources << /XObject << /Im0 4 0 R >> /Font << /F1 5 0 R >> >> /Contents 6 0 R /Annots [${annots.join(" ")}] >>`,
    [`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg],
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    [`<< /Length ${bytes(content).length} >>`, bytes(content)],
    `<< /Title ${str(p.title)} /Producer (Jaunt) >>`,
  ];

  const parts: Uint8Array[] = [];
  let at = 0;
  const put = (b: string | Uint8Array) => {
    const v = typeof b === "string" ? bytes(b) : b;
    parts.push(v);
    at += v.length;
  };
  put("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
  const offsets = objects.map((o, i) => {
    const start = at;
    put(`${i + 1} 0 obj\n`);
    if (typeof o === "string") put(o);
    else {
      put(`${o[0]}\nstream\n`);
      put(o[1]);
      put("\nendstream");
    }
    put("\nendobj\n");
    return start;
  });
  const xref = at;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(at);
  let o = 0;
  for (const b of parts) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}
