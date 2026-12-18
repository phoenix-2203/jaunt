import {
  erc20Abi,
  isAddress,
  isAddressEqual,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { hashAction, predictVault, type Action } from "@jaunt/sdk";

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
] as const;

export type Intent = {
  action: Action;
  reclaimKey: Address;
  vault: Address;
  actionHash: Hex;
  createdAt: number;
  status: "waiting" | "executed" | "closed" | "expired" | "failed";
  txHash?: Hex;
  lastError?: string;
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
  /** Optional logger. */
  log?: (msg: string) => void;
};

export function createExecutor(cfg: ExecutorConfig) {
  const log = cfg.log ?? (() => {});
  let codeHash: Hex | undefined;

  async function vaultCodeHash(): Promise<Hex> {
    codeHash ??= await cfg.publicClient.readContract({ address: cfg.factory, abi: jauntFactoryAbi, functionName: "vaultCodeHash" });
    return codeHash;
  }

  /** Registers an intent after checking the claimed vault matches the factory's CREATE2 address. */
  async function register(action: Action, reclaimKey: Address, claimedVault?: Address): Promise<Intent> {
    if (!isAddress(reclaimKey)) throw new Error("reclaimKey is not an address");
    if (action.amount <= 0n) throw new Error("amount must be positive");
    const vault = predictVault(cfg.factory, await vaultCodeHash(), action, reclaimKey);
    if (claimedVault && !isAddressEqual(vault, claimedVault)) throw new Error("vault does not match action and key");
    const existing = await cfg.store.get(vault);
    if (existing) return existing;
    const intent: Intent = {
      action,
      reclaimKey,
      vault,
      actionHash: hashAction(action),
      createdAt: Date.now(),
      status: "waiting",
    };
    await cfg.store.put(intent);
    log(`registered ${vault}`);
    return intent;
  }

  /** Checks one intent; executes it if funded. Returns the updated intent. */
  async function process(intent: Intent, nowSec: bigint): Promise<Intent> {
    if (intent.status !== "waiting") return intent;
    if (nowSec > intent.action.expiry) {
      intent.status = "expired";
      await cfg.store.put(intent);
      return intent;
    }
    const closed = await cfg.publicClient.readContract({ address: cfg.factory, abi: jauntFactoryAbi, functionName: "closed", args: [intent.vault] });
    if (closed) {
      intent.status = "closed";
      await cfg.store.put(intent);
      return intent;
    }
    const balance = await cfg.publicClient.readContract({ address: intent.action.token, abi: erc20Abi, functionName: "balanceOf", args: [intent.vault] });
    if (balance < intent.action.amount) return intent;

    const account = cfg.walletClient.account;
    if (!account) throw new Error("wallet client has no account");
    try {
      const { request } = await cfg.publicClient.simulateContract({
        account,
        address: cfg.factory,
        abi: jauntFactoryAbi,
        functionName: "execute",
        args: [intent.action, intent.reclaimKey],
      });
      const hash = await cfg.walletClient.writeContract(request);
      const receipt = await cfg.publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`execute reverted in ${hash}`);
      intent.status = "executed";
      intent.txHash = hash;
      log(`executed ${intent.vault} in ${hash}`);
    } catch (e) {
      // Leave it waiting: the action may become runnable, or the payer may reclaim.
      intent.lastError = (e as Error).message.split("\n")[0];
      log(`could not execute ${intent.vault}: ${intent.lastError}`);
    }
    await cfg.store.put(intent);
    return intent;
  }

  async function tick(): Promise<Intent[]> {
    const block = await cfg.publicClient.getBlock();
    const out: Intent[] = [];
    for (const i of await cfg.store.all()) out.push(await process(i, block.timestamp));
    return out;
  }

  /**
   * Relays a payer's signed reclaim, so a payer with no BNB for gas can still get their money back.
   * The relayer keeps the reclaim's own capped tip. Only sent if a simulation succeeds.
   * `minTip` stops anyone draining the relayer's gas with zero-tip reclaims.
   */
  async function relayReclaim(action: Action, reclaimKey: Address, next: Action, sig: Hex, minTip = 0n): Promise<Hex> {
    if (!isAddress(reclaimKey)) throw new Error("reclaimKey is not an address");
    if (next.maxTip < minTip) throw new Error(`reclaim must allow a tip of at least ${minTip}`);
    const account = cfg.walletClient.account;
    if (!account) throw new Error("wallet client has no account");
    const { request, result } = await cfg.publicClient.simulateContract({
      account,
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
    if (intent && intent.status === "waiting") {
      intent.status = "closed";
      intent.txHash = hash;
      await cfg.store.put(intent);
    }
    log(`relayed reclaim for ${vault} in ${hash}`);
    return hash;
  }

  return { register, process, tick, vaultCodeHash, relayReclaim };
}
