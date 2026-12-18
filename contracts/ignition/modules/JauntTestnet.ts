import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";
import JauntModule from "./Jaunt.ts";

/** BNB testnet: the same contracts plus a valueless test stablecoin for the judge simulator. */
export default buildModule("JauntTestnet", (m) => {
  const { factory, invoiceBook } = m.useModule(JauntModule);
  const testUsd = m.contract("TestUSD");
  return { factory, invoiceBook, testUsd };
});
