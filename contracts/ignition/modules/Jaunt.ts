import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

/** Deploys the Jaunt factory and the invoice book. Neither has an owner or constructor arguments. */
export default buildModule("Jaunt", (m) => {
  const factory = m.contract("JauntFactory");
  const invoiceBook = m.contract("InvoiceBook");
  return { factory, invoiceBook };
});
