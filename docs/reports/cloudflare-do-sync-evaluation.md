# Engineering Decision Record: Evaluating Cloudflare Durable Objects + SQLite Sync for Hosted Multi-User Toucan

- **Status:** Accepted — **Defer hosted multi-tenant DO deployment; keep local-first default; introduce `SyncRoomAdapter` seam now**
- **Scope:** Room persistence and realtime sync architecture (`server/index.mjs`, `server/persist.mjs`, `server/sync-adapter.mjs`, `@tldraw/sync-core@5.5.2`)

---

## 1. Executive Summary & Recommendation

**Recommendation:** **Defer hosted multi-tenant Cloudflare Durable Objects (DO) deployment. Keep Toucan's local-first single-server architecture as the default, and establish a thin pluggable `SyncRoomAdapter` seam now (`server/sync-adapter.mjs`)** so an opt-in self-hosted Cloudflare Workers/DO (or local SQLite) backend can be added cleanly later without coupling core Toucan to cloud infrastructure.

**Why:**
1. **Product scope alignment:** `README.md` explicitly lists multi-tenant cloud SaaS as a non-goal (Toucan has no user accounts, RBAC, or tenant isolation).
2. **Engine asymmetry:** `@tldraw/sync-core@5.5.2` already ships `DurableObjectSqliteSyncWrapper` + `SQLiteSyncStorage` for tldraw rooms, but Toucan's Excalidraw engine (`server/index.mjs` `onScene`) uses a custom element-version reconciliation loop over `.excalidraw` JSON and would require a bespoke DO SQLite schema, delta log, and hibernation recovery path.
3. **Sidecar & local-agent gravity:** Most of Toucan's differentiating workflows live outside the canvas document snapshot—on the local filesystem (`canvases/`, `<name>.threads.json`, `<name>.review/`, `<name>.renditions/`, `<name>.versions/`, `<name>.scripts/`, `<name>.files/`, `_index.json`, `_profiles/`), over local stdio (`toucan mcp`, Codex app-server), and inside local headless Chromium (`server/headless.mjs`). Moving only room sync to DO splits state across two worlds unless the entire sidecar and browser-execution stack is also re-architected for cloud storage and remote compute.
4. **Auth, cost, and licensing:** Replacing loopback single-token auth with multi-user identity + safe `/ws/canvas` exec scoping, paying recurring DO/R2/Browser Rendering costs, and requiring a commercial tldraw production license key (`TLDRAW_LICENSE_KEY`) are substantial commitments that are unjustified before there is a concrete self-hosted team demand.

Introducing `server/sync-adapter.mjs` (`SyncRoomAdapter` + `createLocalFileSyncAdapter` backed by `server/persist.mjs`) captures the architectural upside—decoupled room storage with deterministic regression tests (`scripts/sync-adapter-check.mjs`)—at near-zero complexity and zero runtime cost.

---

## 2. Current Architecture vs. Cloudflare Durable Objects + SQLite

### 2.1 Toucan Today (Local-First Single Server)

Evidence from `server/index.mjs`, `server/persist.mjs`, and `package.json`:

- **Runtime:** Single Node.js `>=22` process (`server/index.mjs`) using `node:http` and `ws@8.22.0`, bound to `127.0.0.1:8893` by default (`--host`, `--port`).
- **tldraw sync:** One `TLSocketRoom` (`@tldraw/sync-core@5.5.2`) per active canvas (`rooms` map, `getRoom(canvas)`), configured with Toucan's custom schema (`EXTRA_GEO` + `KIT_SHAPE`). Sockets upgrade at `/ws/sync?canvas=<name>`.
- **Persistence (`server/persist.mjs`):** `createDebouncedWriter` wraps `JSON.stringify({ room: entry.room.getCurrentSnapshot() })` and writes `<data>/<canvas>.json`.
  - Coalesces rapid edit bursts after `TOUCAN_PERSIST_DEBOUNCE_MS` (default `1000 ms`), bounded by `TOUCAN_PERSIST_MAX_WAIT_MS` (default `5000 ms`) to prevent write starvation.
  - Computes SHA-256 (`payloadDigest`) and skips disk writes when serialized content is unchanged.
  - Flushes on last session disconnect (`onSessionRemoved`) and graceful shutdown (`SIGINT`/`SIGTERM` `flushAll()`).
