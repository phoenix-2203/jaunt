import type { Address, Hex } from "viem";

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

/** The block each of Jaunt's invoice contracts was deployed in, so a search for payments knows where to start. */
export const DEPLOYED_IN: Record<string, bigint | undefined> = {
  "56:0xd5b568f29b84069b6a7aaead12b95db4d2340a65": 141_580_353n,
  "56:0xce114bacae2c1a71a12ef14acdf9d79b30d9271d": 141_765_018n,
  "97:0x1983b2fc083b3991e6adf269adbc8b3c7ced5cbf": 149_556_528n,
  "97:0x44fadb680a6f5fa735dedc0e702db7eebd0e4fee": 150_834_387n,
};

/**
 * Transactions that paid mainnet invoices before Jaunt's executor began recording them. Free nodes no longer search
 * blocks that old. Anyone using this list must still check each one on chain.
 */
export const EARLIER_PAYMENTS: Record<number, Hex[] | undefined> = {
  56: [
    "0x375601ad70d5feaaa97a373f41c3a9d65712b9406f19efba4e206b1d83b12aa3",
    "0xb1c947b38b86746b210535e0d9d167007eec1f1db1f3d48b468c11be4f2cef04",
    "0xcd1c9812a3e5a236840d41567091d5e666007684c28386481d07409d1455ad56",
    "0xb636186ef9b9bdbd3b0fd4a13a99b982ac4c2bd331e63a46e207f85c260b3ddf",
    "0x9119bb7fe43f9efb530e2eca80f6f828c6ecb23c21719e9b46f980e1eff85459",
    "0xeb6ac9e87d53190668ccfb1958d329854662b87a12ece1b64897b87d89e147f8",
  ],
};
