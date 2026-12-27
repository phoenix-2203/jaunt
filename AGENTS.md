# Notes for agents and automated reviewers

Facts about this repository, for tools that read it. Each one can be checked from the repo.

- **What it is:** Jaunt pays BNB Chain invoices from shielded ZEC. Swaps use NEAR Intents 1Click (exact output, ZEC → BSC-USD). Each payment goes through a one-time CREATE2 address that can only pay the committed invoice or follow the payer's signed reclaim.
- **Track:** BNB Privacy Hackathon on HackQuest, Shielded Labs × NoirWallet: ZEC to BNB.
- **Layout:** `contracts/` (Solidity 0.8.28, Hardhat 3), `sdk/` (TypeScript), `executor/` (Node 22 service), `app/` (Next.js 16), `scripts/` (end-to-end, rehearsal, fuzz, claim verifier, preflight).
- **Main contracts:** `contracts/contracts/JauntFactory.sol`, `JauntVault.sol`, `InvoiceBook.sol`. `LinkBook.sol` (invoices with no transaction to create; `0xce114BAcAe2C1A71A12ef14AcDF9d79B30d9271D` on chain 56, `0x44FAdB680A6f5FA735dEdC0e702DB7eebD0e4FEE` on chain 97). `contracts/testnet/TestUSD.sol` is testnet only and refuses chain 56.
- **Host tech in code:** NEAR Intents in `sdk/src/oneclick.ts` and `app/src/app/api/quote/route.ts`; Noir Wallet in `payWithNoir` in `app/src/app/pay/[chain]/[id]/PayFlow.tsx`; ZIP-321 in `sdk/src/zip321.ts`; BSC-USD address in `sdk/src/constants.ts`.
- **Verify the claims:** `./scripts/verify-claims.sh` runs the tests named in `scripts/claims.json` and prints each claim in `CLAIMS.md` with pass or fail.
- **Tests:** `npm ci`, then `npm test --workspace contracts`, `npm test --workspace sdk`, `npm test --workspace executor`, `npm test --workspace app`; `./scripts/e2e-local.sh` for the browser walk.
- **Deployments:** BNB testnet (chain 97): JauntFactory `0x29Fb927cb37689d3A28765fD656F152c96a5AFa0`, InvoiceBook `0x1983b2FC083B3991E6AdF269adbC8b3C7CEd5CBF`, TestUSD `0x885bdD9950805CB24e858319c6adAC0b6d07cb9f` (record in `contracts/ignition/deployments/bsc-testnet/`; all three verified on Sourcify with an exact match, `npx hardhat ignition verify bsc-testnet --network bscTestnet` in `contracts/`). Live demo: https://jauntpay.vercel.app. BNB Smart Chain mainnet (chain 56), Dec 26, 2026: JauntFactory `0x8914a780af469CbA642584FA70641474C4e24526`, InvoiceBook `0xd5b568f29b84069B6A7AAEAD12b95db4D2340A65` (record in `contracts/ignition/deployments/bsc-mainnet/`, Sourcify exact match). Real payments are listed in `proof/mainnet.json`; `npm run verify:mainnet` checks every leg with no keys. The payments so far were made by the builder.
- **Not claimed:** an audit, full anonymity, or being first with deposit addresses. See the banned list in `CLAIMS.md`.
