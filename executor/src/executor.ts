import {
  decodeFunctionData,
  erc20Abi,
  isAddress,
  isAddressEqual,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { fallbackDate, hashAction, invoiceBookAbi, predictVault, type Action, type FallbackRule } from "@jaunt/sdk";

/** Minimal ABI for the factory calls the executor makes. */
export const jauntFactoryAbi = [
  {
    type: "function",
    name: "execute",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "a",
        type: "tuple",
        components: [
          { name: "token", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "maxTip", type: "uint256" },
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "ref", type: "bytes32" },
          { name: "fallbackTo", type: "address" },
          { name: "expiry", type: "uint64" },
        ],
      },
      { name: "reclaimKey", type: "address" },
    ],
    outputs: [{ name: "tip", type: "uint256" }],
  },
  {
    type: "function",
    name: "reclaim",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "a",
        type: "tuple",
        components: [
          { name: "token", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "maxTip", type: "uint256" },
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "ref", type: "bytes32" },
          { name: "fallbackTo", type: "address" },
          { name: "expiry", type: "uint64" },
        ],
      },
      { name: "reclaimKey", type: "address" },
      {
        name: "next",
        type: "tuple",
        components: [
          { name: "token", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "maxTip", type: "uint256" },
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "ref", type: "bytes32" },
          { name: "fallbackTo", type: "address" },
          { name: "expiry", type: "uint64" },
        ],
      },
      { name: "sig", type: "bytes" },
    ],
    outputs: [{ name: "tip", type: "uint256" }],
  },
  { type: "function", name: "closed", stateMutability: "view", inputs: [{ name: "vault", type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "vaultCodeHash", stateMutability: "view", inputs: [], outputs: [{ type: "bytes32" }] },
  {
    type: "function",
    name: "fallbackToPayee",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "a",
        type: "tuple",
        components: [
          { name: "token", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "maxTip", type: "uint256" },
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "ref", type: "bytes32" },
          { name: "fallbackTo", type: "address" },
          { name: "expiry", type: "uint64" },
        ],
      },
      { name: "reclaimKey", type: "address" },
    ],
    outputs: [{ name: "amount", type: "uint256" }],
  },
] as const;

export type Intent = {
  action: Action;
  reclaimKey: Address;
  vault: Address;
  actionHash: Hex;
  createdAt: number;
  /**
   * pastDue: the invoice's due date went by first, so it can't run. Only the payer can move anything that
   * lands, until the action's own expiry 90 days later. Not counted as waiting, and not polled until then.
   * waiting: not yet funded or not yet run. executed: paid. closed: reclaimed or run by someone else.
   * failed: can never run (e.g. the invoice was paid another way); the payer should reclaim.
   * expired: past expiry with nothing to sweep. swept: past expiry, balance sent to the fallback address.
   */
  status: "waiting" | "pastDue" | "executed" | "closed" | "expired" | "failed" | "swept";
  /** The invoice's due date, in seconds. Missing on intents stored before the 90-day rule, where it equals the action's expiry. */
  payBy?: number;
  txHash?: Hex;
  lastError?: string;
  /** ms timestamp of the last failed attempt, for backoff. */
  lastTriedAt?: number;
};

export interface IntentStore {
  all(): Promise<Intent[]>;
  get(vault: Address): Promise<Intent | undefined>;
  put(intent: Intent): Promise<void>;
}

export class MemoryStore implements IntentStore {
  private map = new Map<string, Intent>();
  async all() {
    return [...this.map.values()];
  }
  async get(vault: Address) {
    return this.map.get(vault.toLowerCase());
  }
  async put(i: Intent) {
    this.map.set(i.vault.toLowerCase(), i);
  }
}

