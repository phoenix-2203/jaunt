// Runs the Build page's sample exactly as shown, on a real mainnet link made here. It asks for a live quote and
// registers the payment, and sends no money.   node --experimental-strip-types scripts/run-sample.mts
import { rmSync, writeFileSync } from "node:fs";
import { BSC_USD, encodeLinkRef, LINK_BOOKS, linkMemo, newLinkSecret } from "../sdk/src/index.ts";

const root = new URL("../", import.meta.url);
const app = process.env.APP_URL ?? "https://jauntpay.vercel.app";
// From the page people copy it from, not from this repo.
const html = await (await fetch(`${app}/build`)).text();
const shown = /<pre class="code" aria-label="SDK example"[^>]*><code>([\s\S]*?)<\/code>/.exec(html)?.[1];
if (!shown) throw new Error("no sample on the page");
const code = shown.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const ref = encodeLinkRef(56n, LINK_BOOKS[56]!, { token: BSC_USD, payee: "0x82B812C09dede4aE2D440b56cd4c4727C5C5c92A", amount: 2n * 10n ** 18n, expiry: BigInt(Math.floor(Date.now() / 1000) + 86_400), memo: linkMemo(newLinkSecret(), "") });
const file = new URL("app/.sample.mts", root);
writeFileSync(file, `${code.replace("/pay/bsc/…", `/pay/bsc/${ref}`)}\nconsole.log(vault, signed.quote.amountInFormatted, "ZEC", uri.slice(0, 40) + "…");\n`);
try {
  await import(file.href);
  console.log("the sample on the Build page works");
} finally {
  rmSync(file);
}
