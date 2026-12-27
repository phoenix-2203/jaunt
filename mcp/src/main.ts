// Jaunt's MCP server, over stdio: node --experimental-strip-types mcp/src/main.ts <config.json>
// The config is read once, here. Its path comes from whoever starts the server, never from the agent.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, loadConfig } from "./server.ts";

const path = process.argv[2] ?? process.env.JAUNT_MCP_CONFIG;
try {
  if (!path) throw new Error("give the path of your config file. Start from mcp/jaunt-mcp.example.json");
  const cfg = loadConfig(path);
  await createServer(cfg).connect(new StdioServerTransport());
  // stdout carries the protocol, so this goes to stderr.
  console.error(`Jaunt MCP server: bills in ${cfg.network.symbol} on ${cfg.network.label}, up to ${cfg.maxAmount} each, paid to ${cfg.payee}. No keys.`);
} catch (e) {
  console.error(`Jaunt MCP server didn't start: ${(e as Error).message}.`);
  process.exit(1);
}
