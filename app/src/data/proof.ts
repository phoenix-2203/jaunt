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

export const RUNS: ProofRun[] = [];

export const TESTS = {
  solidity: 48,
  invariants: 5,
  node: 13,
  sdk: 9,
  fuzzRuns: 512,
  axeChecks: 870,
  command: "npm test --workspace contracts && npm test --workspace sdk",
  e2e: "./scripts/e2e-local.sh",
  rehearsal: "./scripts/e2e-rehearsal.sh",
};
