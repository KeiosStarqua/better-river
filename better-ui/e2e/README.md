# Better UI end-to-end tests

Playwright (Chromium **new headless**) clicking the real UI in `apps/web`, backed by a real local Freenet node and the committed River WASM contract/delegate. Specs live in `specs/` and import shared fixtures from `fixtures.ts`.

## Prerequisites

- Local Freenet node at `http://127.0.0.1:7509` (the tests never touch the production Better River origin `HY5…`).
- `fdev` on `PATH` (used once per run to mint isolated test website contracts).
- Chromium with new headless: defaults to `/home/keios/.nix-profile/bin/chromium`, `/usr/bin/chromium`, `/usr/bin/google-chrome`; override with `E2E_CHROMIUM=/path/to/chromium`.
- `pnpm install` in `better-ui/`. The Playwright config starts `pnpm --filter @better-river/web dev` (Vite on `http://localhost:3000`, proxy `/v1` → node) if it is not already running.

## Run

```bash
cd better-ui
pnpm test:e2e                                  # all specs, list + html report in e2e/.report
pnpm exec playwright test --config e2e/playwright.config.ts e2e/specs/01-rooms-messages.spec.ts --reporter=line
pnpm typecheck:e2e                             # tsc --noEmit over e2e/
```

Failure artifacts (screenshot, trace, error context) land in `e2e/.results/`; open a trace with `pnpm exec playwright show-trace <trace.zip>`.

## CI

`.github/workflows/better-ui-e2e.yml` runs the suite on pull requests touching `better-ui/`, `ui/public/contracts/`, or the workflow, and on pushes to `main` (`workflow_dispatch` also available). It downloads the pinned Freenet release (`FREENET_VERSION`, currently `1.0.2`: `freenet` + `fdev`), starts `freenet network` on a fresh data dir (needs network access so `/discover` reads the real Atlas index), builds the bridge WASM, installs Playwright Chromium, waits for the node to serve the production contract URL, then runs `pnpm test:e2e`. Unit tests (`node --test apps/web/test/*.test.mjs`) and `pnpm typecheck:e2e` run before the suite; failure artifacts (`.report`, `.results`, node log) upload as `better-ui-e2e-results`.

## How isolation works

`global-setup.ts` provisions three fresh static website contracts on the local node per run (using `fdev website init/publish` with throwaway keys):

| origin | purpose |
| --- | --- |
| `fresh` | never written before; used by `00-fresh.spec.ts` for empty-state assertions |
| `main` | primary test account/origin; all mutating specs create their own uniquely named rooms/identities here |
| `visitor` | second independent visitor (own identity + delegate storage) for two-member flows: invites, DMs, moderation, public-room join |

For each origin the setup reads the shell page `Authorization: Bearer …` token and fixtures inject it as `window.__FREENET_AUTH_TOKEN__`, which the bridge appends to its node WebSocket. The node scopes delegate storage to the contract origin, so all test data lives under the throwaway contracts, not Better River's real rooms. Origins are written to a per-invocation `.e2e-origins-<pid>-<ts>.json` (env `E2E_ORIGINS_FILE`) so parallel Playwright invocations do not collide; `global-teardown.ts` deletes the throwaway website key files and origins file. The tiny test contracts themselves remain on the local node.

The Vite dev server is used because the raw node URL runs the app in a sandboxed opaque-origin iframe; the dev server's same-origin `/v1` proxy plus the injected token gives the same real WASM bridge/WebSocket path without the iframe.

## Writing specs

```ts
import { test, expect, appErrors, openApp, createRoom, sendMessage, uniqueName } from '../fixtures'

test('...', async ({ app }) => {
  const { page } = app          // main origin, already open at / and Connected
  const room = await createRoom(page, { name: uniqueName('Room') })
  const id = await sendMessage(page, 'Hello')
  const visitor = await openApp({ origin: 'visitor' })  // independent second browser context
  try { /* ... */ } finally { await visitor.close() }
})
```

- `app` fixture: new browser context with the `main` origin token, navigated to `/`, waits for `connection-status` `Connected`; `freshApp` is the same for `fresh`.
- `openApp(options)`: `origin: 'main' | 'visitor' | 'fresh' | TestOrigin`, `viewport`, `hasTouch`, `isMobile`, `initScripts: [string | { fn, arg }]`, `goto`, `waitConnected`; clipboard read/write permissions are granted. Returns `{ context, page, errors, origin, close }`.
- Helpers: `createRoom` (name/description/maxMembers/listInDiscover/inviteOnly/private/openFromHome), `sendMessage`, `messageRow`, `openRoomByName`, `roomIdFromUrl`, `uniqueName`, `gotoHashRoute`.
- App routing is hash-based (`#/room/<id>`, `#/settings`, …); automation targets `data-testid` kebab-case attributes, never `data-dioxus-id`.
- Never rely on global empty state or total room/member counts outside `freshApp`; use unique names and assert on the row/card you created. Specs run serially (`workers: 1`) but each invocation has fresh origins.
- Ignore `appErrors(errors)` only for the known Vite-dev hydration warning/favicon noise; unexpected `pageerror`/`console.error` should be treated as failures.

## Specs and feature coverage

