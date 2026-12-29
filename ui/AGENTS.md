# ui (river-ui)

## Purpose

Dioxus WASM web client for River / Better River: room list, conversation, direct messages, discover, invites, settings, and Playwright browser tests under `tests/`. In this repo the UI is branded "Better River" and published as its own static Freenet website (see root User Preferences).

## Ownership

`src/` app code and components, `assets/` Tailwind/fonts/FontAwesome, `public/` committed contract/delegate WASM and static assets, `tests/` Playwright specs and helpers (`*.spec.ts`).

## Local Contracts

- Signal safety: `.claude/rules/dioxus-signal-safety.md` — read before editing `ui/src/`.
- Room history / DM thread scrolling: `.claude/rules/history-scrolling.md`.
- Automation targets `data-testid` (kebab-case), never `data-dioxus-id`.
- Share links: `src/util/share_link.rs` must match `src/util/share-link-vectors.json` and the `share-link-vectors.yml` workflow; change all sides together.
- `@source "../src/**/*.rs"` in `assets/tailwind.css` is required; `npm run build:css` generates gitignored `assets/styles.css`.
- Better River: do not run `cargo make build`, `sync-wasm`, or `publish-river`; build with `dx` as described in root User Preferences.
- Switch identity: the Members rail's button opens `src/components/members/switch_identity.rs`; alternates live in the delegate under `river_kept_identity:<owner>:<identity>` with sent DMs under `river_kept_dms:<owner>:<identity>` (`archived_recovery.rs`). Switching stores the replaced identity + DMs before swapping (`switch_identity`); importing a different identity into an existing room sets the current one aside first (`keep_identity_before_import`) and cancels if that store fails. Keep those keys intact or the way back is lost. "Create new identity" (`create_new_identity_in_room`) mints a fresh member identity invited by the current one: it adds the member record (plus any pruned inviter chain), self-signed member_info and join event (private rooms also carry the current secrets), sets the current identity aside first, then switches; newcomers, banned identities and full rooms are refused. The current identity's name can be edited inline in the dialog (`rename_current_identity_in_room`), which republishes its signed member_info at version + 1 with the same validation as the member-info nickname field. It re-adds a pruned inviter's saved chain, and refuses (changing nothing) when the current identity is banned or not a member or the room does not admit the new member — an unadmitted identity could chat but never post or react. A switched-to identity that is not a member of a public room admitting by proof of work gets the join composer (`public_join::join_note_for`): its first message joins as a newcomer; invite-only/private rooms keep the not-a-member notice. An identity switch drops any join solve under the old key (`public_join::reset_on_identity_change`).

## Work Guidance

- Follow River coding conventions in root `CONVENTIONS.md` (short files, top-down order, flat modules — no new `mod.rs`, avoid nested Dioxus signal borrows).
- Use shared helpers in `src/util/` (`safe_spawn_local`, `defer`, `signal_guard::anchor`/`schedule_nudge`) rather than raw timers or unguarded borrows.
- Read `.claude/rules/ui-testing.md` and `.claude/skills/local-dev/SKILL.md` before running or debugging UI tests; know which build you test.
- Example/no-sync builds use `cargo make build-ui-example-no-sync`; Playwright is served by `scripts/serve-playwright-ui.sh`.

## Verification

- `cargo make test-ui` (builds Tailwind first, then `cargo test -p river-ui --bins`; bare `cargo test -p river-ui --bins` fails without `assets/styles.css`).
- Playwright suite: `cargo make test-ui-playwright-setup` then `npx playwright test` against `scripts/serve-playwright-ui.sh` (see `.claude/rules/ui-testing.md`).
- Better River UI build: `cd ui && npm ci && npm run build:css && dx build --release --base-path v1/contract/web/HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF`. Before `fdev website update`, remove old hashed `assets/river-ui-*.js` / `assets/river-ui_bg-*.wasm` files not referenced by `index.html`.

## Child DOX Index

None; `tests/` follows the UI test rules above.
