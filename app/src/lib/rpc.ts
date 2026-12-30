/**
 * The free nodes this app reads BNB Chain through, best first. One of them alone isn't enough: a public node can start
 * refusing browsers at any moment. A node named in the environment replaces the first one; a local chain is used alone.
 */
const NODES = {
  56: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org", "https://bsc.drpc.org"],
  97: ["https://bsc-testnet-rpc.publicnode.com", "https://bsc-testnet.bnbchain.org", "https://bsc-testnet.drpc.org"],
};

export function rpcNodes(id: 56 | 97, own?: string): string[] {
  if (own?.startsWith("http://")) return [own];
  return own ? [own, ...NODES[id].filter((u) => u !== own)] : NODES[id];
}
