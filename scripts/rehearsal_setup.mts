// Mainnet rehearsal setup: on a local chain that reports chain id 56, put a test token at the real
// BSC-USD address and create one invoice priced in it. Prints JSON for the browser walk.
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseUnits, parseEventLogs, type Address, type Hex } from "viem";
import { bsc } from "viem/chains";
import { BSC_USD, invoiceBookAbi } from "@jaunt/sdk";

const rpc = process.env.RPC_URL ?? "http://127.0.0.1:8546";
const book = process.env.BOOK as Address;
const transport = http(rpc);
const pc = createPublicClient({ chain: bsc, transport });
const [account] = (await pc.request({ method: "eth_accounts" } as never)) as Address[];
const wc = createWalletClient({ chain: bsc, transport, account });

const art = JSON.parse(readFileSync(new URL("../contracts/artifacts/contracts/testnet/TestUSD.sol/TestUSD.json", import.meta.url), "utf8"));
await pc.request({ method: "hardhat_setCode", params: [BSC_USD, art.deployedBytecode as Hex] } as never);

const now = (await pc.getBlock()).timestamp;
const hash = await wc.writeContract({ address: book, abi: invoiceBookAbi, functionName: "create", args: [BSC_USD, parseUnits("25", 18), account, now + 3n * 86_400n, `0x${"00".repeat(32)}`] });
const receipt = await pc.waitForTransactionReceipt({ hash });
const [ev] = parseEventLogs({ abi: invoiceBookAbi, eventName: "InvoiceCreated", logs: receipt.logs });
// A second invoice priced in some other token, which the pay page must refuse.
const h2 = await wc.writeContract({ address: book, abi: invoiceBookAbi, functionName: "create", args: [book, 5n, account, now + 86_400n, `0x${"00".repeat(32)}`] });
await pc.waitForTransactionReceipt({ hash: h2 });
console.log(JSON.stringify({ invoiceId: ev.args.id.toString(), wrongTokenId: (ev.args.id + 1n).toString(), payee: account }));