/** Parses a JSON intent (bigints as decimal strings) and checks it against the factory. */
export function parseAction(raw: Record<string, unknown>): Action {
  const s = (k: string) => {
    const v = raw[k];
    if (typeof v !== "string") throw new Error(`action.${k} must be a string`);
    return v;
  };
  const addr = (k: string) => {
    const v = s(k);
    if (!isAddress(v)) throw new Error(`action.${k} is not an address`);
    return v as Address;
  };
  const hex = (k: string) => {
    const v = s(k);
    if (!/^0x[0-9a-fA-F]*$/.test(v)) throw new Error(`action.${k} is not hex`);
    return v as Hex;
  };
  const ref = hex("ref");
  if (ref.length !== 66) throw new Error("action.ref must be 32 bytes");
  return {
    token: addr("token"),
    amount: BigInt(s("amount")),
    maxTip: BigInt(s("maxTip")),
    target: addr("target"),
    data: hex("data"),
    ref,
    fallbackTo: addr("fallbackTo"),
    expiry: BigInt(s("expiry")),
  };
}

export type ExecutorConfig = {
  publicClient: PublicClient;
  walletClient: WalletClient;
  factory: Address;
  store: IntentStore;
  /**
   * If set, only actions that pay an unpaid invoice in this InvoiceBook, for its exact amount, token and
   * payee, with the merchant fallback exactly 90 days after its due date, are accepted. Stops strangers spending the executor's gas.
   */
  invoiceBook?: Address;
  /** Also accept the old rule, where the fallback starts at the due date. Only for pay codes made on testnet before the change. */
  acceptLegacyRule?: boolean;
  /** Most intents kept in "waiting" at once. Default 5,000. */
  maxWaiting?: number;
  /** After expiry, send a funded vault's balance to its fallback address. Default true. */
  sweepExpired?: boolean;
  /** Wait this long before retrying an action that failed for an unknown reason. Default 60 s. */
  retryMs?: number;
  /** Optional logger. */
  log?: (msg: string) => void;
};

