# tools

## Purpose

Standalone developer helpers that are not part of the shipped app. Currently `wasm-cost-bench/` (WASM cost benchmarking).

## Ownership

Each tool owns its subdirectory and has its own crate/config; root `AGENTS.md` rules apply.

## Local Contracts

- Tools must not be depended on by shipped crates or alter committed WASM bytes.
- Do not add tools that duplicate `tk`/existing repo scripts.

## Work Guidance

- Keep each tool self-contained with a short usage note in its directory.

## Verification

- `cargo test` inside the tool crate (for `wasm-cost-bench`: `cargo test --manifest-path tools/wasm-cost-bench/Cargo.toml`).

## Child DOX Index

None.