- **Excalidraw sync:** Separate WebSocket endpoint `/ws/excalidraw` (`onScene`, `getScene`). Keeps an in-memory `Map<id, element>`, resolves updates with Excalidraw's `newer(a, b)` rule (higher `version`, tie-break lower `versionNonce`), broadcasts accepted deltas to peer sockets, and persists `<data>/<canvas>.excalidraw` through the same `createDebouncedWriter`.
- **Auth & security:** Shared bearer token in `~/.config/toucan/server.json` (mode `0600`), verified via `timingSafeEqual` on every `/api/*` and `/ws/*` request (`authed(req, url)`), plus Host-header validation (`lib/hosts.mjs`).

### 2.2 Cloudflare Durable Objects + SQLite Sync Pattern

`@tldraw/sync-core@5.5.2` (already in `package.json` dependencies) directly exports the Cloudflare DO storage primitives:

- `DurableObjectSqliteSyncWrapper(ctx.storage, { tablePrefix })` wrapping DO's built-in synchronous `SqlStorage`.
- `SQLiteSyncStorage({ sql })` storing `documents`, `tombstones`, and `metadata` tables inside the Durable Object's co-located SQLite database, surviving DO hibernation and restarts.
- `TLSocketRoom` running inside a per-room Durable Object instance, handling WebSocket hibernation and authoritative conflict resolution at the edge.

> **Note on local SQLite:** `@tldraw/sync-core@5.5.2` also exports `NodeSqliteWrapper`, which pairs `SQLiteSyncStorage` with Node's built-in `node:sqlite` (`DatabaseSync`, Node 22.5+) or `better-sqlite3`. If local single-file durability or incremental record writes ever become a bottleneck for very large local rooms, Toucan can adopt `NodeSqliteWrapper` behind `SyncRoomAdapter` without introducing any cloud dependency.

### 2.3 Side-by-Side Comparison

