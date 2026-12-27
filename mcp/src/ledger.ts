import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

/** One invoice this server made. Nothing secret: the key that unlocks the note in the link isn't kept. */
export type Entry = { id: string; invoice: string; amount: string; note: string; created: string; paidReported?: string };

/** The list can't be used. The message says why, and is shown to the agent. */
export class LedgerError extends Error {}

/**
 * The invoices this server made, in a local file next to the owner's config, so it still knows them after a restart.
 * One JSON object per line, only ever added to: two copies of the server can share it, and neither can undo the other.
 */
export function openLedger(path: string) {
  const header = { list: "jaunt-mcp-invoices", version: 1, started: new Date().toISOString() };
  let fresh = false;
  try {
    // "wx" only makes a new file. An existing one is never replaced, damaged or not.
    writeFileSync(path, `${JSON.stringify(header)}\n`, { flag: "wx", mode: 0o600 });
    fresh = true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw new Error(`can't write the invoice list at ${path}`);
  }

  function read(): { started: string; entries: Map<string, Entry> } {
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      throw new LedgerError("The list of invoices this server made is missing or can't be read, so no payment can be confirmed. Treat everything as not paid, and tell the owner.");
    }
    try {
      if (!text.endsWith("\n")) throw new Error();
      const [first, ...lines] = text.trimEnd().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
      if (first.list !== header.list || typeof first.started !== "string") throw new Error();
      const entries = new Map<string, Entry>();
      for (const l of lines) {
        if (typeof l.id !== "string" || !/^\d+$/.test(l.id)) throw new Error();
        if (typeof l.paidReported === "string") {
          const known = entries.get(l.id);
          if (!known) throw new Error();
          known.paidReported ??= l.paidReported; // the first time is the one that counts
        } else if (["invoice", "amount", "note", "created"].every((k) => typeof l[k] === "string")) entries.set(l.id, l as Entry);
        else throw new Error();
      }
      return { started: first.started, entries };
    } catch {
      throw new LedgerError("The list of invoices this server made is damaged, so no payment can be confirmed. Treat everything as not paid, and tell the owner.");
    }
  }

  function append(line: object) {
    read(); // never add to a list that's missing or damaged
    try {
      appendFileSync(path, `${JSON.stringify(line)}\n`);
    } catch {
      throw new LedgerError("The list of invoices this server made couldn't be saved, so nothing can be confirmed. Treat it as not paid, and tell the owner.");
    }
  }

  return {
    fresh,
    add: (e: Entry) => append(e),
    find(id: bigint): { entry?: Entry; started: string } {
      const { started, entries } = read();
      return { entry: entries.get(id.toString()), started };
    },
    /** Notes that an invoice has now been reported as paid. Gives the earlier time if it already had been. */
    reportPaid(id: bigint): string | undefined {
      const before = read().entries.get(id.toString())?.paidReported;
      if (!before) append({ id: id.toString(), paidReported: new Date().toISOString() });
      return before;
    },
  };
}
export type Ledger = ReturnType<typeof openLedger>;
