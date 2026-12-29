# apps/river-app

## Purpose

Native River chat application crate: node connection, rooms, discover, notifications, settings, self-install, updater, window state, and UI on Rune.

## Ownership

Sources in `src/` (`node.rs`, `rooms/`, `chat/`, `discover.rs`, `notify*.rs`, `setup.rs`, `update*.rs`, ...), examples in `examples/`, tests in `tests/`.

## Local Contracts

- Read `.claude/rules/native-apps.md`.
- `river-app` depends on `river-core` by path and file-includes UI assets/code; it must not enable contract/delegate-only features.

## Work Guidance

- Signed-time and update logic have dedicated modules; extend them rather than adding parallel paths.
- `cargo` commands run from `apps/` (separate workspace/lockfile).

## Verification

- `cd apps && cargo test -p river-app --locked`
- Source-scrape tests include `rune_revs_agree_in_apps_cargo_toml`, `keys_ui_tests`, `node_ui_tests`, `tray_menu_tests`.

## Child DOX Index

None.