| Dimension | Toucan Local-First (`server/index.mjs` + `persist.mjs`) | Cloudflare Durable Objects + SQLite |
|---|---|---|
| **Process model** | Single local Node 22+ server (`127.0.0.1:8893`) | Edge Worker router + one Durable Object per room |
| **tldraw persistence** | Bounded debounced JSON snapshots (`<name>.json`, SHA-256 skip) | Incremental SQLite tables (`documents`, `tombstones`, `metadata`) via `DurableObjectSqliteSyncWrapper` |
| **Excalidraw parity** | Native in-process (`onScene` + `createDebouncedWriter` -> `<name>.excalidraw`) | No built-in DO adapter; requires custom SQLite element/delta store + hibernation state rebuild |
| **Sidecar features** | Co-located local FS (`threads`, `review`, `renditions`, `versions`, `scripts`, `files`, `profiles`) | Must be re-hosted on R2 + D1/DO SQLite + custom HTTP APIs |
| **Agent exec & headless** | Local CLI/MCP + `/ws/canvas` exec relay + local Playwright Chromium + Codex stdio | Cannot run local CLI/Codex/Chromium in Worker isolate; requires remote agent bridge + Browser Rendering |
| **Latency** | <1 ms loopback (local user + local agents) | 15–100+ ms WAN RTT (better for distributed humans, worse for local agent loops) |
| **Auth model** | Single shared token (`server.json`, mode `0600`) | Requires user identity (OAuth/OIDC/Access), per-room ACLs, exec relay isolation |
| **Marginal infra cost** | $0 (runs on user's machine) | Workers Paid + DO duration/requests/SQLite + R2 + optional Browser Rendering |
| **tldraw licensing** | Development default locally; `TLDRAW_LICENSE_KEY` for production hosts | Hosted multi-user deployment requires commercial/valid production `TLDRAW_LICENSE_KEY` for deployment domain |

---

## 3. Detailed Evaluation Criteria

### 3.1 Alignment with Toucan's Declared Non-Goals

`README.md` ("When not to use toucan") explicitly states:

> **Multi-tenant cloud SaaS.** Toucan is local-first (single server with a shared token, loopback by default). It has no user accounts, RBAC, or hosted multi-tenant isolation.

Building a hosted multi-tenant SaaS on Cloudflare DO directly contradicts this non-goal and would pull the project into account management, billing, tenant isolation, abuse prevention, and SRE operations.

However, there is a meaningful distinction between **multi-tenant SaaS** and **opt-in self-hosted team deployment** (a small team deploying their own Toucan sync worker behind their own auth/domain, or pointing a local Toucan server at a shared room store). Deferring hosted multi-tenant DO while defining a clean `SyncRoomAdapter` seam respects the non-goal today without painting self-hosted teams into a corner later.

### 3.2 Excalidraw Room Parity

Toucan supports two first-class engines (`tldraw` and `excalidraw`), with cross-engine conversion via Toucan Graph (`lib/tg.mjs`).

- **tldraw:** `@tldraw/sync-core@5.5.2` makes DO SQLite straightforward (`DurableObjectSqliteSyncWrapper` + `SQLiteSyncStorage`).
- **Excalidraw:** Toucan implements its own lightweight sync protocol in `server/index.mjs` (`onScene`, lines 308–336): full scene broadcast on connect, element-level `version`/`versionNonce` LWW merge on update, and soft deletion via `isDeleted`. Running Excalidraw in a hibernatable Durable Object requires:
  1. Designing a custom DO SQLite schema for elements, version metadata, and tombstones (or adopting a CRDT like Yjs/Automerge).
  2. Rehydrating element maps cleanly across DO hibernation wakeups without exceeding DO memory or SQLite row limits.
  3. Keeping `restoreScene` (version-bumping restored elements above live tab versions) and `fromExcalidraw` graph reads consistent with the DO store.

Moving only tldraw to DO would break engine parity; moving both doubles the sync-engine maintenance surface.

### 3.3 Sidecar Filesystem & Local-Agent Features

Toucan is not just a whiteboard sync server. A large fraction of `server/` depends on direct, synchronous local filesystem access under `<data>/` (`canvases/` or XDG data dir) and local processes:

- **Metadata & indexing:** `_index.json`, `<name>.seed.json`, `<name>.thumb.png`, `.archive/`.
- **Comment threads:** `<name>.threads.json` (`server/threads.mjs`, atomic write+rename, engine-independent, survives undo/restore; project-local `.toucan/` workflows similarly expect local file access).
- **Screenshot review:** `<name>.review/log.json` and up to 5 MiB PNG/JPEG/WebP blobs (`server/review.mjs`, atomic rename per mutation).
- **Renditions & include catalogue:** `<name>.renditions/*.json|svg|png` (`server/renditions.mjs`), plus registration into the local include catalogue.
- **Versions, scripts, files, plans, reflexes, profiles:** `<name>.versions/`, `<name>.scripts/*.js`, `<name>.files/`, `<name>.log.jsonl`, `_profiles/`, `server/plan.mjs`, `server/reflexes.mjs`, `server/worklog.mjs`.
- **Local agent loop:** `toucan exec` CLI, `toucan mcp` (stdio MCP server + MCP App), local Codex app-server (`server/codex.mjs` with `workspace-write`), and local headless Chromium (`server/headless.mjs` via Playwright) for headless `exec`, `screenshot`, `export`, and rendition publishing.

A Cloudflare Worker/DO isolate has no POSIX filesystem, cannot spawn Playwright/Chromium or Codex stdio subprocesses, and cannot run local CLI plugins on `PATH` (`toucan-profiles-*`, `toucan-source-*`). Replicating these in Cloudflare would require R2 object storage, D1/DO metadata tables, Cloudflare Browser Rendering (or external container workers), and a remote agent relay protocol—effectively a separate product.

### 3.4 Cost, Latency, Auth, and Licensing Tradeoffs

- **Cost:** Local-first costs $0 in infrastructure. A hosted DO deployment incurs Workers Paid plan base cost plus metered DO requests, wall-clock/hibernation duration, SQLite rows read/written and storage, R2 storage/operations for review images and renditions, and compute for any remote headless browser rendering.
- **Latency:** For Toucan's primary workflow—a human and local coding agents (`toucan exec`, `toucan draw`, `toucan mcp`) collaborating on the same machine—loopback WebSocket latency is <1 ms. Routing local agent mutations through a remote DO adds 15–100+ ms per round trip and introduces offline failure modes. DO only wins on latency for geographically distributed human-only sessions.
- **Auth & Exec Relay Safety:** Today, any holder of the single local token can run arbitrary JavaScript in connected browser tabs via `/ws/canvas` (`exec`). In a hosted multi-user environment, a single shared token is unacceptable: exposing `exec` across users without strict per-user identity, room ACLs, and exec-relay sandboxing would create an immediate cross-user XSS / arbitrary-JS-execution vulnerability.
- **Licensing (`TLDRAW_LICENSE_KEY`):** As documented in `README.md` ("Licences"), tldraw's SDK default terms cover development only; production deployments require a valid trial, commercial, or qualifying non-commercial hobby key bound to the deployment host (`TLDRAW_LICENSE_KEY`). A hosted multi-user Toucan service would require a commercial tldraw license agreement (and key management per deployment domain). Excalidraw is MIT-licensed and requires no key.

---

## 4. Architectural Seam: `SyncRoomAdapter`

Rather than leaving room persistence hardcoded to inline `readFileSync`/`writeFileSync` calls or prematurely adding Cloudflare dependencies, we introduce a minimal persistence seam in `server/sync-adapter.mjs`:

```js
// SyncRoomAdapter contract (all methods async to support local FS, SQLite, or remote DO/KV)
{
  loadSnapshot(roomId)                  // -> Promise<object | null>
  saveSnapshot(roomId, snapshot, opts?) // -> Promise<void>   (coalesced via persist.mjs; opts.immediate optional)
  deleteRoom(roomId)                    // -> Promise<boolean>
  listRooms()                           // -> Promise<string[]>
  flush(roomId?, opts?)                 // -> Promise<number> (number of snapshots written)
}
```

### Default Implementation (`createLocalFileSyncAdapter`)

- Located in `server/sync-adapter.mjs`.
- Stores `<dataDir>/<roomId>.json` in Toucan's `{ room: snapshot }` format and reads both `{ room }` and legacy `{ document }` envelopes.
- Validates `roomId` against `ROOM_ID_PATTERN` (`/^[a-z0-9][a-z0-9-_]{0,63}$/i`) to prevent path traversal and ignore reserved sidecars (`_index.json`, `.archive`, `.excalidraw`).
- Delegates burst coalescing, bounded `maxWaitMs`, and SHA-256 identical-payload skipping directly to `createDebouncedWriter` (`server/persist.mjs`).
- Uses atomic temp-file + `renameSync` writes so crashes never leave truncated JSON.
- Verified deterministically by `scripts/sync-adapter-check.mjs` (auto-discovered by `npm test` via `scripts/test-all.mjs`).

### Future Opt-In Path (If/When Needed)

If self-hosted team deployments become a priority later, two incremental steps fit cleanly behind this seam without rewriting core Toucan:

1. **Local SQLite adapter (optional):** Implement `SyncRoomAdapter` (or pass `SQLiteSyncStorage` + `NodeSqliteWrapper` directly to `TLSocketRoom`) for single-server teams with very large canvases.
2. **Self-hosted Cloudflare Worker/DO adapter (optional package):** Keep Cloudflare Wrangler config, `DurableObjectSqliteSyncWrapper` + `SQLiteSyncStorage`, Excalidraw DO storage, and team auth (e.g., Cloudflare Access / OIDC) in an opt-in adapter/deployment package rather than in Toucan's core local runtime.

---

## 5. Revisit Triggers

Re-evaluate a hosted DO adapter only if at least two of the following hold:
- Multiple teams actively request self-hosted remote multi-user collaboration where a single Node server behind HTTPS is insufficient (e.g., multi-region latency or zero-ops edge hosting).
- A concrete authentication and exec-relay isolation model is specified for untrusted/multi-user tabs.
- Budget and domain licensing for a production `TLDRAW_LICENSE_KEY` (or an Excalidraw-only hosted tier) are approved.
