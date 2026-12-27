import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { linkPaidEvent, storedPaidEvent } from "@jaunt/sdk";
import { decodeEventLog, isAddressEqual, type Address, type Hex, type Log, type PublicClient } from "viem";

/**
 * Which transaction paid each invoice, and when. Read from the contracts' own events, so it's there whoever ran the
 * payment: this executor, a bot that got in first, or anybody else.
 */
export type Payment = { book: Address; id: string; tx: Hex; block: number; time: number };

const PAID = { link: linkPaidEvent, stored: storedPaidEvent };

export type PaymentsConfig = {
  /** A node that searches logs. It needn't be the one the executor pays through: some of those refuse searches. */
  publicClient: PublicClient;
  /** InvoiceBook, and the block it was deployed in. */
  invoiceBook?: { address: Address; from: bigint };
  linkBook?: { address: Address; from: bigint };
  /** JSON file that keeps what was found and how far it has read. */
  path: string;
  /** Transactions known to have paid an invoice, for history the node no longer serves. Each is checked on chain before use. */
  known?: Hex[];
  /** Other nodes, asked for what the first one no longer has: old transactions, and stretches of old blocks. */
  older?: PublicClient[];
  /** Blocks per search. Default 2000. */
  step?: bigint;
  log?: (msg: string) => void;
};

type Range = { from: string; to: string };
type State = { next: string; payments: Payment[]; gaps: Range[]; seeded: Hex[] };

const key = (book: string, id: bigint | string) => `${book.toLowerCase()}:${id}`;
const min = (a: bigint, b: bigint) => (a < b ? a : b);

