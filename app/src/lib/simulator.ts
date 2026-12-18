import "server-only";
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CHAINS } from "./chains";

/**
 * BNB testnet only. A server key that stands in for the NEAR Intents solver in the judge simulator:
 * it mints valueless TestUSD to a vault, exactly as the solver would deliver BSC-USD on mainnet.
 */
export function simulatorWallet() {
  const pk = process.env.SIMULATOR_PRIVATE_KEY;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) return undefined;
  const c = CHAINS[97];
  return createWalletClient({ chain: c.chain, transport: http(c.rpcUrl), account: privateKeyToAccount(pk as Hex) });
}
