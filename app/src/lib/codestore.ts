import { payKeysFromCode, type PayKeys } from "@jaunt/sdk";

/**
 * The pay codes this browser keeps for one invoice. Each code has its own entry, so a second window that
 * makes a second code can never write over the first: losing a code can mean losing the proof of a payment,
 * or the way to get money back.
 *
 * localStorage holds the codes the payer asked to keep. sessionStorage holds the others until the tab is
 * closed, and which one this tab is using.
 */
export type CodeEntry = {
  code: string;
  savedAt: number;
  /** The quote for this code's own address, as the pay page stored it. */
  quote?: { vault: string } & Record<string, unknown>;
  /** Made by the testnet "someone pays it again" demo: never offered as the code to pay with. */
  demo?: boolean;
};
export type KeptCode = CodeEntry & { id: string; keys: PayKeys };
export type Stores = { local?: Storage; session?: Storage };

const prefix = (chainId: number, invoice: string) => `jaunt:code:${chainId}:${invoice}:`;
const tabKey = (chainId: number, invoice: string) => `jaunt:tab:${chainId}:${invoice}`;
/** Where one code and one quote per invoice were kept before Dec 27, 2026. */
const old = (chainId: number, invoice: string) => ({
  code: `jaunt:pay:${chainId}:${invoice}`,
  quote: `jaunt:quote:${chainId}:${invoice}`,
  rescue: `jaunt:rescue:${chainId}:${invoice}`,
});

const rescueKey = (chainId: number, invoice: string, id: string) => `jaunt:rescue:${chainId}:${invoice}:${id}`;

/** This browser's two stores. Either can be missing: some privacy settings throw on access. */
export function browserStores(): Stores {
  const get = (f: () => Storage) => {
    try {
      return f();
    } catch {
      return undefined;
    }
  };
  return { local: get(() => window.localStorage), session: get(() => window.sessionStorage) };
}

/** A code's entry is filed under its public reclaim address, never under any part of the secret. */
const idOf = (keys: PayKeys) => keys.reclaimKey.toLowerCase();

function parse(raw: string | null): KeptCode | undefined {
  try {
    const e = JSON.parse(raw ?? "") as CodeEntry;
    const keys = payKeysFromCode(e.code);
    return { ...e, id: idOf(keys), keys };
  } catch {
    return undefined;
  }
}

const write = (s: Storage | undefined, key: string, e: CodeEntry) => {
  try {
    s?.setItem(key, JSON.stringify({ code: e.code, savedAt: e.savedAt, quote: e.quote, demo: e.demo } satisfies CodeEntry));
  } catch {
    /* storage full or blocked: the payer still has the code they saved themselves */
  }
};

/** Moves a code kept in the old single slot into its own entry. Its quote only comes along to be checked against the address later. */
function migrate(chainId: number, invoice: string, { local, session }: Stores): void {
  const k = old(chainId, invoice);
  for (const s of [local, session]) {
    try {
      const code = s?.getItem(k.code);
      if (!s || !code) continue;
      const keys = payKeysFromCode(code);
      const key = prefix(chainId, invoice) + idOf(keys);
      const rawQuote = s.getItem(k.quote);
      let quote: CodeEntry["quote"];
      try {
        quote = rawQuote ? JSON.parse(rawQuote) : undefined;
      } catch {
        /* unreadable: the code matters, the quote doesn't */
      }
      const has = parse(s.getItem(key));
      write(s, key, { code, savedAt: has?.savedAt ?? 0, quote: has?.quote ?? quote, demo: has?.demo });
      const swap = s.getItem(k.rescue);
      if (swap) s.setItem(rescueKey(chainId, invoice, idOf(keys)), swap);
      // Only drop the old copy once the new one can be read back.
      if (parse(s.getItem(key))) [k.code, k.quote, k.rescue].forEach((x) => s.removeItem(x));
    } catch {
      /* not a pay code, or storage blocked: leave it alone */
    }
  }
}