export function createPayments(cfg: PaymentsConfig) {
  const log = cfg.log ?? (() => {});
  const step = cfg.step ?? 4_900n;
  const nodes = [cfg.publicClient, ...(cfg.older ?? [])];
  const books = [cfg.invoiceBook, cfg.linkBook].filter((b) => b !== undefined);
  const first = books.reduce((a, b) => min(a, b.from), 2n ** 63n);
  const found = new Map<string, Payment>();
  let state: { next: bigint; gaps: { from: bigint; to: bigint }[]; seeded: Set<string> } | undefined;

  async function load() {
    if (state) return state;
    let text: string | undefined;
    try {
      text = await readFile(cfg.path, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    let s: State = { next: first.toString(), payments: [], gaps: [], seeded: [] };
    // Everything here can be read from the chain again, so a damaged file is rebuilt instead of stopping the executor.
    if (text !== undefined) {
      try {
        const v = JSON.parse(text) as State;
        if (Array.isArray(v.payments) && Array.isArray(v.gaps) && Array.isArray(v.seeded) && /^\d+$/.test(v.next)) s = v;
        else throw new Error();
      } catch {
        log(`${cfg.path} is damaged; reading payments from the chain again`);
      }
    }
    for (const p of s.payments) found.set(key(p.book, p.id), p);
    return (state = { next: BigInt(s.next), gaps: s.gaps.map((g) => ({ from: BigInt(g.from), to: BigInt(g.to) })), seeded: new Set(s.seeded) });
  }

  async function save() {
    const s: State = {
      next: state!.next.toString(),
      payments: [...found.values()],
      gaps: state!.gaps.map((g) => ({ from: g.from.toString(), to: g.to.toString() })),
      seeded: [...state!.seeded] as Hex[],
    };
    await mkdir(dirname(cfg.path), { recursive: true });
    await writeFile(`${cfg.path}.tmp`, JSON.stringify(s));
    await rename(`${cfg.path}.tmp`, cfg.path);
  }

  /** Accepts a log only if one of Jaunt's two books wrote it and it decodes as that book's InvoicePaid. */
  function paidIn(l: Log): { book: Address; id: bigint } | undefined {
    for (const [b, abi] of [[cfg.linkBook, PAID.link], [cfg.invoiceBook, PAID.stored]] as const) {
      if (!b || !isAddressEqual(l.address, b.address)) continue;
      try {
        return { book: b.address, id: decodeEventLog({ abi: [abi], data: l.data, topics: l.topics }).args.id };
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  async function record(client: PublicClient, l: Log) {
    const p = paidIn(l);
    if (!p || l.blockNumber === null || !l.transactionHash) return;
    if (found.has(key(p.book, p.id))) return; // an invoice is paid once
    const { timestamp } = await client.getBlock({ blockNumber: l.blockNumber });
    found.set(key(p.book, p.id), { book: p.book, id: p.id.toString(), tx: l.transactionHash, block: Number(l.blockNumber), time: Number(timestamp) });
    log(`invoice ${p.id} in ${p.book} was paid in ${l.transactionHash}`);
  }

  async function search(client: PublicClient, fromBlock: bigint, toBlock: bigint) {
    const logs = await client.getLogs({ address: books.map((b) => b.address), events: [PAID.link, PAID.stored], fromBlock, toBlock });
    for (const l of logs) await record(client, l);
  }

  async function seed() {
    for (const tx of cfg.known ?? []) {
      if (state!.seeded.has(tx)) continue;
      for (const node of nodes) {
        try {
          const r = await node.getTransactionReceipt({ hash: tx });
          if (r.status === "success") for (const l of r.logs) await record(node, l);
          state!.seeded.add(tx);
          break;
        } catch {
          /* ask the next one; if none has it, try again next time */
        }
      }
    }
  }

  /** Reads on from where it stopped. A stretch the node refuses is noted as a gap, retried elsewhere, and never forgotten. */
  async function catchUp(maxSteps: number) {
    const s = state!;
    const { number: latest } = await cfg.publicClient.getBlock({ blockTag: "finalized" });
    if (latest === null) return;
    for (let i = 0; i < maxSteps && s.next <= latest; i++) {
      const to = min(s.next + step - 1n, latest);
      try {
        await search(cfg.publicClient, s.next, to);
        s.next = to + 1n;
      } catch (e) {
        // If recent blocks can be searched, the node just doesn't keep older ones: note the gap and move on.
        const recent = latest > step ? latest - step : 0n;
        if (s.next >= recent) throw e;
        await search(cfg.publicClient, recent, latest);
        s.gaps.push({ from: s.next, to: recent - 1n });
        log(`blocks ${s.next} to ${recent - 1n} aren't available here; looking for them elsewhere`);
        s.next = latest + 1n;
      }
    }
  }

  /** One stretch of the oldest gap. False when there was nothing to do or no node had it. */
  async function fillGap(): Promise<boolean> {
    const g = state!.gaps[0];
    if (!g) return false;
    for (const node of nodes) {
      // The first one takes big stretches, so a passing hiccup is made up for quickly. Free archive nodes take small ones.
      const to = min(g.from + (node === cfg.publicClient ? step : 50n) - 1n, g.to);
      try {
        await search(node, g.from, to);
        g.from = to + 1n;
        if (g.from > g.to) state!.gaps.shift();
        return true;
      } catch {
        /* try the next node */
      }
    }
    return false;
  }

  let running: Promise<void> | undefined;
  return {
    /** One round of reading. Safe to call often: overlapping calls share the same round. */
    tick(maxSteps = 20): Promise<void> {
      running ??= (async () => {
        try {
          await load();
          const before = JSON.stringify([state!.next.toString(), found.size, state!.seeded.size, state!.gaps.map((g) => g.from.toString())]);
          try {
            await seed();
            await catchUp(maxSteps);
            for (let i = 0; i < 5 && (await fillGap()); i++);
          } finally {
            if (before !== JSON.stringify([state!.next.toString(), found.size, state!.seeded.size, state!.gaps.map((g) => g.from.toString())])) await save();
          }
        } finally {
          running = undefined;
        }
      })();
      return running;
    },
    async get(book: string, id: bigint | string): Promise<Payment | undefined> {
      await load();
      return found.get(key(book, id));
    },
    async status() {
      const s = await load();
      return { payments: found.size, readTo: Number(s.next - 1n), missingBlocks: Number(s.gaps.reduce((a, g) => a + g.to - g.from + 1n, 0n)) };
    },
  };
}
