// Pluggable room snapshot persistence seam for Toucan sync rooms.
//
// Core Toucan remains local-first by default (`createLocalFileSyncAdapter`),
// backed by the bounded debounced writer in `server/persist.mjs`. Defining this
// thin contract now allows an opt-in self-hosted backend (such as Cloudflare
// Durable Objects + SQLite or local `node:sqlite`) to be plugged in later
// without coupling core server modules to any cloud runtime.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { createDebouncedWriter } from './persist.mjs'

/** Safe canvas / room identifier pattern matching `server/index.mjs`. */
export const ROOM_ID_PATTERN = /^[a-z0-9][a-z0-9-_]{0,63}$/i

/** Required methods for any `SyncRoomAdapter` implementation. */
export const SYNC_ROOM_ADAPTER_METHODS = Object.freeze([
	'loadSnapshot',
	'saveSnapshot',
	'deleteRoom',
	'listRooms',
	'flush',
])

/**
 * Validate a room identifier so adapters never accept path traversal or
 * reserved filenames (e.g. `_index`, `.archive`, `../escape`).
 */
export function assertValidRoomId(roomId) {
	if (typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId)) {
		throw new RangeError(`Invalid roomId "${String(roomId)}": expected 1-64 chars matching ${ROOM_ID_PATTERN}`)
	}
	return roomId
}

/**
 * Runtime contract check for any `SyncRoomAdapter` implementation.
 *
 * @typedef {object} SyncRoomAdapter
 * @property {(roomId: string) => Promise<object | null>} loadSnapshot
 * @property {(roomId: string, snapshot: object, options?: { immediate?: boolean }) => Promise<void>} saveSnapshot
 * @property {(roomId: string) => Promise<boolean>} deleteRoom
 * @property {() => Promise<string[]>} listRooms
 * @property {(roomId?: string, options?: { force?: boolean }) => Promise<number>} flush
 */
export function assertSyncRoomAdapter(adapter) {
	if (!adapter || typeof adapter !== 'object') {
		throw new TypeError('SyncRoomAdapter must be a non-null object')
	}
	for (const method of SYNC_ROOM_ADAPTER_METHODS) {
		if (typeof adapter[method] !== 'function') {
			throw new TypeError(`SyncRoomAdapter is missing required method "${method}"`)
		}
	}
	return adapter
}

/**
 * Local-filesystem `SyncRoomAdapter` storing each tldraw room snapshot at
 * `<dataDir>/<roomId>.json` in Toucan's `{ room: snapshot }` envelope, with
 * rapid writes coalesced and deduplicated via `createDebouncedWriter`.
 *
 * @param {object} options
 * @param {string} options.dataDir - Directory holding `<roomId>.json` files.
 * @param {number} [options.debounceMs=1000] - Quiet interval before persisting.
 * @param {number} [options.maxWaitMs=5000] - Maximum wait during sustained bursts.
 * @param {() => number} [options.now] - Optional clock override for tests.
 * @param {(fn: () => void, ms: number) => any} [options.setTimer] - Optional timer override.
 * @param {(id: any) => void} [options.clearTimer] - Optional timer cancellation override.
 * @returns {SyncRoomAdapter & { kind: string, stats: (roomId?: string) => object, close: () => Promise<number> }}
 */
