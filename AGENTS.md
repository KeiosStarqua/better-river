# DOX framework

- DOX is highly performant AGENTS.md hierarchy installed here
- Agent must follow DOX instructions across any edits

## Core Contract

- AGENTS.md files are binding work contracts for their subtrees
- Work products, source materials, instructions, records, assets, and durable docs must stay understandable from the nearest applicable AGENTS.md plus every parent AGENTS.md above it

## Read Before Editing

1. Read the root AGENTS.md
2. Identify every file or folder you expect to touch
3. Walk from the repository root to each target path
4. Read every AGENTS.md found along each route
5. If a parent AGENTS.md lists a child AGENTS.md whose scope contains the path, read that child and continue from there
6. Use the nearest AGENTS.md as the local contract and parent docs for repo-wide rules
7. If docs conflict, the closer doc controls local work details, but no child doc may weaken DOX

Do not rely on memory. Re-read the applicable DOX chain in the current session before editing.

## Update After Editing

Every meaningful change requires a DOX pass before the task is done.

Update the closest owning AGENTS.md when a change affects:

- purpose, scope, ownership, or responsibilities
- durable structure, contracts, workflows, or operating rules
- required inputs, outputs, permissions, constraints, side effects, or artifacts
- user preferences about behavior, communication, process, organization, or quality
- AGENTS.md creation, deletion, move, rename, or index contents

Update parent docs when parent-level structure, ownership, workflow, or child index changes. Update child docs when parent changes alter local rules. Remove stale or contradictory text immediately. Small edits that do not change behavior or contracts may leave docs unchanged, but the DOX pass still must happen.

## Hierarchy

- Root AGENTS.md is the DOX rail: project-wide instructions, global preferences, durable workflow rules, and the top-level Child DOX Index
- Child AGENTS.md files own domain-specific instructions and their own Child DOX Index
- Each parent explains what its direct children cover and what stays owned by the parent
- The closer a doc is to the work, the more specific and practical it must be

## Child Doc Shape

- Create a child AGENTS.md when a folder becomes a durable boundary with its own purpose, rules, responsibilities, workflow, materials, or quality standards
- Work Guidance must reflect the current standards of the project or user instructions; if there are no specific standards or instructions yet, leave it empty
- Verification must reflect an existing check; if no verification framework exists yet, leave it empty and update it when one exists

Default section order:
- Purpose
- Ownership
- Local Contracts
- Work Guidance
- Verification
- Child DOX Index

## Style

- Keep docs concise, current, and operational
- Document stable contracts, not diary entries
- Put broad rules in parent docs and concrete details in child docs
- Prefer direct bullets with explicit names
- Do not duplicate rules across many files unless each scope needs a local version
- Delete stale notes instead of explaining history
- Trim obvious statements, repeated rules, misplaced detail, and warnings for risks that no longer exist

## Closeout

1. Re-check changed paths against the DOX chain
2. Update nearest owning docs and any affected parents or children
3. Refresh every affected Child DOX Index
4. Remove stale or contradictory text
5. Run existing verification when relevant
6. Report any docs intentionally left unchanged and why

## User Preferences

### UI code only in better-ui (Keios, 2026-12-29)

- Do not edit `./ui/` source anymore (frozen legacy Dioxus client; existing working-tree edits there are not ours). All new UI work goes in `better-ui/` (`apps/web` + `packages/ui`); see `better-ui/AGENTS.md`.

### Better River deploy (Keios, 2026-12-29)

