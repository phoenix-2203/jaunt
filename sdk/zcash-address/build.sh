#!/usr/bin/env bash
# Rebuilds ../src/zcash-address-wasm.ts from this crate. Needs Rust with the wasm32-unknown-unknown target.
set -euo pipefail
cd "$(dirname "$0")"
cargo test --release --locked
RUSTFLAGS="--remap-path-prefix=$HOME=/home --remap-path-prefix=$PWD=/src" cargo build --release --locked --lib --target wasm32-unknown-unknown
node - <<'JS'
const fs = require("fs");
const w = fs.readFileSync("target/wasm32-unknown-unknown/release/jaunt_zcash_address.wasm");
const m = new WebAssembly.Module(w);
if (WebAssembly.Module.imports(m).length) throw new Error("the module must not import anything");
const sha = require("crypto").createHash("sha256").update(w).digest("hex");
fs.writeFileSync("../src/zcash-address-wasm.ts",
  `// Built by zcash-address/build.sh from the orchard and zcash_address crates. ${w.length} bytes, sha256 ${sha}.\nexport const ZCASH_ADDRESS_WASM =\n  "${w.toString("base64")}";\n`);
console.log(w.length, "bytes", sha);
JS
