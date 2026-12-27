import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

/** Invoices created with no transaction. No owner, no constructor arguments; the factory is unchanged. */
export default buildModule("LinkBook", (m) => ({ linkBook: m.contract("LinkBook") }));
