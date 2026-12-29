# scripts

## Purpose

Repository operations and CI guard scripts: WASM migration/pointer records (`add-migration.sh`, `sign-pointer-records.sh`, `check-pointer-freshness.sh`, `check-migration.sh`), publishing/readback, release checks, and CI coverage guards (`check-no-git-stdlib.sh`, `check-ci-test-coverage.sh`, ...). Shell test suite lives in `scripts/tests/`.

## Ownership

`scripts/*.sh` (+ `add_member.rs` helper), shared shell libs `pointer-toml-lib.sh`, `legacy-delegate-gate/`, and tests in `scripts/tests/`.

## Local Contracts

- Pointer/migration workflow is defined in `.claude/rules/delegate-migration.md`, `river-publish.md`, and `wasm-safety.md`.
- Scripts must stay safe for CI (fail closed, no unreviewed WASM writes); CI workflows in `.github/workflows/` are the source of the checks they must satisfy.
- Never commit secrets; signing keys live outside the repo.

## Work Guidance

- Change a script together with its test in `scripts/tests/` and any workflow invoking it.
- `scripts/add_member.rs` is a test helper for adding members to room state.

## Verification

- `bash scripts/tests/<name>-test.sh` for touched scripts, or run all `scripts/tests/*.sh`.
- `cargo make no-git-stdlib-guard`, `cargo make check-migration`, `cargo make check-pointer-freshness`.

## Child DOX Index

None.