/** Reverts that mean the committed action can never succeed. */
const PERMANENT = /AlreadyPaid|InvoiceExpired|UnknownInvoice|AlreadyClosed|Expired\(/;

export function createExecutor(cfg: ExecutorConfig) {
  const log = cfg.log ?? (() => {});
  const maxWaiting = cfg.maxWaiting ?? 5_000;
  const sweepExpired = cfg.sweepExpired ?? true;
  const retryMs = cfg.retryMs ?? 60_000;
  let codeHash: Hex | undefined;

  // Every transaction goes through one queue, so overlapping ticks and relays never race
  // on the same vault or on the executor's nonce.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn, fn);
    queue = run.catch(() => undefined);
    return run;
  }

  async function vaultCodeHash(): Promise<Hex> {
    codeHash ??= await cfg.publicClient.readContract({ address: cfg.factory, abi: jauntFactoryAbi, functionName: "vaultCodeHash" });
    return codeHash;
  }

  function account() {
    const a = cfg.walletClient.account;
    if (!a) throw new Error("wallet client has no account");
    return a;
  }

  /** Returns the invoice's due date. */
  async function checkInvoiceAction(action: Action): Promise<bigint | undefined> {
    if (!cfg.invoiceBook) return undefined;
    if (!isAddressEqual(action.target, cfg.invoiceBook)) throw new Error("this executor only runs invoice payments");
    let id: bigint;
    try {
      const d = decodeFunctionData({ abi: invoiceBookAbi, data: action.data });
      if (d.functionName !== "pay") throw new Error();
      id = d.args[0] as bigint;
      if ((d.args[1] as Hex) !== action.ref) throw new Error();
    } catch {
      throw new Error("action is not InvoiceBook.pay with its receipt as ref");
    }
    const inv = await cfg.publicClient
      .readContract({ address: cfg.invoiceBook, abi: invoiceBookAbi, functionName: "invoice", args: [id] })
      .catch(() => undefined);
    if (!inv) throw new Error("no such invoice");
    if (inv.paid) throw new Error("invoice already paid");
    if (inv.amount !== action.amount || !isAddressEqual(inv.token, action.token)) throw new Error("action doesn't match the invoice amount or token");
    if (!isAddressEqual(inv.payee, action.fallbackTo)) throw new Error("fallback must be the invoice payee");
    const rules: FallbackRule[] = cfg.acceptLegacyRule ? [2, 1] : [2];
    if (!rules.some((r) => action.expiry === fallbackDate(inv.expiry, r))) throw new Error("the merchant fallback must start 90 days after the invoice's due date");
    return inv.expiry;
  }

  async function invoiceUnpayable(action: Action, nowSec: bigint): Promise<string | undefined> {
    try {
      const d = decodeFunctionData({ abi: invoiceBookAbi, data: action.data });
      if (d.functionName !== "pay") return undefined;
      const inv = await cfg.publicClient.readContract({ address: cfg.invoiceBook!, abi: invoiceBookAbi, functionName: "invoice", args: [d.args[0] as bigint] });
      if (inv.paid) return "invoice already paid; the payer should reclaim";
      if (nowSec > inv.expiry) return "invoice past due; the payer should reclaim";
    } catch {
      /* unknown shape: let the simulation decide */
    }
    return undefined;
  }

  /** Registers an intent after checking the claimed vault matches the factory's CREATE2 address. */
  async function register(action: Action, reclaimKey: Address, claimedVault?: Address): Promise<Intent> {
    if (!isAddress(reclaimKey)) throw new Error("reclaimKey is not an address");
    if (action.amount <= 0n) throw new Error("amount must be positive");
    const vault = predictVault(cfg.factory, await vaultCodeHash(), action, reclaimKey);
    if (claimedVault && !isAddressEqual(vault, claimedVault)) throw new Error("vault does not match action and key");
    const existing = await cfg.store.get(vault);
    if (existing) return existing;
    const due = await checkInvoiceAction(action);
    if (due !== undefined && (await cfg.publicClient.getBlock()).timestamp > due) throw new Error("invoice past due");
    const waiting = (await cfg.store.all()).filter((i) => i.status === "waiting").length;
    if (waiting >= maxWaiting) throw new Error("executor is full; try again later");
    const intent: Intent = { action, reclaimKey, vault, actionHash: hashAction(action), createdAt: Date.now(), status: "waiting", payBy: due === undefined ? undefined : Number(due) };
    await cfg.store.put(intent);
    log(`registered ${vault}`);
    return intent;
  }

  async function send(functionName: "execute" | "fallbackToPayee", intent: Intent): Promise<Hex> {
    const { request } = await cfg.publicClient.simulateContract({
      account: account(),
      address: cfg.factory,
      abi: jauntFactoryAbi,
      functionName,
      args: [intent.action, intent.reclaimKey],
    });
    const hash = await cfg.walletClient.writeContract(request);
    const receipt = await cfg.publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted in ${hash}`);
    return hash;
  }

  /** Checks one intent; executes it if funded, or sweeps it after expiry. Returns the updated intent. */
  async function process(intent: Intent, nowSec: bigint): Promise<Intent> {
    const done = ["executed", "closed", "expired", "swept"];
    if (done.includes(intent.status)) return intent;
    const expired = nowSec > intent.action.expiry;
    if (!expired) {
      // Nothing for the executor to do before the fallback date, so don't spend a call on it.
      if (intent.status === "failed" || intent.status === "pastDue") return intent;
      if (nowSec > BigInt(intent.payBy ?? intent.action.expiry)) {
        intent.status = "pastDue";
        intent.lastError = "invoice past due; the payer can reclaim";
        await cfg.store.put(intent);
        return intent;
      }
    }
    const balance = await cfg.publicClient.readContract({ address: intent.action.token, abi: erc20Abi, functionName: "balanceOf", args: [intent.vault] });

    if (expired) {
      if (balance === 0n || !sweepExpired) {
        intent.status = "expired";
      } else {
        try {
          intent.txHash = await send("fallbackToPayee", intent);
          intent.status = "swept";
          intent.lastError = undefined;
          log(`swept ${intent.vault} to ${intent.action.fallbackTo} in ${intent.txHash}`);
        } catch (e) {
          intent.lastError = (e as Error).message.split("\n")[0];
          intent.lastTriedAt = Date.now();
        }
      }
      await cfg.store.put(intent);
      return intent;
    }
    const closed = await cfg.publicClient.readContract({ address: cfg.factory, abi: jauntFactoryAbi, functionName: "closed", args: [intent.vault] });
    if (closed) {
      intent.status = "closed";
      await cfg.store.put(intent);
      return intent;
    }
    if (balance < intent.action.amount) return intent;
    if (intent.lastTriedAt && Date.now() - intent.lastTriedAt < retryMs) return intent;

    // An invoice paid another way (or past due) can never be paid by this vault: stop, don't burn gas.
    if (cfg.invoiceBook && isAddressEqual(intent.action.target, cfg.invoiceBook)) {
      const unpayable = await invoiceUnpayable(intent.action, nowSec);
      if (unpayable) {
        intent.status = "failed";
        intent.lastError = unpayable;
        await cfg.store.put(intent);
        log(`won't execute ${intent.vault}: ${unpayable}`);
        return intent;
      }
    }

    try {
      intent.txHash = await send("execute", intent);
      intent.status = "executed";
      intent.lastError = undefined;
      log(`executed ${intent.vault} in ${intent.txHash}`);
    } catch (e) {
      const msg = (e as Error).message;
      intent.lastError = msg.split("\n")[0];
      intent.lastTriedAt = Date.now();
      // A revert that can never clear (invoice paid another way, say) stops retries; the payer reclaims.
      if (PERMANENT.test(msg)) intent.status = "failed";
      log(`could not execute ${intent.vault}: ${intent.lastError}${intent.status === "failed" ? " (permanent)" : ""}`);
    }
    await cfg.store.put(intent);
    return intent;
  }

  function tick(): Promise<Intent[]> {
    return serial(async () => {
      const block = await cfg.publicClient.getBlock();
      const out: Intent[] = [];
      for (const i of await cfg.store.all()) out.push(await process(i, block.timestamp));
      return out;
    });
  }

  /**
   * Relays a payer's signed reclaim, so a payer with no BNB for gas can still get their money back.
   * The relayer keeps the reclaim's own capped tip. Only sent if a simulation succeeds.
   * `minTip` stops anyone draining the relayer's gas with zero-tip reclaims.
   */
  function relayReclaim(action: Action, reclaimKey: Address, next: Action, sig: Hex, minTip = 0n): Promise<Hex> {
    return serial(async () => {
      if (!isAddress(reclaimKey)) throw new Error("reclaimKey is not an address");
      if (next.maxTip < minTip) throw new Error(`reclaim must allow a tip of at least ${minTip}`);
      const { request, result } = await cfg.publicClient.simulateContract({
        account: account(),
        address: cfg.factory,
        abi: jauntFactoryAbi,
        functionName: "reclaim",
        args: [action, reclaimKey, next, sig],
      });
      if (result < minTip) throw new Error("vault balance can't cover the relay tip");
      const hash = await cfg.walletClient.writeContract(request);
      const receipt = await cfg.publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`reclaim reverted in ${hash}`);
      const vault = predictVault(cfg.factory, await vaultCodeHash(), action, reclaimKey);
      const intent = await cfg.store.get(vault);
      if (intent && ["waiting", "failed", "pastDue"].includes(intent.status)) {
        intent.status = "closed";
        intent.txHash = hash;
        await cfg.store.put(intent);
      }
      log(`relayed reclaim for ${vault} in ${hash}`);
      return hash;
    });
  }

  return { register, process, tick, vaultCodeHash, relayReclaim };
}
