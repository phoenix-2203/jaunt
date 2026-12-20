# Notes for agents and automated reviewers

Facts about this repository, for tools that read it. Each one can be checked from the repo.

- **What it is:** Jaunt pays BNB Chain invoices from shielded ZEC. Swaps use NEAR Intents 1Click (exact output, ZEC → BSC-USD). Each payment goes through a one-time CREATE2 address that can only pay the committed invoice or follow the payer's signed reclaim.
- **Track:** BNB Privacy Hackathon on HackQuest, Shielded Labs × NoirWallet: ZEC to BNB.
- **Layout:** `contracts/` (Solidity 0.8.28, Hardhat 3), `sdk/` (TypeScript), `executor/` (Node 22 service), `app/` (Next.js 16), `scripts/` (end-to-end, rehearsal, fuzz, claim verifier, preflight).
- **Main contracts:** `contracts/contracts/JauntFactory.sol`, `JauntVault.sol`, `InvoiceBook.sol`. `contracts/testnet/TestUSD.sol` is testnet only and refuses chain 56.
- **Host tech in code:** NEAR Intents in `sdk/src/oneclick.ts` and `app/src/app/api/quote/route.ts`; Noir Wallet in `payWithNoir` in `app/src/app/pay/[chain]/[id]/PayFlow.tsx`; ZIP-321 in `sdk/src/zip321.ts`; BSC-USD address in `sdk/src/constants.ts`.
- **Verify the claims:** `./scripts/verify-claims.sh` runs the tests named in `scripts/claims.json` and prints each claim in `CLAIMS.md` with pass or fail.
- **Tests:** `npm ci`, then `npm test --workspace contracts`, `npm test --workspace sdk`, `npm test --workspace executor`; `./scripts/e2e-local.sh` for the browser walk.
- **Deployments:** none yet. Addresses and real transaction hashes will be added to `README.md` and `app/src/data/proof.ts` only after they exist.
- **Not claimed:** an audit, full anonymity, or being first with deposit addresses. See the banned list in `CLAIMS.md`.
