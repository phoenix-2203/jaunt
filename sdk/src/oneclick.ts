import type { Address } from "viem";
import { ONE_CLICK_ASSETS } from "./constants.ts";

export const ONE_CLICK_URL = "https://1click.chaindefuser.com";

export type OneClickStatus =
  | "KNOWN_DEPOSIT_TX"
  | "PENDING_DEPOSIT"
  | "INCOMPLETE_DEPOSIT"
  | "PROCESSING"
  | "SUCCESS"
  | "REFUNDED"
  | "FAILED";

export type OneClickQuote = {
  depositAddress: string;
  depositMemo?: string;
  amountIn: string;
  amountInFormatted: string;
  amountInUsd?: string;
  minAmountIn?: string;
  amountOut: string;
  amountOutFormatted: string;
  amountOutUsd?: string;
  minAmountOut?: string;
  deadline?: string;
  timeWhenInactive?: string;
  timeEstimate?: number;
};

export type OneClickQuoteResponse = {
  correlationId?: string;
  timestamp?: string;
  signature?: string;
  quoteRequest: Record<string, unknown>;
  quote: OneClickQuote;
};

export type OneClickStatusResponse = {
  correlationId: string;
  status: OneClickStatus;
  updatedAt: string;
  quoteResponse: OneClickQuoteResponse;
  swapDetails: {
    intentHashes?: string[];
    nearTxHashes?: string[];
    amountIn?: string;
    amountOut?: string;
    originChainTxHashes?: { hash: string; explorerUrl?: string }[];
    destinationChainTxHashes?: { hash: string; explorerUrl?: string }[];
    refundedAmount?: string;
  };
};

export type ZecToBscQuoteParams = {
  /** Jaunt vault address on BNB Smart Chain that must receive exactly `amountOut`. */
  vault: Address;
  /** Amount the vault must receive, in the destination token's smallest unit (BSC-USD has 18 decimals). */
  amountOut: bigint;
  /** Where 1Click refunds a failed swap: use a fresh Zcash unified (u1...) address. */
  refundTo: string;
  /** Quote validity; 1Click refunds after this if the deposit never completes. */
  deadline: Date;
  /** Basis points of slippage allowed on the ZEC input. */
  slippageBps?: number;
  destinationAsset?: string;
  dry?: boolean;
};

/** Builds the 1Click quote body for an EXACT_OUTPUT swap from native ZEC to a Jaunt vault on BSC. */
export function zecToBscQuoteBody(p: ZecToBscQuoteParams): Record<string, unknown> {
  return {
    dry: p.dry ?? false,
    swapType: "EXACT_OUTPUT",
    slippageTolerance: p.slippageBps ?? 100,
    originAsset: ONE_CLICK_ASSETS.ZEC,
    depositType: "ORIGIN_CHAIN",
    destinationAsset: p.destinationAsset ?? ONE_CLICK_ASSETS.BSC_USDT,
    amount: p.amountOut.toString(),
    refundTo: p.refundTo,
    refundType: "ORIGIN_CHAIN",
    recipient: p.vault,
    recipientType: "DESTINATION_CHAIN",
    deadline: p.deadline.toISOString(),
  };
}

/** Builds the 1Click quote body that turns reclaimed BSC-USD back into ZEC. */
export function bscToZecQuoteBody(p: {
  /** BSC-USD the reclaim will send, in its smallest unit. */
  amountIn: bigint;
  /** Zcash address that receives the ZEC. */
  zcashAddress: string;
  /** BNB Chain address that gets the BSC-USD back if the swap fails: the payer's hold vault. */
  refundTo: Address;
  deadline: Date;
  slippageBps?: number;
  dry?: boolean;
}): Record<string, unknown> {
  return {
    dry: p.dry ?? false,
    swapType: "EXACT_INPUT",
    slippageTolerance: p.slippageBps ?? 100,
    originAsset: ONE_CLICK_ASSETS.BSC_USDT,
    depositType: "ORIGIN_CHAIN",
    destinationAsset: ONE_CLICK_ASSETS.ZEC,
    amount: p.amountIn.toString(),
    refundTo: p.refundTo,
    refundType: "ORIGIN_CHAIN",
    recipient: p.zcashAddress,
    recipientType: "DESTINATION_CHAIN",
    deadline: p.deadline.toISOString(),
  };
}

export class OneClickClient {
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly fetchImpl: typeof fetch;

  constructor(opts: { baseUrl?: string; apiKey?: string; fetchImpl?: typeof fetch } = {}) {
    this.baseUrl = opts.baseUrl ?? ONE_CLICK_URL;
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "content-type": "application/json" };
    if (this.apiKey) h.authorization = `Bearer ${this.apiKey}`;
    return h;
  }

  private async json<T>(res: Response): Promise<T> {
    const body = await res.text();
    if (!res.ok) throw new Error(`1Click ${res.status}: ${body.slice(0, 300)}`);
    return JSON.parse(body) as T;
  }

  async quote(body: Record<string, unknown>): Promise<OneClickQuoteResponse> {
    const res = await this.fetchImpl(`${this.baseUrl}/v0/quote`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    return this.json<OneClickQuoteResponse>(res);
  }

  async status(depositAddress: string, depositMemo?: string): Promise<OneClickStatusResponse> {
    const q = new URLSearchParams({ depositAddress });
    if (depositMemo) q.set("depositMemo", depositMemo);
    const res = await this.fetchImpl(`${this.baseUrl}/v0/status?${q}`, { headers: this.headers() });
    return this.json<OneClickStatusResponse>(res);
  }

  /** Optional: tells 1Click the origin tx hash so it can process the deposit sooner. */
  async submitDeposit(depositAddress: string, txHash: string): Promise<unknown> {
    const res = await this.fetchImpl(`${this.baseUrl}/v0/deposit/submit`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ depositAddress, txHash }),
    });
    return this.json<unknown>(res);
  }
}
