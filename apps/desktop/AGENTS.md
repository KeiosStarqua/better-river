# apps/desktop

## Purpose

Desktop harness for `river-app`: tray, window placement/compositor integration (Hyprland, Sway, X11), single-instance, autostart, console/logging, notifications, self-install, updater and release verification/packaging (`packaging/`, `update-authority.toml`, `update-pubkey.hex`).

## Ownership

Sources in `src/`, examples, packaging files, release tests in `tests/`; `desktop/README.md` documents behaviour.

## Local Contracts

- Read `.claude/rules/native-apps.md` and `.claude/rules/desktop-release.md` (version floors, signing, update key, per-platform CI checks).
- Release via `river-desktop-v<version>` tag; workflow `.github/workflows/release-desktop.yml`.
- `update-pubkey.hex` / `update-authority.toml` are the update trust roots; never weaken verification.

## Work Guidance

- Platform-specific code is gated per OS; keep Linux/macOS/Windows builds working.
- `cargo` commands run from `apps/` (separate workspace/lockfile).

## Verification

- `cd apps && cargo test -p desktop --locked`
- `cd apps && cargo clippy --all-targets --locked -- -D warnings`

## Child DOX Index

None.
