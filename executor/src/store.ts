import { readFile, writeFile, rename } from "node:fs/promises";
import type { Address } from "viem";
import { parseAction, type Intent, type IntentStore } from "./executor.ts";

/** JSON-file store so intents survive restarts. bigint fields are written as strings. */
export class FileStore implements IntentStore {
  private cache = new Map<string, Intent>();
  private path: string;
  constructor(path: string) {
    this.path = path;
  }

  private loading?: Promise<void>;
  private writing: Promise<void> = Promise.resolve();

  private load(): Promise<void> {
    this.loading ??= (async () => {
      let text: string;
      try {
        text = await readFile(this.path, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return; // first run
        throw e;
      }
      let rows: Record<string, unknown>[];
      try {
        rows = JSON.parse(text);
      } catch {
        // Never start empty over a damaged file: that would overwrite every waiting payment.
        throw new Error(`can't read ${this.path}; fix or move it before starting the executor`);
      }
      for (const r of rows) {
        const i = r as unknown as Intent & { action: Record<string, unknown> };
        this.cache.set(String(i.vault).toLowerCase(), { ...i, action: parseAction(i.action) });
      }
    })();
    return this.loading;
  }

  /** Writes one at a time, each a full snapshot, so overlapping saves can't clobber the temp file. */
  private save(): Promise<void> {
    const run = this.writing.then(async () => {
      const rows = [...this.cache.values()].map((i) => JSON.parse(JSON.stringify(i, (_, v) => (typeof v === "bigint" ? v.toString() : v))));
      await writeFile(`${this.path}.tmp`, JSON.stringify(rows, null, 2));
      await rename(`${this.path}.tmp`, this.path);
    });
    this.writing = run.catch(() => undefined);
    return run;
  }
  async all() {
    await this.load();
    return [...this.cache.values()];
  }
  async get(vault: Address) {
    await this.load();
    return this.cache.get(vault.toLowerCase());
  }
  async put(i: Intent) {
    await this.load();
    this.cache.set(i.vault.toLowerCase(), i);
    await this.save();
  }
}

