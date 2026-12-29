#!/usr/bin/env bash
# Build the browser bridge WASM: wasm-pack when installed, else cargo + wasm-bindgen.
set -euo pipefail
cd "$(dirname "$0")"

if [[ "${1:-}" == "--dev" ]]; then
  mode="--dev"
  cargo_mode=()
  artifact="debug"
else
  mode="--release"
  cargo_mode=(--release)
  artifact="release"
fi

if command -v wasm-pack >/dev/null 2>&1; then
  exec wasm-pack build --target web "$mode" --out-dir pkg --out-name bridge
fi

cargo build "${cargo_mode[@]}" --target wasm32-unknown-unknown -p better-river-bridge
wasm-bindgen --target web --out-dir pkg --out-name bridge \
  "../../target/wasm32-unknown-unknown/$artifact/better_river_bridge.wasm"
