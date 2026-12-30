import type { NextConfig } from "next";
import { rpcNodes } from "./src/lib/rpc";

// 'wasm-unsafe-eval' lets the page run its own bundled module that makes one-time Zcash addresses; it doesn't allow eval.
// The browser only talks to this app and the BNB Chain nodes it reads from. Nothing else may load or connect.
const rpc = [...rpcNodes(56, process.env.NEXT_PUBLIC_BSC_RPC_URL), ...rpcNodes(97, process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL)].map((u) => new URL(u).origin);
const dev = process.env.NODE_ENV !== "production";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src 'self' ${rpc.join(" ")}${dev ? " ws:" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const config: NextConfig = {
  transpilePackages: ["@jaunt/sdk"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
