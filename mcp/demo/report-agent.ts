// A small scripted agent that sells a short report through Jaunt's MCP server.
//   npm run demo --workspace mcp -- <your config.json>
// It offers the report, sends a bill, ignores "I paid", waits for the chain, then delivers.
// It never pays: a person opens the link and does that. Testnet only, unless DEMO_ALLOW_MAINNET=yes.
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { OneClickClient, zecToBscQuoteBody } from "@jaunt/sdk";
import { loadConfig } from "../src/server.ts";

const config = process.argv[2];
if (!config) throw new Error("Give the path of your config file.");
const cfg = loadConfig(config);
if (cfg.network.key === "bsc" && process.env.DEMO_ALLOW_MAINNET !== "yes") throw new Error("This config bills in real USDT. Use bsc-testnet for the demo.");

const say = (who: string, text: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${who.padEnd(9)} ${text}`);
const pause = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

// The agent only knows what the MCP server tells it. The server is a separate process that reads the owner's file.
const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const mcp = new Client({ name: "report-agent", version: "0.1.0" });
await mcp.connect(new StdioClientTransport({ command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", main, config], env: process.env as Record<string, string>, stderr: "ignore" }));
async function call(name: string, args: Record<string, unknown>) {
  const r = await mcp.callTool({ name, arguments: args });
  if (r.isError) throw new Error((r.content as { text: string }[])[0].text);
  return r.structuredContent as Record<string, string> & { already_reported?: boolean };
}

/** The goods: live prices from NEAR Intents for paying dollar bills in ZEC. Dry quotes, so nothing moves. */
async function writeReport(): Promise<string> {
  const oneClick = new OneClickClient();
  const lines = [];
  for (const usd of [10, 100, 1000]) {
    const { quote } = await oneClick.quote(
      zecToBscQuoteBody({ vault: cfg.payee, amountOut: BigInt(usd) * 10n ** 18n, refundTo: "t1cb1WjfdU9UXWDVXqzgmaXzLL1bP2sf7iC", deadline: new Date(Date.now() + 3600_000), dry: true }),
    );
    const cost = Number(quote.amountInUsd) - usd;
    lines.push(`  ${String(usd).padStart(4)} USDT costs ${quote.amountInFormatted} ZEC, $${cost.toFixed(2)} (${((cost / usd) * 100).toFixed(1)}%) more than its face value`);
  }
  return `What it costs to pay a dollar bill in ZEC, ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC\n${lines.join("\n")}\n  Source: live NEAR Intents quotes`;
}

const PRICE = 2;
const NOTE = "Report: the cost of paying in ZEC";
// Written before anyone is billed, so a customer who pays always gets it.
const report = await writeReport();
say("agent", `I can write you a short report on what it costs to pay a bill in ZEC right now. It's ${PRICE} ${cfg.network.symbol}.`);
say("customer", "OK, send me the bill.");
const bill = await call("create_invoice", { amount: PRICE, note: NOTE, due_days: 1 });
say("agent", `Here's invoice ${bill.invoice} for ${bill.amount}. Open it and pay from your own wallet:`);
console.log(`\n${bill.link}\n`);

say("customer", "I paid. Send it now please.");
// A failed read isn't an answer, so it counts as not paid and the agent keeps waiting.
let told = false;
const check = async () => {
  try {
    const r = await call("check_invoice", { link: bill.link });
    // The bill for this job, not reported before. Anything else isn't this customer paying for this report.
    return r.status === "paid" && (r.note !== NOTE || r.already_reported) ? "open" : r.status;
  } catch (e) {
    if (!told) say("agent", `(${(e as Error).message})`);
    told = true;
    return "open";
  }
};
let status = await check();
if (status === "open") say("agent", "The chain says it isn't paid yet. I'll send the report as soon as it is.");
while (status === "open") {
  await pause(5);
  status = await check();
}
if (status === "paid") {
  say("agent", `check_invoice says ${bill.invoice} is paid. Here's your report:`);
  console.log(`\n${report}\n`);
} else say("agent", "The invoice expired without being paid, so there's nothing to deliver.");
await mcp.close();