/** Every code kept here for this invoice, newest first. */
export function keptCodes(chainId: number, invoice: string, stores: Stores): KeptCode[] {
  migrate(chainId, invoice, stores);
  const found = new Map<string, KeptCode>();
  for (const s of [stores.session, stores.local]) {
    try {
      for (let i = 0; s && i < s.length; i++) {
        const key = s.key(i);
        if (!key?.startsWith(prefix(chainId, invoice))) continue;
        const e = parse(s.getItem(key));
        if (e) found.set(e.id, e);
      }
    } catch {
      /* blocked */
    }
  }
  return [...found.values()].sort((a, b) => b.savedAt - a.savedAt || (a.id < b.id ? -1 : 1));
}

/** Keeps a code, or updates what is kept with it. `remember` false keeps it for this tab only. */
export function keepCode(chainId: number, invoice: string, stores: Stores, code: string, patch: Partial<Omit<CodeEntry, "code">> & { remember?: boolean } = {}): string {
  const keys = payKeysFromCode(code);
  const id = idOf(keys);
  const key = prefix(chainId, invoice) + id;
  const { remember, ...rest } = patch;
  const read = (s?: Storage) => {
    try {
      return parse(s?.getItem(key) ?? null);
    } catch {
      return undefined;
    }
  };
  const inLocal = read(stores.local);
  const now: CodeEntry = { savedAt: Date.now(), ...(inLocal ?? read(stores.session)), ...rest, code: keys.code };
  // With no word on remembering, it stays where it is: never copy a tab-only code to disk.
  write(stores.session, key, now);
  if (remember ?? Boolean(inLocal)) write(stores.local, key, now);
  return id;
}

export function dropCode(chainId: number, invoice: string, stores: Stores, id: string): void {
  for (const s of [stores.local, stores.session]) {
    try {
      s?.removeItem(prefix(chainId, invoice) + id);
    } catch {
      /* blocked */
    }
  }
}

export type Rescue = { deposit: string; zcashAddress?: string };
/** A code's swap back to ZEC, once one was started. Holds no secret, so it's kept even for a code that isn't. */
export function rescueOf(chainId: number, invoice: string, stores: Stores, id: string): Rescue | undefined {
  try {
    // "deposit zcashAddress"; the address wasn't kept before Dec 27, 2026.
    const [deposit, zcashAddress] = (stores.local?.getItem(rescueKey(chainId, invoice, id)) ?? "").split(" ");
    return deposit ? { deposit, zcashAddress } : undefined;
  } catch {
    return undefined;
  }
}
export function keepRescue(chainId: number, invoice: string, stores: Stores, id: string, r: Rescue): void {
  try {
    stores.local?.setItem(rescueKey(chainId, invoice, id), [r.deposit, r.zcashAddress].filter(Boolean).join(" "));
  } catch {
    /* the page still tracks it until it's closed */
  }
}

/** The code this tab is using, so a refresh doesn't switch to one made in another window. */
export function tabCode(chainId: number, invoice: string, stores: Stores): string | undefined {
  try {
    return stores.session?.getItem(tabKey(chainId, invoice)) ?? undefined;
  } catch {
    return undefined;
  }
}
export function setTabCode(chainId: number, invoice: string, stores: Stores, id: string): void {
  try {
    stores.session?.setItem(tabKey(chainId, invoice), id);
  } catch {
    /* blocked */
  }
}

/** The code whose receipt is on chain: the one that paid. */
export function codeThatPaid<T extends { keys: PayKeys }>(codes: T[], receipt: string | undefined, receiptOf: (k: PayKeys) => string): T | undefined {
  return receipt ? codes.find((c) => receiptOf(c.keys).toLowerCase() === receipt.toLowerCase()) : undefined;
}

/** The code holding the most money. This tab's own code wins if it holds any. */
export function codeWithMoney(held: { id: string; amount: bigint }[], tab?: string): string | undefined {
  const some = held.filter((h) => h.amount > 0n);
  if (some.some((h) => h.id === tab)) return tab;
  return some.reduce<(typeof some)[number] | undefined>((best, h) => (!best || h.amount > best.amount ? h : best), undefined)?.id;
}
