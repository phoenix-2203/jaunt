import type { Metadata } from "next";
import { Builder } from "./Builder";

export const metadata: Metadata = { title: "Build with the SDK", description: "Add pay-from-shielded-ZEC to your own app with the Jaunt TypeScript SDK." };

export default function BuildPage() {
  return (
    <main className="page">
      <p className="eyebrow">@jaunt/sdk · TypeScript · viem</p>
      <h1 className="statement">
        Pay from shielded ZEC, in your own app. <span>One function finds the address, one builds the swap.</span>
      </h1>
      <Builder />
      <section className="card" id="agents" style={{ marginTop: "var(--space-32)" }}>
        <h2>Let an AI agent send your bills</h2>
        <p>
          Jaunt&apos;s MCP server lets an assistant make a pay link for you, then read the chain to see if it was paid. A person opens the link and makes the payment. The server holds no keys and can&apos;t sign, pay or move
          money.
        </p>
        <dl className="rows">
          <div>
            <dt className="mono">create_invoice</dt>
            <dd>Makes a pay link from an amount, a note and a due date.</dd>
          </div>
          <div>
            <dt className="mono">check_invoice</dt>
            <dd>Says open, paid or expired, from the chain, with the note and amount. It never takes &ldquo;I paid&rdquo; for an answer, and it says when a payment was already reported.</dd>
          </div>
          <div>
            <dt className="mono">verify_receipt</dt>
            <dd>Checks a payer&apos;s proof link on chain.</dd>
          </div>
        </dl>
        <p>Your address, the network and the most it can bill come from your own config file. No tool takes them, whatever a message says. Only invoices the server made count as payment.</p>
        <p>From a copy of the repo, with your own address and limit in the config file:</p>
        <pre className="code" tabIndex={0} aria-label="Setup commands">{`npm ci && cp mcp/jaunt-mcp.example.json ~/jaunt-mcp.json
claude mcp add jaunt -- node --experimental-strip-types --no-warnings "$PWD/mcp/src/main.ts" ~/jaunt-mcp.json`}</pre>
        <p style={{ marginTop: "var(--space-12)" }}>
          That's for Claude Code. <a href="https://github.com/phoenix-2203/JAUNT#let-an-ai-agent-send-your-bills">Read more in the README</a>
        </p>
      </section>
    </main>
  );
}
