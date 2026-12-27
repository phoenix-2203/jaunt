/**
 * Real transactions behind Jaunt's claims. Add each mainnet run here with its hashes;
 * the proof page links every one to the explorer. Never add a transaction you didn't check.
 */
export type ProofRun = {
  label: string;
  date: string;
  chainId: 56 | 97;
  zecTx?: string;
  depositTx?: string;
  executeTx: string;
  invoiceId: string;
  note?: string;
};

/** A duplicate payment taken back as ZEC on mainnet. Checked by npm run verify:mainnet. */
export const RESCUE = {
  invoiceId: "4",
  date: "2026-12-26",
  firstZec: "59a59a9220523a20ab16b50a6c8a308aa517e3c51f3c8d78cb625081b4e60494",
  firstPaid: "0xb636186ef9b9bdbd3b0fd4a13a99b982ac4c2bd331e63a46e207f85c260b3ddf",
  secondZec: "6d187efeae71f4c8182a52c1a5f35dd4985282d24629a9f62064bf6ce4f8e4fe",
  secondLanded: "0xc7cfe0dc69414abbff45160998a1d99f35daa64e01341ca17ae79ca5fc5aea20",
  reclaim: "0x5b7c4e876c5720878b5d9bc16884ce855791bbfa4b3613ca5fcd265fae7e4d33",
  backZec: "0b2c2c4b8406a70ac2ba6b2ddf07967aca24d54e7d632cc7dce186f52c3e987f",
};

/** Payments that went wrong on BNB testnet, run on Dec 26, 2026 by scripts/testnet-mistakes.mts through the live executor and relay. */
export const MISTAKES = [
  {
    what: "Too little",
    text: "10 tUSDT arrived for a 25 tUSDT invoice. It wasn't paid, and 9.98 came back.",
    invoiceId: "13",
    arrived: "0x5bed396c67c7fdef7ba8bdc18dab1d6612e6fd7a3d16e20bc32ca4d237508322",
    back: "0xd24cdf2fa7b37431c9b5c7cbc206054f6868fd49bfcfb81c7e706b2d89341e5f",
  },
  {
    what: "Too much",
    text: "30 tUSDT arrived for a 25 tUSDT invoice. The merchant got exactly 25, and 4.96 came back.",
    invoiceId: "14",
    arrived: "0x397c05f2e1b1b9ce54087bc34dfbc6ce0751b090198002baaa25e9cfee3c703c",
    back: "0x3785b18c47ff663f9a5af2208d9e0d67682bef9191280a5983a752dd9180625e",
  },
  {
    what: "Too late",
    text: "25.02 tUSDT arrived after the due date. The invoice stayed unpaid, and 25.00 came back.",
    invoiceId: "15",
    arrived: "0xeb8ae78ea9c9699e07a5e76c761f1c1b16f0b32e3dabfa556befac7af52a17ea",
    back: "0x1907c77216db2fb89b37875905a933ddfd7d71e3ce4a954cadd9d885cb41c56b",
  },
];

/** The first real payment through LinkBook. */
export const LINK_PAYMENT = { name: "#Z8UM-GTKB", date: "2026-12-27", tx: "0xeb6ac9e87d53190668ccfb1958d329854662b87a12ece1b64897b87d89e147f8" };