| spec | origin | features covered |
| --- | --- | --- |
| `00-fresh.spec.ts` | fresh | empty states (home, rail tabs, invites, identities, settings headings) incl. visible Better River room CTA; create-room validation + first room + first message |
| `01-rooms-messages.spec.ts` | main | create-room options (privacy/admission/listed/max members/description), edit room + topic, header/room actions, notifications modal, message send/edit/cancel-edit/reply/react/copy/search/delete, drafts per room |
| `02-identities.spec.ts` | main | identity menu, Join with code entry, switch-identity modal, export token, create + rename identity, import token (bad-token error, confirm, replace), switch/send/reload persistence, invite kept non-member identity, identities page stats/search/clear/no-results/copy key/room link, Settings → Privacy manage/export |
| `03-members.spec.ts` | main + visitor | members panel toggle/search, profile modal + copy handle + DM route, invite modal (link/QR/code), invite-code join, deputize, ban cancel/confirm + blocked posting, newcomer waiting prompt + sponsor, confusable rename → member/message impersonation warnings |
| `04-dms.spec.ts` | main + visitor | new-DM dropdown, avatar "Message", live send/receive/decrypt both ways, reply, DM rail row/filter, Rooms↔DMs tab switch keeps virtualized Rooms list rendered, header info/profile, archive/unarchive, back button, not-found route, invite-via-DM card + accept |
| `05-invites.spec.ts` | main + visitor | invite QR/link/code copy, `/invites` rejects bad code + accepts valid code, invitation deep link join, join-with-code validation, QR scan dialog open/close |
| `06-discover.spec.ts` | main | real Atlas cards/count, search/clear/no-results/clear-filters, category chips, sort, open by ID + invalid IDs, card → read-only public preview, PoW join from Discover |
| `07-public-room.spec.ts` | main + visitor | public link copy (+ short link handled), read-only viewer, PoW join, owner sees newcomer group, home `?room=` auto-join, `?invitation=`/`?code=` redirect, markdown share-link rewriting/unlinking, link-preview card + fetched title |
| `08-settings.spec.ts` | main | settings route + About links + translation controls + reconnect, profile save/validation/reload, theme (light/dark/auto) + accent + rail toggle persistence, notifications prefs/room modal/header+rail entry, privacy manage identities + export token clipboard |
| `09-translation.spec.ts` | main | mocked native Translator/LanguageDetector: engine label, enable/target persistence, incoming translation + Show original, skip own/target-language, dedupe, error + Retry recovery, DM translation, activation-required + Download language pack |
| `10-mobile.spec.ts` | main (390×844 touch) | mobile nav Rooms/Chat/Members, room open + composer + no horizontal overflow, message action sheet (copy text/link, reply, edit, reactions, delete, backdrop), room long-press actions, full-page nav highlight, mobile DM flow + copy sheet + back buttons |
| `11-misc.spec.ts` | main + visitor | connection error notice/detail/reload + status pill role=status error, pin/unpin persistence + pinned sorting, move up/down order + reload persistence, leave-room modal (owner warning, cancel, confirm), leave active room redirect, Enter/Shift+Enter composer, Ctrl+F search, rail search, mention popup + inbox mark-all-read, avatar profile/message menu, copy message link + deep-link highlight |

Skip/fixme notes live next to the skipped test (`05-invites.spec.ts` pending-invitations dead UI).

## App bugs found by the suite

Fixed in this branch:
- `packages/bridge` `create_room` ignored the `description` input (now sealed/validated in `build_new_room_state`).
- `parsePreviewMetadata` matched `<title>`/`<meta>` text inside gateway-injected `<script>`/comments (now strips scripts/styles/comments; unit regression test added; e2e title test enabled).
- Leaving the active room landed on `#/public-room?room=<left id>` because the missing-room redirect fired before navigation completed (leave modal now awaits navigation before clearing the leave guard; e2e enabled).
- Room reorder (`move up/down`/drag) only mutated React state; now persisted via bridge `update_room_order` in delegate `rooms_meta` `room_order` (e2e enabled).

Open (tests assert what works or are `test.fixme` with the reason):
- Pending invitations/history UI is dead: `store.invitations`/`invitationCodeRef` are never populated, so `/invites` pending count/cards, accept/decline and history are unreachable; DM invite cards are the only acceptance path.
- DM invite cards: sent cards store only `{sent, personalMessage}` (no target room id/name); inbound cards resolve `roomName` from the recipient's joined rooms, so both fall back to “a room”.
- Mentions with multi-word auto-generated names (`@First Last`) do not resolve in the bridge/river-core mention parser, so the mentions inbox misses them.
- Kept identity row in Switch identity may show a generated default nickname instead of the actual room nickname; creating a room while another room is active can leave the new room's identity/header stale until the next snapshot refresh.
- Bridge membership snapshot omits banned members (hardcodes `isBanned: false`), so the members panel `Banned (N)` section/`member-banned-alert` is unreachable (ban removal and blocked posting are tested).
- `findFreenetPreviewTarget` can treat a `freenet:`/URL inside a markdown link label as a preview target (spurious 404 fetch path).
- Dev-only Vite SSR hydration mismatch warning (`href="/settings"` vs `#/settings`) on hash-route reload; filtered in specs as known dev noise.
