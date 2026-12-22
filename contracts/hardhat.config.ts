import { configVariable, defineConfig } from "hardhat/config";
import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin],
  solidity: {
    profiles: {
      default: { version: "0.8.28" },
      production: {
        version: "0.8.28",
        settings: { optimizer: { enabled: true, runs: 200 } },
      },
    },
  },
  test: {
    solidity: { fuzz: { runs: 512 } },
  },
  networks: {
    bsc: {
      type: "http",
      chainType: "l1",
      chainId: 56,
      url: configVariable("BSC_RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
    bscTestnet: {
      type: "http",
      chainType: "l1",
      chainId: 97,
      url: configVariable("BSC_TESTNET_RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
  verify: {
    // Etherscan needs an API key; Sourcify needs none and BscScan reads Sourcify matches.
    etherscan: { enabled: process.env.ETHERSCAN_API_KEY !== undefined, apiKey: configVariable("ETHERSCAN_API_KEY") },
    sourcify: { enabled: true },
    blockscout: { enabled: false },
  },
});
