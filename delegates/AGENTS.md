# delegates

## Purpose

`chat-delegate/` — River's per-node private storage and signing service: key/value store with compare-and-swap, signing key custody, background secret rotation for private rooms, subscription management, and background secret service for the local node.

## Ownership

Delegate WASM bytes are committed in `ui/public/contracts/chat_delegate.wasm`; its hash is the delegate key. Request/response message types live in `common/src/chat_delegate.rs`; handlers in `src/handlers.rs`, subscription in `src/subscription.rs` (see `delegates/chat-delegate/README.md`).

## Local Contracts

- Read `.claude/rules/delegate-migration.md` before any change that could rebuild the delegate WASM.
- Read `.claude/rules/private-rooms.md` for secret rotation; `.claude/rules/direct-messages.md` for DM wire formats.
- Never rebuild/sync WASM in Better River (root User Preferences).

## Work Guidance

- Origin partitioning and request/response tables are documented in `delegates/chat-delegate/README.md`; keep it in sync with new request types.
- Signing handlers sign bytes verbatim and echo `request_id`; they do not decode payloads.

## Verification

- `cargo test -p chat-delegate` (or `cargo make test-chat-delegate`).
- Delegate migration tests: `cargo test -p river-core --test migration_test` and `delegate_key_test`.

## Child DOX Index

None. Crate details are in `delegates/chat-delegate/README.md` and root `AGENTS.md`.
