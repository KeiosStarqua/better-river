# apps (native apps workspace)

## Purpose

Native River applications: `river-app/` (desktop chat app UI on Rune) and `desktop/` (desktop harness: tray, window placement, autostart, installer, updater, release). This is a **separate Cargo workspace** with its own `Cargo.lock` (edition 2024, resolver 3), deliberately isolated from the root workspace and lockfile so native UI dependencies cannot re-key the WASM.

## Ownership

- `river-app/` — app UI, node connection, rooms, notifications, self-install, update; file-includes `ui/assets/river_logo.svg`, `ui/public/contracts/*.wasm`, `ui/src/short_handle.rs`, `ui/src/util/share_link.rs`.
- `desktop/` — desktop integration, packaging, update authority, release verification (`desktop/README.md`).

## Local Contracts

- Read `.claude/rules/native-apps.md` for settings, avatar colours, Windows self-install, log file, room reads/writes, update key.
- Release: `.claude/rules/desktop-release.md`; push a `river-desktop-v<version>` tag.
- Never add these crates to the root workspace or depend on `apps/` from root crates.
- Rune is pinned to one git rev across `apps/Cargo.toml` deps and `[patch.crates-io]`; every bump changes all eleven revs together (guarded by `rune_revs_agree_in_apps_cargo_toml` in `river-app/src/lib.rs`).
- Client-only `river-core` features used here must never be enabled for contract/delegate builds.

## Work Guidance

- Build/test from `apps/` directory so the apps lockfile is used; `cargo make` at root does not build this workspace.
- `apps.yml` CI runs when `common/**`, `ui/assets/river_logo.svg`, the committed WASMs, `ui/src/short_handle.rs`, or `ui/src/util/share_link.rs` change; changes there can break the apps.

## Verification

- `cd apps && cargo clippy --all-targets --locked -- -D warnings`
- `cd apps && cargo test --locked`

## Child DOX Index

- `apps/river-app/AGENTS.md` — native chat app UI crate.
- `apps/desktop/AGENTS.md` — desktop harness, installer and release crate.
