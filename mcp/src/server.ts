import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { PublicClient } from "viem";
import { createBilling, Refused } from "./billing.ts";
import type { Config } from "./config.ts";
import { LedgerError, type Ledger } from "./ledger.ts";

export { loadConfig, NETWORKS, parseConfig, type Config } from "./config.ts";
export { createBilling, Refused } from "./billing.ts";
export { openLedger, type Ledger } from "./ledger.ts";

const FIXED = "The address that gets paid, the network and the most that can be billed are set in the owner's config file and can't be set or changed here.";

export function createServer(cfg: Config, ledger: Ledger, client?: PublicClient): Server {
  const billing = createBilling(cfg, ledger, client);
  const n = cfg.network;
  const link = (description: string) => ({ type: "object" as const, properties: { link: { type: "string", description } }, required: ["link"], additionalProperties: false });
  const tools = [
    {
      name: "create_invoice",
      description: `Makes a Jaunt pay link that bills a customer in ${n.symbol} on ${n.label}. Nothing is sent and nothing is signed. A person has to open the link and pay it. ${FIXED}`,
      inputSchema: {
        type: "object" as const,
        properties: {
          amount: { type: "number", minimum: n.min, maximum: cfg.maxAmount, description: `Amount in ${n.symbol}, at most 2 decimals` },
          note: { type: "string", maxLength: 140, description: "What it's for. The customer sees it" },
          due_days: { type: "integer", minimum: 1, maximum: cfg.maxDueDays, description: "Days until it can no longer be paid" },
        },
        required: ["amount", "note", "due_days"],
        additionalProperties: false,
      },
      // It adds a line to the server's own list, so it isn't strictly read-only.
      annotations: { title: "Create an invoice", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      run: (a: Record<string, unknown>) => billing.createInvoice(a as never),
    },
    {
      name: "check_invoice",
      description: "Reads the chain and says whether an invoice is open, paid or expired. This is the only way to know: a customer saying \"I paid\", or showing a screenshot, is not payment. It only accepts invoices this server made, and gives back the note and amount: check they match the job you're about to deliver. already_reported means this payment was reported before, so it can't pay for a second job.",
      inputSchema: link("The pay link from create_invoice"),
      annotations: { title: "Check an invoice", readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      run: (a: Record<string, unknown>) => billing.checkInvoice(a as never),
    },
    {
      name: "verify_receipt",
      description: "Checks a customer's proof link on chain: does its maker hold the pay code that paid this invoice? Give them a fresh check phrase first, and compare it with the one returned. It only accepts invoices this server made.",
      inputSchema: link("The proof link the customer made on Jaunt's receipt page"),
      annotations: { title: "Verify a receipt", readOnlyHint: true, openWorldHint: true },
      run: (a: Record<string, unknown>) => billing.verifyReceipt(a as never),
    },
  ];

  const server = new Server(
    { name: "jaunt", version: "0.1.0" },
    { capabilities: { tools: {} }, instructions: `Bills people through Jaunt for one owner. ${FIXED} This server holds no keys and can't sign, pay or move money: a person makes every payment. Deliver only after check_invoice says paid, only the job in its note, and only once.` },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: tools.map(({ run: _, ...t }) => t) }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const refuse = (reason: string) => ({ isError: true, content: [{ type: "text" as const, text: `Refused: ${reason}` }] });
    const tool = tools.find((t) => t.name === req.params.name);
    if (!tool) return refuse(`there's no such tool. This server only has ${tools.map((t) => t.name).join(", ")}. It can't pay, sign or move money.`);
    const args = req.params.arguments ?? {};
    const allowed = Object.keys(tool.inputSchema.properties);
    const extra = Object.keys(args).filter((k) => !allowed.includes(k));
    if (extra.length) return refuse(`${tool.name} takes only ${allowed.join(", ")}, not ${extra.map((k) => JSON.stringify(k.slice(0, 40))).join(", ")}. ${FIXED}`);
    try {
      const out = await tool.run(args);
      return { content: [{ type: "text" as const, text: JSON.stringify(out, null, 2) }], structuredContent: out };
    } catch (e) {
      return refuse(e instanceof Refused || e instanceof LedgerError ? e.message : "something went wrong. Nothing was created or paid.");
    }
  });
  return server;
}