- Better River is River's UI renamed and published as its own static Freenet website. **Same backend as River**: `ui/public/contracts/room_contract.wasm` and `chat_delegate.wasm` stay identical to upstream River's committed WASMs (bring them in by merging upstream, never rebuild them here), and no `common/`, `contracts/` or `delegates/` code was touched. Never run `cargo make build` / `sync-wasm` (they rebuild WASMs and re-key users' data); build only the UI with `dx`. A stale embedded WASM means rooms stop loading / new messages never arrive (upstream rekey commit `ba1d21fc`, V43→V44, 2026-12-29); check upstream first when messages stop loading.
- Chat delegate storage is scoped per webapp origin (contract id) and the node attests the origin from the contract shell: Better River (`HY5...`) has its own rooms, signing keys and DMs, separate from River (`raAq...`) on the same node. Opening River shows River's rooms; this is expected, not a bug.
- Website key: `better-river` (`~/.config/freenet/website-keys/better-river.toml`; back it up, never commit or print it). Contract id: `HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF`.
- URL: `http://127.0.0.1:7509/v1/contract/web/HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF/`
- Build (needs `dx` 0.7.10, temporary binary was at `/tmp/opencode/dx-0.7.10/dx`): `cd ui && npm ci && npm run build:css && dx build --release --base-path v1/contract/web/HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF`. Output: `target/dx/river-ui/release/web/public`.
- dx leaves old hashed `assets/river-ui-*.js` and `assets/river-ui_bg-*.wasm` after a rebuild. Before publishing, delete any asset not referenced by `index.html` (only `assets/river-ui-*.js` from `index.html` and the matching `river-ui_bg-*.wasm` are current); otherwise the archive ships dead files and grows by the old WASM size.
- Publish/update: `fdev website update ./target/dx/river-ui/release/web/public --key better-river` (later) or `fdev website publish ...` only if the key is ever rotated. Both never change the Better River contract id for the same key.
- **Always update the UI contract after any `ui/` change** (Keios, 2026-12-29): do not stop at the commit — build the UI, prune stale hashed assets, run `fdev website update ... --key better-river`, confirm the contract id is still `HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF`, and verify the served page (`?__sandbox=1`) references the new `assets/river-ui-<hash>.js` and that asset returns 200. Only skip if the build or publish fails; then report the error. Clean `target/` afterwards.
- Do **not** run `cargo make publish-river`: that publishes the old River web container to River's contract `raAqMhMG...` and uses River's pointer/migration gates.
- `ui/Dioxus.toml`'s `base_path` and `ui/src/public_room.rs`'s public-room share link use the Better River contract id. `generation_watch`'s River pointer watch is off (`WATCH_RIVER_POINTERS=false`): River's pointer records describe River's own builds, and watching them would reload Better River whenever upstream River re-keys.
- Verified 2026-12-29 after merging upstream `3297e0df` (V44 room contract `66216fe5...`, delegate `9bea7b0f...`) and republishing: headless Chromium via the local gateway shows Better River connected, title "Better River - Freenet", Freenet room messages loading (273 members, current messages), zero console/page errors. Local node module-cache eviction warning in logs is benign for this check.
- Merge commit `62f3126a` brought upstream main into `main` keeping Better River branding and contract ids; local main is now upstream `3297e0df` plus Better River changes.
- The old River contract `raAqMhMG7KUpXBU2SxgCQ3Vh4PYjttxdSWd9ftV7RLv` belongs to the Freenet team: never publish to it or modify `published-contract/`; all Better River deploys use the `better-river` website key above.
- `target/` and `ui/node_modules/` are regenerable build artifacts; clean them when no longer needed.

### Git upstream (Keios, 2026-12-29)

- Local `main` is upstream River `3297e0df` (merged 2026-12-29 in `62f3126a`, originally forked at `6723514b`) plus the Better River changes on top. Remote `upstream` = https://github.com/freenet/river.git (fetch only; push URL is disabled). There is no own `origin` yet.
- Pull new River logic with `git fetch upstream main && git merge upstream/main`. Resolve conflicts keeping Better River branding/contract ids, and never modify the committed WASMs.
- **Update from River upstream regularly** (at the start of every task/session and at least once a day): fetch `https://github.com/freenet/river.git` `main` and merge it into the current repo (`git fetch upstream main && git merge upstream/main`) to keep the latest River backend code (`common/`, `contracts/`, `delegates/` and committed WASMs). Before merging, run `git log --oneline main..upstream/main` and `git diff --stat main...upstream/main` when commits exist. If River changed any code or logic Better River uses, bring it in immediately rather than letting divergence accumulate; resolve conflicts keeping Better River branding/contract ids and never rebuild the committed WASMs.

### River project overview

River is a decentralized group chat on Freenet. Rooms are contracts on the network; there is no server.

- `common/` (`river-core`) is compiled into the room contract and chat delegate WASM, except modules behind client-only features (`invitation`, `stored-rooms`, `ecies-client`, ...).
- `apps/` is **a separate Cargo workspace** with its own lockfile. `cargo make` does not build it.

### Commands

```bash
cargo make dev-example               # dx serve with example data (Freenet sync stays on)
cargo make build-ui-example-no-sync  # UI with example data, no Freenet connection
cargo make build                     # UI + web container; embeds the committed contract/delegate WASM (do NOT run in Better River; see Better River deploy)
cargo make sync-wasm                 # the only task that rebuilds the committed WASM (re-keys: see below; do NOT run in Better River)
cargo make test                      # contracts, common, delegate; run before every PR
cargo make test-ui                   # river-ui native unit tests (CI-gated)
cd common && cargo test private_room # after touching encryption or secret distribution
cargo make clippy && cargo fmt
```

`cargo test -p river-ui --bins` alone fails on a clean tree with "Asset at /assets/styles.css doesn't exist": `ui/assets/styles.css` is a gitignored build product. `cargo make test-ui` runs `cargo make build-tailwind` first.

Use `freenet local` for routine UI work and manual testing. Use `freenet network` only to validate peer-to-peer sync or multi-node behaviour, and say in the PR that you did.

### Read before you touch

Rule files in `.claude/rules/` load automatically only when you open a matching file. A command-driven task (publishing, releasing, a dependency bump) may open none, and other tools load none, so read the rule for your task first.

| If you are about to... | Read |
|---|---|
| Commit anything | `wasm-safety.md` |
| Edit `ui/src/` | `dioxus-signal-safety.md` |
| Run, write or debug UI tests | `ui-testing.md`, then the `local-dev` skill |
| Change room history or DM thread scrolling | `history-scrolling.md` |
| Edit `common/src/room_state/` or `contracts/room-contract/` | `merge-laws.md`, `contract-summary-determinism.md` |
| Touch direct messages | `direct-messages.md` |
| Touch private rooms, secrets or `member_info` | `private-rooms.md` |
| Change anything under `common/`, `contracts/`, `delegates/`, or root `Cargo.toml`/`Cargo.lock` | `delegate-migration.md` |
| Change how clients follow a room to a new contract key | `contract-upgrade.md` |
| Publish the UI or release riverctl | `river-publish.md` |
| Edit `apps/` | `native-apps.md` |
| Release the desktop app | `desktop-release.md` |

### Hard rules

#### Better River is UI-only — never change contract logic

**Never change the logic of contracts, delegates, or shared room state** (`contracts/`, `delegates/`, `common/`, or the committed contract/delegate WASMs). Better River uses River's backend unchanged; only the UI under `ui/` is updated. Even a comment-only edit under those directories re-keys the WASM and breaks existing rooms. If a request needs contract-logic changes, stop and confirm with the user before touching anything outside `ui/`.

#### WASM changes re-key

A change under `delegates/`, `contracts/` or `common/`, and most changes to the root `Cargo.toml`/`Cargo.lock`, change the delegate or contract WASM and so its key. **Without a migration entry, users lose all room data.** A comment-only edit can re-key the room contract.

Run `cargo make add-migration` if the chat delegate WASM changes and `cargo make add-room-contract-migration` if the room contract WASM changes. After the rebuild, run `cargo make sign-pointer-records`. CI's `check-pointer-freshness` fails a PR that changes a pointed-at WASM without a new record. A migration entry carries our users' data forward; a pointer record says where the artifact moved (addressing only). Do not blur the two. Full workflow: `delegate-migration.md`.

`apps/Cargo.toml` and `apps/Cargo.lock` cannot change a key: the WASM builds from the root workspace and lockfile.

Never `git add -A`, `.` or `-u`: it picks up rebuilt, non-reproducible WASM. Add files by name (`wasm-safety.md`).

#### State authorization rule

**Every piece of data in contract state must be cryptographically authorized. Never accept unauthorized data, even as a "temporary" or "lenient" measure.**

| Record | Must have |
|---|---|
| Message | A valid signature from a verified member, or from the key of a provisional entry that passes the room's current policy, at the time it is added |
| Member | A valid invitation chain back to the room owner |
| Ban | Authorization from the room owner's tree |
| Provisional member | The member's self-signature over proof of work that passes the room's current owner-signed policy, in a Public room; never shadowing a member record |
| Provisional ban | A signature by the owner or a current owner deputy |

Verify at insertion time, never "when the data arrives later". If a delta would add data that cannot be verified (a message whose author is not in the member list), include the authorization data in the delta (the member entry beside the message); do not relax verification.

Fully authorized state is what makes contract migration permissionless: anyone can move a room's state to a new contract key, and the new contract checks every signature (`contract-upgrade.md`).

#### Backwards compatibility rule

`ChatRoomStateV1` and all its sub-types must stay backwards-compatible.

- New fields use `#[serde(default)]`.
- **On an individually signed sub-struct** (`MemberInfo`, `Member`, `UserBan`, `MessageV1`, `Configuration`: anything in an `Authorized…` wrapper whose signature covers its ciborium bytes), a new field needs **both** `#[serde(default)]` **and** `#[serde(skip_serializing_if = …)]`, so the empty value serializes byte-identically to the old record. Plain `#[serde(default)]` re-serializes a wider struct, every existing signature fails, and every room migrates to empty; it is safe only on unsigned containers. Put the field last, never reorder, and add a byte-identity test (see `member_info.rs::empty_deputies_serializes_identically_to_legacy_member_info`, #410).
- A new `ed25519_dalek::Signature` field in room state takes `#[serde(with = "crate::util::sig_serde")]` (freenet/river#575: a CBOR byte string, the legacy array still read). `every_room_state_signature_field_uses_sig_serde` fails on one without it.
- Never remove or rename a field, or change how an existing field serializes.
- A truly breaking change needs a V2 type with an explicit migration (a separate project).

This keeps any old state, normalized by `ChatRoomStateV1::normalized`, acceptable to a new WASM's `validate_state()`.

#### Dioxus WASM signal safety rules

The UI is single-threaded WASM, so a re-entrant `RefCell` borrow is a panic. Full rules with examples: `dioxus-signal-safety.md`.

- Read signals with `try_read()`, and guard memos and effects with `signal_guard::anchor()` and `schedule_nudge()`.
- Never call `spawn_local` inside a polled future; use `crate::util::safe_spawn_local`.
- Wrap signal mutations from `spawn_local` tasks and event handlers in `crate::util::defer()`.
- Never use raw `setTimeout` for signal mutations.
- Never defer signal clears in `use_effect`.
- Never `use_memo` against non-signal values in an always-mounted component.

#### Summaries are deterministic

Every field of a contract `Summary` serializes deterministically: `BTreeMap`/`BTreeSet`/sorted `Vec`, never `HashMap`/`HashSet`. freenet-core byte-compares summaries to decide staleness (`contract-summary-determinism.md`).

### UI conventions

Automation targets `data-testid`, never `data-dioxus-id`, which is a render-order index (freenet/river#25). Give every new interactive surface one; it is additive markup only and never changes rendering or logic. Use kebab-case `<surface>-<role>` (`send-message-button`), a plain id for list containers (`room-list`), and `<entity>-item-{id}` for list items (`room-item-{base58(owner_vk)}`, matched by `[data-testid^="room-item-"]`).

`@source "../src/**/*.rs"` in `ui/assets/tailwind.css` is required, or Tailwind v4 drops responsive utilities like `md:flex`.

Freenet share links in message text render as links to the reader's own node. `ui/src/util/share_link.rs` must accept exactly what freenet.org/open and freenet-core's `freenet:` handler accept; all three test against one vector file, copied at `ui/src/util/share-link-vectors.json`, and the `share-link-vectors.yml` workflow fails when it drifts. Change a rule only together with that file and the other two sides.

### Releasing

| Surface | Goes to | How |
|---|---|---|
| River UI | Freenet, contract `raAqMhMG7KUpXBU2SxgCQ3Vh4PYjttxdSWd9ftV7RLv` | Run the Playwright suite, then `cargo make publish-river` (`river-publish.md`) |
| riverctl | crates.io and a GitHub release | Bump `cli/Cargo.toml`, merge, push a `riverctl-v<version>` tag; `release-riverctl.yml` publishes. Never wire UI publishing into that workflow |
| Desktop app | GitHub release (draft) | Push a `river-desktop-v<version>` tag (`desktop-release.md`) |

**The publish counter `published-contract/contract-version.txt` only moves forward.** `cargo make sign-webapp` increments it. Commit the bump even when the publish reports a failure: re-using a version forked the site on 2026-08-04.

Check what is live (needs `fdev` and a running node, port 7509 unless `WS_API_PORT` is set; prints a version or fails):

```bash
scripts/live-web-version.sh
git fetch -q origin main && git show origin/main:published-contract/contract-version.txt
```

If the live number is higher, a publish's counter PR has not merged yet: do not publish from `main` until it has. If it is lower, this node may just not have the newest state yet: wait and read again, and never republish because of it.

### PRs

Conventional Commit titles (`fix(ui): ...`). The body says why, what tests cover the change, and, when touching contracts, any redeploy steps.

### Architecture Principles

Code follows **Clean Architecture**: dependencies point inward (entities → use cases → adapters → frameworks). Business rules never depend on UI, DB, or framework details.

#### SOLID

- **S**: One reason to change per module
- **O**: Extend behavior with new types, not edits to stable code
- **L**: Subtypes must honor base contracts
- **I**: Small, role-specific interfaces
- **D**: Inner layers depend on abstractions, not concrete frameworks

#### Frontend: feature layer

Organize by feature under `features/<name>/` (components, hooks, api, types). Features may import `shared/`; `shared/` never imports features. Export only the public surface via `index.ts`.

#### Deep modules

Prefer modules with **simple interfaces and substantial hidden complexity**. Avoid shallow pass-through wrappers. Split only when a module hides real complexity — not to hit arbitrary file-size limits.

#### Design patterns

Use GoF patterns when they match a recurring problem — not for decoration. Catalog: https://refactoring.guru/design-patterns/catalog

#### UI design: Apple HIG

Design every UI against the [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/) and its eight [design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles): Purpose, Agency, Responsibility, Familiarity, Flexibility, Simplicity, Craft, Delight. Get people straight to the task, make actions reversible, give clear feedback, explain every permission and data use, keep visuals and interactions consistent, and treat accessibility as a requirement from the start. Before building or reviewing a screen, read the matching [Foundations](https://developer.apple.com/design/human-interface-guidelines/foundations), [Patterns](https://developer.apple.com/design/human-interface-guidelines/patterns), and [Components](https://developer.apple.com/design/human-interface-guidelines/components) pages and follow their best practices. On Apple platforms, also follow each page's platform considerations and prefer system components. On other platforms, do not copy Apple-only conventions that conflict with the host platform. Icons stay on Phosphor (below).

#### UI icons

Use [Phosphor Icons](https://github.com/phosphor-icons/homepage#phosphor-icons) for every icon in the UI. Pick the official package for the stack (React: `@phosphor-icons/react`, Vue: `@phosphor-icons/vue`, web: `@phosphor-icons/web`, or the matching port). Do not mix in another icon set.

## Child DOX Index

- `common/AGENTS.md` — `river-core`: shared room state, crypto, wire format; compiles into contracts, delegate, UI, CLI and native apps.
- `contracts/AGENTS.md` — Freenet WASM contracts under `contracts/` (`room-contract`, `web-container-contract`).
- `delegates/AGENTS.md` — `chat-delegate`: per-node key/value store, signing service, private-room secret rotation.
- `ui/AGENTS.md` — Dioxus WASM web UI (`river-ui`) and Playwright tests.
- `better-ui/AGENTS.md` — Turborepo + pnpm workspace for the TanStack Start rewrite (`apps/web` + `packages/ui` shadcn/ui + Arc UI).
- `cli/AGENTS.md` — `riverctl` command-line client.
- `apps/AGENTS.md` — native apps workspace (`river-app`, `desktop`), separate Cargo workspace and lockfile.
- `scripts/AGENTS.md` — publishing, migration and CI guard scripts plus their shell tests.
- `discover/AGENTS.md` — `river-discover`: shared reader for the public room index (no UI/network).
- `docs/AGENTS.md` — architecture/security notes.
- `tools/AGENTS.md` — standalone benchmarking helpers.

Each folder not listed above (for example `published-contract/`, `.claude/`, `.github/`) has no child DOX; root rules apply, and `.claude/rules/` remains the detailed rule source referenced from User Preferences.
