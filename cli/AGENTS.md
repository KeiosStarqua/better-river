# cli (riverctl)

## Purpose

`riverctl` command-line client for River: rooms, messages, DMs, invitations, members, deputies, identity, private rooms, and debug commands. Uses `river-core` and the Freenet node API.

## Ownership

`src/main.rs`, `src/lib.rs`, commands under `src/commands/`, storage/output/api helpers, WASM copies in `cli/contracts/`, tests in `cli/tests/`.

## Local Contracts

- Read `.claude/rules/private-rooms.md` for CLI parity surface on private-room commands and `.claude/rules/delegate-migration.md` for WASM changes.
- Lints disallow specific methods: CI runs clippy with `-A clippy::all -D clippy::disallowed_methods` (see `cli/clippy.toml`).
- Never rebuild/sync WASM in Better River (root User Preferences); `cli/contracts/` WASMs are committed and checked by `check-cli-wasm.yml`.
- Riverctl release: bump `cli/Cargo.toml`, merge, push `riverctl-v<version>` tag; `release-riverctl.yml` publishes. Never wire UI publishing into that workflow.

## Work Guidance

- `cli/README.md` documents user-facing commands; keep it updated for new/changed commands.
- Historical notes in `cli/FOR_CLAUDE.md` and `cli/REPRODUCE_FREENET_BUG.md` are background, not contracts.

## Verification

- `cargo test -p riverctl --lib`
- `cargo clippy -p riverctl --all-targets --locked -- -A clippy::all -D clippy::disallowed_methods`
- `cargo test -p riverctl` for integration tests under `cli/tests/`.

## Child DOX Index

None.