export function createLocalFileSyncAdapter({
	dataDir,
	debounceMs = 1000,
	maxWaitMs = 5000,
	now = () => Date.now(),
	setTimer = setTimeout,
	clearTimer = clearTimeout,
} = {}) {
	if (typeof dataDir !== 'string' || !dataDir.trim()) {
		throw new TypeError('createLocalFileSyncAdapter requires a non-empty dataDir')
	}
	mkdirSync(dataDir, { recursive: true, mode: 0o700 })

	/** @type {Map<string, { latest: object | null, writer: ReturnType<typeof createDebouncedWriter> }>} */
	const entries = new Map()

	const roomFile = (roomId) => join(dataDir, `${assertValidRoomId(roomId)}.json`)

	function atomicWriteFile(filePath, data) {
		const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
		try {
			writeFileSync(tmp, data, { mode: 0o600 })
			renameSync(tmp, filePath)
		} catch (err) {
			rmSync(tmp, { force: true })
			throw err
		}
	}

	function getOrCreateEntry(roomId, initialPayload = null) {
		let entry = entries.get(roomId)
		if (entry) return entry
		const filePath = roomFile(roomId)
		const existingRaw = initialPayload ?? (existsSync(filePath) ? readFileSync(filePath, 'utf8') : null)
		entry = { latest: null, writer: null }
		entry.writer = createDebouncedWriter({
			serialize: () => (entry.latest === null ? null : JSON.stringify({ room: entry.latest })),
			write: (data) => atomicWriteFile(filePath, data),
			debounceMs,
			maxWaitMs,
			initialPayload: existingRaw,
			now,
			setTimer,
			clearTimer,
		})
		entries.set(roomId, entry)
		return entry
	}

	async function loadSnapshot(roomId) {
		assertValidRoomId(roomId)
		const tracked = entries.get(roomId)
		if (tracked && tracked.latest !== null) return tracked.latest
		const filePath = roomFile(roomId)
		if (!existsSync(filePath)) return null
		const raw = readFileSync(filePath, 'utf8')
		const parsed = JSON.parse(raw)
		const snapshot = parsed?.room ?? parsed?.document ?? null
		if (snapshot !== null) {
			const entry = getOrCreateEntry(roomId, raw)
			entry.latest = snapshot
		}
		return snapshot
	}

	async function saveSnapshot(roomId, snapshot, { immediate = false } = {}) {
		assertValidRoomId(roomId)
		if (!snapshot || typeof snapshot !== 'object') {
			throw new TypeError('saveSnapshot requires a non-null snapshot object')
		}
		const entry = getOrCreateEntry(roomId)
		entry.latest = snapshot
		entry.writer.schedule()
		if (immediate) {
			entry.writer.flush({ force: false })
		}
	}

	async function deleteRoom(roomId) {
		assertValidRoomId(roomId)
		const tracked = entries.get(roomId)
		if (tracked) {
			tracked.writer.cancel()
			entries.delete(roomId)
		}
		const filePath = roomFile(roomId)
		const existedOnDisk = existsSync(filePath)
		if (existedOnDisk) {
			rmSync(filePath, { force: true })
		}
		return existedOnDisk || Boolean(tracked)
	}

	async function listRooms() {
		const names = new Set()
		if (existsSync(dataDir)) {
			for (const file of readdirSync(dataDir)) {
				const match = /^(.+)\.json$/.exec(file)
				if (match && ROOM_ID_PATTERN.test(match[1])) {
					names.add(match[1])
				}
			}
		}
		for (const [roomId, entry] of entries) {
			if (entry.latest !== null) names.add(roomId)
		}
		return [...names].sort()
	}

	async function flush(roomId, { force = false } = {}) {
		if (roomId !== undefined) {
			assertValidRoomId(roomId)
			const tracked = entries.get(roomId)
			if (!tracked) return 0
			return tracked.writer.flush({ force }) ? 1 : 0
		}
		let written = 0
		for (const entry of entries.values()) {
			if (entry.writer.flush({ force })) written++
		}
		return written
	}

	function stats(roomId) {
		if (roomId !== undefined) {
			assertValidRoomId(roomId)
			const tracked = entries.get(roomId)
			return tracked ? tracked.writer.stats() : null
		}
		const out = {}
		for (const [id, entry] of entries) out[id] = entry.writer.stats()
		return out
	}

	async function close() {
		const written = await flush()
		for (const entry of entries.values()) entry.writer.cancel()
		entries.clear()
		return written
	}

	return assertSyncRoomAdapter({
		kind: 'local-file',
		loadSnapshot,
		saveSnapshot,
		deleteRoom,
		listRooms,
		flush,
		stats,
		close,
	})
}
