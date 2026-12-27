import type { Address } from "viem";

export const BSC_CHAIN_ID = 56n;
export const BSC_TESTNET_CHAIN_ID = 97n;

/** Binance-Peg BSC-USD (USDT) on BNB Smart Chain mainnet. 18 decimals; no blacklist or pause functions. */
export const BSC_USD: Address = "0x55d398326f99059fF775485246999027B3197955";

/** NEAR Intents 1Click asset ids (from GET https://1click.chaindefuser.com/v0/tokens). */
export const ONE_CLICK_ASSETS = {
  ZEC: "nep141:zec.omft.near",
  BSC_USDT: "nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near",
  BSC_USDC: "nep141:bnb-0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.omdep.near",
  BSC_BNB: "nep141:bnb.omdep.near",
} as const;

export const ZEC_DECIMALS = 8;

/** Default executor tip: 0.02 USDT (18 decimals). A fork run measured ~317k gas for deploy + invoice payment. */
export const DEFAULT_MAX_TIP = 20_000_000_000_000_000n;

/** How long after an invoice's due date the payer alone can move stuck money: 90 days. Then it can go to the merchant. */
export const FALLBACK_DELAY_SECONDS = 90n * 24n * 60n * 60n;

/** Where LinkBook is deployed, by chain id: invoices created with no transaction. */
export const LINK_BOOKS: Record<number, Address | undefined> = {
  56: "0xce114BAcAe2C1A71A12ef14AcDF9d79B30d9271D",
  97: "0x44FAdB680A6f5FA735dEdC0e702DB7eebD0e4FEE",
};
