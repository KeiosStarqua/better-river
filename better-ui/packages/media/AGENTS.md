# packages/media

## Purpose

Vendored FreeMedia v1 client (`@better-river/media`) from Freeimg/Freecord so Better River can store encrypted room images on Freenet immutable content contracts without a separate image contract. Source modules copied from `freeimg/packages/media/src` (errors, cbor, crypto, rs, protocol, manifest, reference, prepare, transport, freenet, store, media, custodian) and the byte-identical FreeMedia media-object WASM artifact from `freeimg/packages/contract-artifacts/dist/freeimg-media-object.wasm` (blake3 `0ec077312ec9305646932a55485299c5b26efa7c966ff2d29779eacd6d276f7b`, same as Freecord).

## Ownership

- `src/*`: FreeMedia v1 protocol, crypto/RS, prepare/upload/download, Freenet websocket transport, memory cache. `index.ts` exports the browser-usable surface; keeper/store-file are intentionally omitted.
- `artifacts/freeimg-media-object.wasm`: immutable contract WASM uploaded with each object; never rebuild or edit it here. Export `@better-river/media/freeimg-media-object.wasm` is inlined by `apps/web/vite.config.ts` (`better-river-raw-wasm` plugin).

## Local Contracts

- Keep the contract WASM hash and protocol identical to Freeimg/Freecord; no local forks of protocol logic.
- Better River uses `mode: 'private'` only for room images. Never call `encodeShareToken`/`uploadPublicImage` or put a public FreeMedia reference into a room message.
- The private reference (descriptor carries the DEK) must only travel inside the signed River message body; in private rooms River encrypts that body with the room secret.
- `MediaError.code` values are mapped in `apps/web/src/lib/room-media.ts` for user-facing errors.

## Work Guidance

- Do not edit copied protocol files unless fixing an upstream integration bug; re-copy from Freeimg when updating.
- Tests: `node --test apps/web/test/room-media-token.test.mjs` covers room marker round-trip/size and public-reference rejection. The private upload/download flow was verified on an isolated Freenet peer (FreeMedia private prepare/upload/download + wrong-room context rejection) during the initial integration.
- Rust/cargo is not used in this package; dependency installs go through `pnpm install` (`@noble/*`, `@freenetorg/freenet-stdlib`).

## Verification

- `node --test apps/web/test/room-media-token.test.mjs`
- `pnpm --filter @better-river/web typecheck` and `pnpm --filter @better-river/web build` (via pueue)

## Child DOX Index

None.
