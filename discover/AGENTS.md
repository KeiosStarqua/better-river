# discover (river-discover)

## Purpose

Shared reader for Atlas's public room index powering River's Discover Rooms (`src/atlas.rs`, `src/view.rs`), used by both the web UI and the native app. No UI and no network; callers wire it to their own connection.

## Ownership

Crate sources in `src/`, fixtures in `testdata/`. Feature `fixtures` builds signed test indexes and pointer records with test keys for example builds/tests.

## Local Contracts

- Never make this crate a dependency of the room contract or chat delegate (see `discover/Cargo.toml` comment).
- Any signed index/pointer parsing must verify signatures; do not add unverified trust paths.

## Work Guidance

- Keep it UI- and transport-agnostic so both `ui/` and `apps/river-app/` can reuse it.
- `fixtures` feature must be off for production builds.

## Verification

- `cargo test -p river-discover`

## Child DOX Index

None.
