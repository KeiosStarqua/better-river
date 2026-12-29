# contracts

## Purpose

Freenet WASM contracts owned by this repo:
- `room-contract/` — River room state contract (validate, merge, upgrade).
- `web-container-contract/` — web container contract plus `web-container-tool/` helper.

## Ownership

Contract WASM bytes are committed under `ui/public/contracts/` (and `published-contract/` for the web container); rebuilding changes contract keys and requires migration + pointer records.

## Local Contracts

- Read `.claude/rules/merge-laws.md`, `contract-summary-determinism.md`, `delegate-migration.md`, and `contract-upgrade.md` before touching `room-contract/`.
- State authorization and backwards compatibility rules are in root AGENTS.md.
- Never run `cargo make sync-wasm` or `cargo make build` in Better River (root User Preferences); contract sources are untouched in this fork.

## Work Guidance

- `web-container-contract` governs the published web app container; `web-container-tool` is its build/manipulation helper.
- For River-upstream WASM changes, run `cargo make add-migration` before rebuilding and `cargo make sign-pointer-records` with it.

## Verification

- `cargo make test-room-contract` (`cargo test --package room-contract --features net`)
- `cargo make test-web-container` / `cargo make test-web-container-integration`
- `cargo make check-migration`, `cargo make check-pointer-freshness` for WASM changes.

## Child DOX Index

None; details live in `.claude/rules/` and crate READMEs/comments.
