# common (river-core)

## Purpose

Shared crate compiled into the room contract and chat delegate WASM, and also used by the UI, CLI and native apps. Owns room state (`room_state/`), merge/validation rules, wire formats, invitations, direct messages, private-room crypto, and delegate message types.

## Ownership

Changes here affect the WASM key unless they are strictly client-only behind features (`invitation`, `stored-rooms`, `ecies-client`, ...). Client-only features must stay off for contract and delegate builds.

## Local Contracts

- State authorization rule: every state record must be cryptographically authorized at insertion time (root AGENTS.md).
- Backwards compatibility rule for `ChatRoomStateV1` and signed sub-structs (root AGENTS.md).
- Contract `Summary` values and `Delta` bounds are deterministic wire format; read `.claude/rules/contract-summary-determinism.md` and `merge-laws.md`.
- Direct messages: `.claude/rules/direct-messages.md`. Private rooms/secrets/`member_info`: `.claude/rules/private-rooms.md`.
- Delegate/contract WASM migration workflow: `.claude/rules/delegate-migration.md`.

## Work Guidance

- Prefer the existing client-only feature gates; never enable `getrandom` at workspace level (see root `Cargo.toml` comments, freenet/river#241).
- Tests live in `common/tests/` (including encoded fixtures and hex snapshots); update them with wire-format changes and keep golden bytes valid.

## Verification

- `cd common && cargo test private_room` after touching encryption or secret distribution.
- `cargo test -p river-core --test migration_test`, `cargo test -p river-core --test room_contract_migration_test`, `cargo test -p river-core --test delegate_key_test` after WASM/migration-affecting changes.
- `RIVER_EXPECT_PQ_TESTS=1 cargo test -p river-core --tests --features pq-kem-randomized,ecies-client` for PQ paths; `cargo make test` for the full gate.

## Child DOX Index

None. Root rules apply across shared and client-only modules.
