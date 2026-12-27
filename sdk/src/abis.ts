import { LINK_TERMS_TUPLE } from "./link.ts";

/** Minimal ABI for InvoiceBook, shared by the app and scripts. */
export const invoiceBookAbi = [
  {
    type: "function",
    name: "create",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "payee", type: "address" },
      { name: "expiry", type: "uint64" },
      { name: "memo", type: "bytes32" },
    ],
    outputs: [{ name: "id", type: "uint256" }],
  },
  {
    type: "function",
    name: "invoice",
    stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "token", type: "address" },
          { name: "payee", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "expiry", type: "uint64" },
          { name: "paid", type: "bool" },
          { name: "memo", type: "bytes32" },
          { name: "receipt", type: "bytes32" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "pay",
    stateMutability: "nonpayable",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "receipt", type: "bytes32" },
    ],
    outputs: [],
  },
  { type: "function", name: "count", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "verifyReceipt",
    stateMutability: "view",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "challenge", type: "bytes32" },
      { name: "sig", type: "bytes" },
    ],
    outputs: [{ type: "bool" }],
  },
  {
    type: "event",
    name: "InvoiceCreated",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "payee", type: "address", indexed: true },
      { name: "token", type: "address", indexed: false },
      { name: "amount", type: "uint256", indexed: false },
      { name: "expiry", type: "uint64", indexed: false },
      { name: "memo", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "InvoicePaid",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "receipt", type: "bytes32", indexed: false },
    ],
  },
] as const;

/** LinkBook: invoices that go on chain only when they are paid. `verifyReceipt` has InvoiceBook's shape. */
export const linkBookAbi = [
  { type: "function", name: "pay", stateMutability: "nonpayable", inputs: [{ name: "t", ...LINK_TERMS_TUPLE }, { name: "receipt", type: "bytes32" }], outputs: [{ name: "id", type: "uint256" }] },
  { type: "function", name: "idOf", stateMutability: "view", inputs: [{ name: "t", ...LINK_TERMS_TUPLE }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "receiptOf", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "paidCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "verifyReceipt",
    stateMutability: "view",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "challenge", type: "bytes32" },
      { name: "sig", type: "bytes" },
    ],
    outputs: [{ type: "bool" }],
  },
  {
    type: "event",
    name: "InvoicePaid",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "payee", type: "address", indexed: true },
      { name: "token", type: "address", indexed: false },
      { name: "amount", type: "uint256", indexed: false },
      { name: "expiry", type: "uint64", indexed: false },
      { name: "memo", type: "bytes32", indexed: false },
      { name: "receipt", type: "bytes32", indexed: false },
    ],
  },
] as const;

/** InvoicePaid as each book writes it. */
export const linkPaidEvent = linkBookAbi[5];
export const storedPaidEvent = { type: "event", name: "InvoicePaid", inputs: [{ name: "id", type: "uint256", indexed: true }, { name: "receipt", type: "bytes32", indexed: false }] } as const;

/** Read-only and event ABI for JauntFactory used by trackers. */
export const jauntFactoryViewAbi = [
  { type: "function", name: "closed", stateMutability: "view", inputs: [{ name: "vault", type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "vaultCodeHash", stateMutability: "view", inputs: [], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "reclaimNonce", stateMutability: "view", inputs: [{ name: "vault", type: "address" }], outputs: [{ type: "uint256" }] },
  {
    type: "event",
    name: "Executed",
    inputs: [
      { name: "vault", type: "address", indexed: true },
      { name: "actionHash", type: "bytes32", indexed: true },
      { name: "target", type: "address", indexed: true },
      { name: "ref", type: "bytes32", indexed: false },
      { name: "amount", type: "uint256", indexed: false },
      { name: "tip", type: "uint256", indexed: false },
      { name: "caller", type: "address", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Reclaimed",
    inputs: [
      { name: "vault", type: "address", indexed: true },
      { name: "actionHash", type: "bytes32", indexed: true },
      { name: "nonce", type: "uint256", indexed: false },
      { name: "nextActionHash", type: "bytes32", indexed: false },
      { name: "tip", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "FallbackCredit",
    inputs: [
      { name: "vault", type: "address", indexed: true },
      { name: "actionHash", type: "bytes32", indexed: true },
      { name: "ref", type: "bytes32", indexed: false },
      { name: "fallbackTo", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
] as const;
