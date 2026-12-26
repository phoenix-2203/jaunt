import {
  encodeAbiParameters,
  encodeFunctionData,
  getContractAddress,
  hashMessage,
  keccak256,
  stringToHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";

/** Mirrors `JauntFactory.Action`. Field order matters: it is hashed with abi.encode. */
export type Action = {
  token: Address;
  amount: bigint;
  maxTip: bigint;
  target: Address;
  data: Hex;
  ref: Hex;
  fallbackTo: Address;
  expiry: bigint;
};

const ACTION_TUPLE = {
  type: "tuple",
  components: [
    { name: "token", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "maxTip", type: "uint256" },
    { name: "target", type: "address" },
    { name: "data", type: "bytes" },
    { name: "ref", type: "bytes32" },
    { name: "fallbackTo", type: "address" },
    { name: "expiry", type: "uint64" },
  ],
} as const;

/** keccak256(abi.encode(action)), as `JauntFactory.hashAction`. */
export function hashAction(a: Action): Hex {
  return keccak256(encodeAbiParameters([ACTION_TUPLE], [a]));
}

/** keccak256(abi.encode(actionHash, reclaimKey)), as `JauntFactory.vaultSalt`. */
export function vaultSalt(actionHash: Hex, reclaimKey: Address): Hex {
  return keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }], [actionHash, reclaimKey]));
}

/**
 * The address a payer funds for `action`, computed off-chain.
 * `vaultCodeHash` is `JauntFactory.vaultCodeHash()` for the deployed factory.
 */
export function predictVault(factory: Address, vaultCodeHash: Hex, action: Action, reclaimKey: Address): Address {
  return getContractAddress({
    opcode: "CREATE2",
    from: factory,
    salt: vaultSalt(hashAction(action), reclaimKey),
    bytecodeHash: vaultCodeHash,
  });
}

/** The 32-byte value a reclaim key signs with EIP-191 (`signMessage({ message: { raw } })`). */
export function reclaimInnerHash(
  chainId: bigint,
  factory: Address,
  vault: Address,
  nonce: bigint,
  nextActionHash: Hex,
): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "string" },
        { type: "uint256" },
        { type: "address" },
        { type: "address" },
        { type: "uint256" },
        { type: "bytes32" },
      ],
      ["JAUNT_RECLAIM_V1", chainId, factory, vault, nonce, nextActionHash],
    ),
  );
}

/** Full EIP-191 digest, as `JauntFactory.reclaimDigest`. */
export function reclaimDigest(
  chainId: bigint,
  factory: Address,
  vault: Address,
  nonce: bigint,
  nextActionHash: Hex,
): Hex {
  return hashMessage({ raw: reclaimInnerHash(chainId, factory, vault, nonce, nextActionHash) });
}

/** keccak256(abi.encode(id, receiptKey)), as `InvoiceBook.receiptFor`. */
export function receiptFor(invoiceId: bigint, receiptKey: Address): Hex {
  return keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }], [invoiceId, receiptKey]));
}

/** The 32-byte value a receipt key signs to prove payment of `invoiceId`. */
export function receiptProofInnerHash(chainId: bigint, book: Address, invoiceId: bigint, challenge: Hex): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "bytes32" }],
      ["JAUNT_RECEIPT_V1", chainId, book, invoiceId, challenge],
    ),
  );
}

const PAY_ABI = [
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
] as const;

const TRANSFER_ABI = [
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const;

/**
 * Low-level: use `invoicePayment`, which sets the fallback date and payee the same way everywhere.
 * Action that pays invoice `invoiceId` in `book` and stores the payer's receipt commitment.
 */
export function invoiceAction(p: {
  book: Address;
  invoiceId: bigint;
  token: Address;
  amount: bigint;
  maxTip: bigint;
  receiptKey: Address;
  fallbackTo: Address;
  expiry: bigint;
}): Action {
  const receipt = receiptFor(p.invoiceId, p.receiptKey);
  return {
    token: p.token,
    amount: p.amount,
    maxTip: p.maxTip,
    target: p.book,
    data: encodeFunctionData({ abi: PAY_ABI, functionName: "pay", args: [p.invoiceId, receipt] }),
    ref: receipt,
    fallbackTo: p.fallbackTo,
    expiry: p.expiry,
  };
}

/** Action that transfers `amount` to `to` and emits `ref` as a payment reference. */
export function transferAction(p: {
  token: Address;
  to: Address;
  amount: bigint;
  maxTip: bigint;
  ref: Hex;
  expiry: bigint;
}): Action {
  return {
    token: p.token,
    amount: p.amount,
    maxTip: p.maxTip,
    target: p.token,
    data: encodeFunctionData({ abi: TRANSFER_ABI, functionName: "transfer", args: [p.to, p.amount] }),
    ref: p.ref,
    fallbackTo: p.to,
    expiry: p.expiry,
  };
}

/**
 * An action that can never run. Its vault only ever moves on the payer's signed reclaim: `execute` always
 * reverts (expiry 0) and there is no fallback address, so nobody else can sweep it. Jaunt gives this
 * vault to 1Click as the place to return BSC-USD when a swap back to ZEC fails.
 */
export function holdAction(token: Address): Action {
  return {
    token,
    amount: 0n,
    maxTip: 0n,
    target: token,
    data: "0x",
    ref: keccak256(stringToHex("JAUNT_HOLD_V1")),
    fallbackTo: zeroAddress,
    expiry: 0n,
  };
}
