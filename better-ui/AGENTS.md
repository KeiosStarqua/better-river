# better-ui

## Purpose

Turborepo + pnpm workspace for the TanStack Start (React + Vite + Tailwind v4) rewrite of Better River's UI. The app talks to the local Freenet node through a browser WASM bridge over `river-core` and `freenet-stdlib`; contract/delegate logic comes from the committed `ui/public/contracts/*.wasm` bytes. The Dioxus `ui/` client is frozen: never edit `ui/` source; all UI work happens here.

## Ownership

- `apps/web` — TanStack Start app (file-based routes in `src/routes/`, generated `src/routeTree.gen.ts`):
  - `/` opens the first joined room (or an empty-state with create/join actions); when loaded with `?room=<owner key>` (including a Freenet share link opened on Better River's origin) it opens that room if joined, otherwise joins it through the public-room PoW flow and navigates to `/room/<key>`
  - `/room/$roomId` — conversation view (header, message list, composer, reactions, markdown)
  - `/dm/$memberId` — encrypted direct-message thread view
  - `/discover` — public room discovery/search/join
  - `/invites` — pending/history invitations + invite code form
  - `/settings` — profile, appearance, notifications, translation, privacy, network, about
  - `src/lib/{types,store,format}` — UI domain types (re-exporting shared ones from `@better-river/client`), React context store over bridge snapshots, formatting/avatar helpers (mock fixtures removed)
  - `src/lib/translation/` — on-device chat translation: provider manager (`manager.ts`), Chrome/Edge native `Translator` + `LanguageDetector` provider/detector, Transformers.js WASM worker fallback (`workers/translation.worker.ts`, model `Xenova/m2m100_418M`), lazy `franc` fallback detector, in-memory cache keyed by content hash + target, and `useMessageTranslation` visibility/retry hook. Settings UI in `components/settings/translation-section.tsx`; room and DM messages render translated text with a "Show original" toggle.
  - `src/components/{layout,conversation,members,rooms,discover,invites,settings,modals}` — feature components; `modals/modal-host.tsx` renders all global modals from store `ui` state
- `packages/client` — `@better-river/client` TypeScript SDK (`src/client.ts`, `transport.ts`, `types.ts`): owns `loadBridge()` lifecycle (`initFreenet`), node WebSocket URL/proxy endpoint (incl. dev contract-origin host and `VITE_FREENET_WS_URL`), `readSnapshot`, `connectToNode`, `bridgeApi` (rooms, messages, invites, DMs, public-room join, room settings incl. privacy), `openDiscover`/`closeDiscover`/`retryDiscover`, and shared domain/bridge types (`dmThreads`, `discover`, `join` in `BridgeSnapshot`). App code imports Freenet access from this package only.
- `packages/bridge` — `@better-river/bridge` Rust/WASM package:
  - `src/lib.rs`, `src/private.rs` — `wasm_bindgen` API over `river-core`, `river-discover` (Atlas public room index) and `freenet-stdlib`; embeds `ui/public/contracts/room_contract.wasm` + `chat_delegate.wasm`. Reads/writes the shared `outbound_dms` delegate cache for own DMs, solves proof-of-work public admission for Discover joins, and switches room privacy in owner-signed configuration/secrets deltas.
  - `index.ts` — single-flight `loadBridge()` loader returning the wasm-bindgen bindings
  - `pkg/` — generated wasm-bindgen output; **gitignored, never commit or edit**
  - `build.sh` / `package.json` — `build` uses wasm-pack when present, else `cargo build --target wasm32-unknown-unknown` + `wasm-bindgen`
- `packages/ui` — `@better-river/ui` shared component package:
  - shadcn/ui components (Radix `radix-nova` style, `iconLibrary: phosphor`) in `src/components/<name>.tsx`, e.g. `@better-river/ui/components/button`
  - Arc UI components (`@uiarc/*`) in `src/components/arc/<name>/<name>.tsx` (+ CSS modules), e.g. `@better-river/ui/components/arc/status-dot/status-dot`
  - River + shadcn design tokens, Arc foundation CSS, Lato font, prose styles in `src/styles/globals.css` (imported by `apps/web/src/styles.css`); import path `@better-river/ui/styles/globals.css`
  - `src/lib/utils.ts` (`cn`) and `src/env.d.ts` (CSS module declarations)
- Root: `package.json` (turbo scripts), `pnpm-workspace.yaml`, `turbo.json`, `Cargo.toml`/`Cargo.lock`/`rust-toolchain.toml` (Rust workspace with member `packages/bridge`).

## Local Contracts

- Package manager is **pnpm** only (`pnpm install`, `pnpm --filter @better-river/web add ...`); no `package-lock.json` / npm installs.
- Build lifecycle is automatic: workspace deps chain `@better-river/web` → `@better-river/client` → `@better-river/bridge`; `turbo` `build`/`dev`/`typecheck` depend on `^build`, and root `pnpm typecheck` runs `build:bridge` first. `packages/bridge/pkg/` is generated and gitignored, so a clean checkout must build the bridge (`pnpm build`, `pnpm typecheck`, or `pnpm dev` do it) — never commit `pkg/` or `target/`.
- Bridge Rust builds use the repo-local workspace (`better-ui/Cargo.toml`), `wasm32-unknown-unknown` target from `rust-toolchain.toml`, and embed committed `ui/public/contracts/*.wasm`. Never run `cargo make build`/`sync-wasm` here; every persistent package install follows Home Manager.
- Add shadcn/Arc components through the CLI from `packages/ui`: `cd packages/ui && pnpm dlx shadcn@latest add <name>` or `@uiarc/<name>`. Keep `components.json` style `radix-nova` (Arc UI requires Radix, not Base UI), `iconLibrary: phosphor`. Re-running `@uiarc` items with `--overwrite` after changing style avoids Base UI `render` props.
- App import aliases: `#/` and `@/` both map to `apps/web/src` (Vite `resolve.alias` in `apps/web/vite.config.ts`; TS paths in `apps/web/tsconfig.json`). Use `#/lib/...`, `#/components/...`; cross-package imports `@better-river/ui/components/...` (no extension), `@better-river/ui/lib/utils`, and `@better-river/client` (no extension).
- Icons in app code: `@phosphor-icons/react` only. Arc components vendored internally use `@hugeicons/*`; do not import lucide-react.
- River tokens available as Tailwind utilities: `bg-bg`, `bg-panel`, `bg-rail`, `bg-surface`, `bg-surface-hover`, `bg-accent-soft`, `bg-row-hover`, `bg-row-self`, `text-text`, `text-text-muted`, `text-text-secondary`, `text-link`, `text-danger-text`, `border-border`, etc. Dark mode is class `.dark` on `<html>` (store theme effect + root init script using `localStorage.theme`).
- State lives in `useAppStore()` (`#/lib/store`); routes sync selection via `selectRoom`/`selectDm`. Global modals open via `store.updateUi({ ... })`: `createRoomOpen`, `joinWithCodeOpen`, `editRoomId`, `notificationRoomId`, `memberInfoOpen` → `memberInfoId`, `inviteMemberOpen`, `switchIdentityOpen`, `receiveInvitation`.
- `apps/web/src/routeTree.gen.ts` is generated by TanStack Router; never edit by hand.
- Automation targets `data-testid` kebab-case.
- Room reordering uses `@dnd-kit/react` sortable in `rooms-rail.tsx` (drag handle per room, disabled while searching); menu Move up/down remains as the keyboard/accessible path.
- Translation is UI-only: never modify/sign/store translated text in the River contract, and never call an external translation server or API key. Priority is native Translator API → WASM fallback → keep original; skip own messages and messages already in the target language. Settings persist under `localStorage` key `better-river-translation-settings` (wrapped in try/catch because the sandboxed Freenet iframe may block storage); translations are cached in memory per page only. `@types/dom-chromium-ai` is loaded through `apps/web/tsconfig.json` `types`; `vite.config.ts` sets `worker.format = 'es'` for the translation worker. `dist/client/assets` includes the onnxruntime WASM (~28 MB) plus the worker/model runtime; model weights are fetched from Hugging Face on first use, so the Freenet shell CSP/sandbox must allow workers, WASM, and model fetch, and its iframe needs `allow="translator; language-detector"` for the native API.

## Work Guidance

- Keep routing file-based under `apps/web/src/routes/`; add routes as files.
- Shared reusable components go in `packages/ui/src`; feature components stay in `apps/web/src/components/<feature>/`.
- Keep Freenet/WASM calls in `packages/client` (typed SDK) and Rust protocol/crypto work in `packages/bridge`; `apps/web` stays UI only. When changing `packages/bridge/src/lib.rs` or `packages/client/src/*`, rebuild the bridge (`pnpm build:bridge`) and re-run `pnpm typecheck`.
- Root Better River rules still apply: do not touch `contracts/`, `delegates/`, `common/`, or committed WASMs. `packages/bridge` only consumes the committed WASMs; UI-only Better River changes never re-key rooms.
- Auto-deploy after every code change in `better-ui`: once `pnpm --filter @better-river/web build` passes, run `fdev website update apps/web/dist/client --key better-river` without waiting for confirmation, then verify the served page references the new `assets/index-*.js` and that asset returns 200. The contract id stays `HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF`.

## Verification

- `pnpm typecheck` and `pnpm build` from `better-ui/` (last verified 2026-12-29 after the bridge/client package split; `pnpm --filter @better-river/web typecheck` and `--filter @better-river/web build` re-verified after adding translation).
- Translation verification (2026-12-29, headless Chrome 156 with a mocked native `Translator`/`LanguageDetector`): settings toggle/target persist and hydrate, native provider used for room + DM messages, own messages skipped, source-language messages left alone, duplicate text shares one detection/translation call, original/translation toggle works, user-activation error surfaces a "Download language pack" button and succeeds on retry, and Firefox-like context without native APIs selects the Transformers.js WASM fallback in settings. Real WASM model download/inference and the Freenet iframe `Permissions-Policy`/CSP path were not verified (model is large; iframe policy depends on the Freenet shell).
- `pnpm dev` serves web on port 3000; proxy `/v1` → local node `127.0.0.1:7509` (dev only). Dev overrides: `VITE_FREENET_WS_URL` (or `window.__FREENET_WS_URL__`) selects the node WS endpoint; on a dev origin `window.__FREENET_AUTH_TOKEN__` (a shell-page token minted for the Better River contract) is appended as `authToken` because an unauthenticated WS gets no delegate message origin. `DEV_CONTRACT_HOST` in `packages/client/src/transport.ts` is the contract-origin fallback.
- Freenet-connected verification (headless Chromium against the local node, 2026-12-29): Better River origin loads its real rooms/messages/members (Freenet room, 253 rendered messages, Connected pill); creating rooms (invite-only, open-admission, private, optional max members), sending messages (public + private), reload persistence, creating an invite link/code, accepting it from another origin (`/invites?invitation=…`), and receiving the live join UpdateNotification in the creator's tab all work. Writes were tested on a separate website origin's delegate storage so Better River's real rooms were not polluted.
- DM/discover/privacy verification (2026-12-29): in-room encrypted DMs send/decrypt both directions, persist after reload (inbound from room state, outbound from the shared `outbound_dms` delegate cache) and arrive live via UpdateNotification; `/discover` loads real Atlas index rooms through `river-discover`, joining a listed PoW room admits with proof of work, posts, persists and reloads; room edit switches public→private (new secret version distributed to members, display/owner nickname sealed, public history dropped per contract) and private→public (metadata unsealed, old private messages still decrypt for members) and persists after reload. Public→private shows a warning in the modal because public messages cannot be re-encrypted and are removed by the room contract.
- Still local-only: mention search/notifications, room topic, DM unread counts/archiving (Dioxus archive state is not read yet). Public room discovery browsing reads Atlas but does not list newly created rooms in Atlas. Settings profile rename edits the per-room nickname via the chat delegate.
- Bridge build needs `wasm32-unknown-unknown` (declared in `rust-toolchain.toml`); `wasm-pack` is optional (falls back to `cargo` + `wasm-bindgen`).
- Room share links: `extractRoomKey` (`src/components/invites/invite-code.ts`) pulls `?room=<owner key>` out of Freenet share links (`freenet.org/open#<contract>/?room=<key>`, `freenet:<contract>/?room=<key>`, or a plain `?room=` URL); the join-with-code modal and `/invites` accept it and join via `store.joinRoom`, and `/` auto-opens it from the app URL. Verified 2026-12-29: opening `/?room=7eFH9hQ8U7NkqPbFjUx8CyViqL8D7y9zhnm4C79tuj8v` on the published Better River origin joined that public room (PoW) and navigated to `#/room/7eFH…` with messages/members loaded.
- Freenet deploy: production `vite build` uses `base: /v1/contract/web/HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF/` and the SPA shell (`_shell.html`); `apps/web/scripts/publish-shell.mjs` writes `dist/client/index.html` with root-relative route links rewritten to hash links (`href="#/..."`). Internal `<Link>` anchors must carry `data-freenet-no-intercept="true"` (marked at runtime in `src/router.tsx`): without it the Freenet shell intercepts clicks as same-contract navigations, closes the WebSocket and reloads the iframe. Publish with `fdev website update <dir-with-dist-client-contents> --key better-river` (never push to upstream's river contract). Verified live 2026-12-29: shell loads Better River rooms/messages (Connected, 249 messages), Invites/Settings/Discover navigation keep one WebSocket, Discover shows 17 Atlas rooms, no console errors/404s.

## Child DOX Index

None.
