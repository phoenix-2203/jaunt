// Jaunt's MCP server, over stdio: node --experimental-strip-types mcp/src/main.ts <config.json>
// The config is read once, here. Its path comes from whoever starts the server, never from the agent.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, loadConfig, openLedger } from "./server.ts";

const path = process.argv[2] ?? process.env.JAUNT_MCP_CONFIG;
try {
  if (!path) throw new Error("give the path of your config file. Start from mcp/jaunt-mcp.example.json");
  const cfg = loadConfig(path);
  // Next to the config file, so the owner finds both together: jaunt-mcp.json and jaunt-mcp-invoices.jsonl.
  const list = `${path.replace(/\.json$/i, "")}-invoices.jsonl`;
  const ledger = openLedger(list);
  if (ledger.fresh) console.error(`Started a new list of invoices at ${list}. Invoices made before now can't be checked.`);
  await createServer(cfg, ledger).connect(new StdioServerTransport());
  // stdout carries the protocol, so this goes to stderr.
  console.error(`Jaunt MCP server: bills in ${cfg.network.symbol} on ${cfg.network.label}, up to ${cfg.maxAmount} each, paid to ${cfg.payee}. No keys.`);
} catch (e) {
  console.error(`Jaunt MCP server didn't start: ${(e as Error).message}.`);
  process.exit(1);
}