export const RUNS: ProofRun[] = [
  {
    label: "An invoice made with no transaction, paid with real money for the first time: 2.10 USDT, through a confidential swap",
    date: "2026-12-27",
    chainId: 56,
    zecTx: "cfe977b3ba8682943522dc00464a79c941ac7c08fdf484671f78ae6bc1b03a5f",
    depositTx: "0x35ac77dcbff6a92b1e38da533ce4b69f0ca48b2a3feb5469c3cb79ee3be58e89",
    executeTx: "0xeb6ac9e87d53190668ccfb1958d329854662b87a12ece1b64897b87d89e147f8",
    invoiceId: "Z8UM-GTKB",
    note: "Paid by the builder. A bot copied the executor's transaction for the 0.02 tip; the merchant still got exactly 2.10 USDT. The payment itself put the invoice on chain.",
  },
  {
    label: "A confidential swap paid this 1.50 USDT invoice: looking up its deposit address at NEAR Intents finds nothing",
    date: "2026-12-27",
    chainId: 56,
    zecTx: "5776d92ef17406cd86a394b9c2f596577526c19363ce14b2e3c260e64460a7ae",
    depositTx: "0x781e411aa7790f19c6f1fd4d10c8856b4ded76914010d9343689821d0b47e8cb",
    executeTx: "0x9119bb7fe43f9efb530e2eca80f6f828c6ecb23c21719e9b46f980e1eff85459",
    invoiceId: "3",
    note: "Paid by the builder with Noir. The ZEC deposit and the USDT payout are still public, a minute apart and close in value, so someone could guess they match.",
  },
  {
    label: "The first of two payments for the same 1.50 USDT invoice settled it. The second was taken back: see above",
    date: "2026-12-26",
    chainId: 56,
    zecTx: "59a59a9220523a20ab16b50a6c8a308aa517e3c51f3c8d78cb625081b4e60494",
    depositTx: "0x236377c0413f451d5b3e899aa79ca0bf91b31322c8f70c29c9869e71f7ea1fa9",
    executeTx: "0xb636186ef9b9bdbd3b0fd4a13a99b982ac4c2bd331e63a46e207f85c260b3ddf",
    invoiceId: "4",
    note: "Both payments were made by the builder, from two browser profiles.",
  },
  {
    label: "Shielded ZEC sent by hand to the quoted address paid a 2 USDT invoice",
    date: "2026-12-26",
    chainId: 56,
    zecTx: "6c162c38d677453e4c2445c34aae9eafef988e01562b81b81f7b94822d52eaaa",
    depositTx: "0x4214ff2cd68e627763d6005b3b70fae448eea2a5f74c80b1517aaf76422a8e88",
    executeTx: "0xcd1c9812a3e5a236840d41567091d5e666007684c28386481d07409d1455ad56",
    invoiceId: "2",
    note: "Paid by the builder. This is the path for any Zcash wallet, without the one-click button.",
  },
  {
    label: "A bot settled this one: it copied the executor's transaction for the 0.02 tip, and the merchant still got exactly 2 USDT",
    date: "2026-12-26",
    chainId: 56,
    zecTx: "2e8974a236cf8159bb785cf17cfe81b41580bf68fd1bfe658b7cd56678736817",
    depositTx: "0x52b5d677cec0cb19b1fffea097727c32ac444b6b5b0afb8421b73d5259182a8c",
    executeTx: "0xb1c947b38b86746b210535e0d9d167007eec1f1db1f3d48b468c11be4f2cef04",
    invoiceId: "1",
    note: "Paid by the builder with Noir; settled by a front-running bot nobody invited. The one-time address could only pay this invoice, whoever ran it.",
  },
  {
    label: "First real payment: 0.00257505 shielded ZEC from Noir Wallet paid a 2 USDT invoice",
    date: "2026-12-26",
    chainId: 56,
    zecTx: "d81ed3336c4128c852092f1f28c880a455ffce492e18034faa5a339b9d63a2b6",
    depositTx: "0xf4b9e9721f4131832ca8212e47e9fc7c07e81c9b1442ecf7d0af702c87f77d74",
    executeTx: "0x375601ad70d5feaaa97a373f41c3a9d65712b9406f19efba4e206b1d83b12aa3",
    invoiceId: "0",
    note: "Paid by the builder, to the builder's own merchant address. The Zcash transaction has no transparent inputs, so the ZEC came from the shielded pool. The invoice was settled about two and a half minutes after it.",
  },
  {
    label: "Testnet run: 25 tUSDT invoice paid by the executor, then a second payer took back 6.98 tUSDT through the relay",
    date: "2026-12-20",
    chainId: 97,
    depositTx: "0x0fc79c2993a677107f5a443219d7608da3cb1ab930bb832711e738b4ca2e5eef",
    executeTx: "0x0181d233003b4f05f049c9435945d61a536ffef70c4012b4b9a1afa5f175f9f4",
    invoiceId: "0",
    note: "The simulator stands in for NEAR Intents and delivers valueless test USDT. Created 0xce77881c…; take-back 0x9dac5bae…. Rerun with scripts/testnet-smoke.mts.",
  },
];

/** From the Zcash transaction to the invoice being paid, for the six mainnet payments: 153, 83, 136, 204, 84 and 85 seconds. */
export const MEASURED = { payments: 6, fastestSeconds: 83, slowestSeconds: 204 };

export const TESTS = {
  solidity: 58,
  invariants: 5,
  node: 33,
  sdk: 21,
  app: 9,
  fuzzRuns: 512,
  axeChecks: 2500,
  command: "npm test --workspace contracts && npm test --workspace sdk",
  e2e: "./scripts/e2e-local.sh",
  rehearsal: "./scripts/e2e-rehearsal.sh",
  verifyMainnet: "npm run verify:mainnet",
};
