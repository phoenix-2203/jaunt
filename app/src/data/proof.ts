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

export const RUNS: ProofRun[] = [
  {
    label: "Testnet run: 25 tUSDT invoice paid by the executor, then a second payer reclaimed 6.98 tUSDT through the relay",
    date: "2026-12-20",
    chainId: 97,
    depositTx: "0x0fc79c2993a677107f5a443219d7608da3cb1ab930bb832711e738b4ca2e5eef",
    executeTx: "0x0181d233003b4f05f049c9435945d61a536ffef70c4012b4b9a1afa5f175f9f4",
    invoiceId: "0",
    note: "The simulator stands in for NEAR Intents and delivers valueless test USDT. Created 0xce77881c…; reclaim 0x9dac5bae…. Rerun with scripts/testnet-smoke.mts.",
  },
];

export const TESTS = {
  solidity: 48,
  invariants: 5,
  node: 14,
  sdk: 13,
  fuzzRuns: 512,
  axeChecks: 2176,
  command: "npm test --workspace contracts && npm test --workspace sdk",
  e2e: "./scripts/e2e-local.sh",
  rehearsal: "./scripts/e2e-rehearsal.sh",
  verifyMainnet: "npm run verify:mainnet",
};
