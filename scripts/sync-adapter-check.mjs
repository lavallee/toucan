// Deterministic regression checks for server/sync-adapter.mjs (SyncRoomAdapter contract
// and createLocalFileSyncAdapter backed by server/persist.mjs).
//   node scripts/sync-adapter-check.mjs
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	SYNC_ROOM_ADAPTER_METHODS,
	assertSyncRoomAdapter,
	assertValidRoomId,
	createLocalFileSyncAdapter,
} from '../server/sync-adapter.mjs'

/** Deterministic fake clock/timer harness for unit tests. */
function makeFakeClock(start = 1000) {
	let now = start
	let nextId = 1
	const timers = new Map()
	return {
		now: () => now,
		setTimer: (fn, ms) => {
			const id = nextId++
			timers.set(id, { fn, at: now + Math.max(0, ms) })
			return id
		},
		clearTimer: (id) => {
			if (id !== undefined && id !== null) timers.delete(id)
		},
		advance: async (ms) => {
			const target = now + ms
			while (true) {
				let soonestId = null
				let soonestAt = Infinity
				for (const [id, t] of timers) {
					if (t.at <= target && t.at < soonestAt) {
						soonestAt = t.at
						soonestId = id
					}
				}
				if (soonestId === null) break
				const { fn, at } = timers.get(soonestId)
				timers.delete(soonestId)
				now = at
				await fn()
			}
			now = target
		},
		pendingCount: () => timers.size,
	}
}

// ---- 1. Contract and room-id validation ----
{
	assert.deepEqual(
		SYNC_ROOM_ADAPTER_METHODS,
		['loadSnapshot', 'saveSnapshot', 'deleteRoom', 'listRooms', 'flush'],
	)
	assert.throws(() => assertSyncRoomAdapter(null), TypeError)
	assert.throws(() => assertSyncRoomAdapter({ loadSnapshot() {} }), TypeError)
	assert.throws(() => createLocalFileSyncAdapter({ dataDir: '' }), TypeError)

	assert.equal(assertValidRoomId('alpha-1_beta'), 'alpha-1_beta')
	for (const bad of ['', '_index', '.archive', '../escape', 'a/b', 'room with spaces', 'a'.repeat(65)]) {
		assert.throws(() => assertValidRoomId(bad), RangeError, `expected "${bad}" to be rejected`)
	}
	console.log('ok  sync-adapter: contract and room-id validation')
}

// ---- 2. Local file adapter: load, save, coalesce, maxWait, identical-skip, list, delete, flush ----
{
	const dir = mkdtempSync(join(tmpdir(), 'toucan-sync-adapter-'))
	try {
		// Seed non-room sidecar files that listRooms() must ignore, plus a legacy `{ document }` room.
		writeFileSync(join(dir, '_index.json'), JSON.stringify({ legacy: { title: 'Legacy' } }))
		writeFileSync(join(dir, 'sketch.excalidraw'), JSON.stringify({ type: 'excalidraw', elements: [] }))
		writeFileSync(join(dir, 'legacy.json'), JSON.stringify({ document: { clock: 7, documents: [{ id: 's1' }] } }))

		const clock = makeFakeClock()
		const adapter = createLocalFileSyncAdapter({
			dataDir: dir,
			debounceMs: 500,
			maxWaitMs: 2000,
			now: clock.now,
			setTimer: clock.setTimer,
			clearTimer: clock.clearTimer,
		})
		assertSyncRoomAdapter(adapter)
		assert.equal(adapter.kind, 'local-file')

		// Missing room returns null; legacy `{ document }` envelope loads cleanly.
		assert.equal(await adapter.loadSnapshot('missing-room'), null)
		const legacySnap = await adapter.loadSnapshot('legacy')
		assert.deepEqual(legacySnap, { clock: 7, documents: [{ id: 's1' }] })

		// Rapid burst of 25 saves coalesces into 1 disk write after debounceMs.
		const BURST = 25
		for (let i = 1; i <= BURST; i++) {
			await adapter.saveSnapshot('alpha', { clock: i, documents: [{ id: `shape:${i}` }] })
			await clock.advance(10)
		}
		assert.equal(existsSync(join(dir, 'alpha.json')), false, 'no disk write before debounce settles')
		assert.deepEqual(await adapter.loadSnapshot('alpha'), { clock: BURST, documents: [{ id: `shape:${BURST}` }] })
		assert.deepEqual(await adapter.listRooms(), ['alpha', 'legacy'], 'listRooms includes pending + disk rooms, ignores sidecars')

		await clock.advance(500)
		assert.equal(existsSync(join(dir, 'alpha.json')), true, 'debounced write landed on disk')
		assert.equal(adapter.stats('alpha').writes, 1, `burst of ${BURST} coalesced to 1 write`)
		const diskAlpha = JSON.parse(readFileSync(join(dir, 'alpha.json'), 'utf8'))
		assert.deepEqual(diskAlpha, { room: { clock: BURST, documents: [{ id: `shape:${BURST}` }] } })

		// Saving identical snapshot skips redundant disk write.
		await adapter.saveSnapshot('alpha', { clock: BURST, documents: [{ id: `shape:${BURST}` }] })
		await clock.advance(500)
		assert.equal(adapter.stats('alpha').writes, 1, 'identical payload skipped')
		assert.equal(adapter.stats('alpha').skippedIdentical, 1)

		// Sustained edits every 300ms for 2400ms must checkpoint at maxWaitMs (2000ms).
		for (let i = 1; i <= 8; i++) {
			await adapter.saveSnapshot('alpha', { clock: 100 + i, documents: [] })
			await clock.advance(300)
		}
		assert.ok(adapter.stats('alpha').writes >= 2, 'sustained burst checkpointed at maxWaitMs')
		await clock.advance(500)
		assert.equal(JSON.parse(readFileSync(join(dir, 'alpha.json'), 'utf8')).room.clock, 108)

		// Explicit flush(roomId) and flush() write pending edits immediately and clear timers.
		await adapter.saveSnapshot('beta', { clock: 1, documents: [{ id: 'b1' }] })
		await adapter.saveSnapshot('gamma', { clock: 2, documents: [{ id: 'g1' }] })
		assert.equal(existsSync(join(dir, 'beta.json')), false)
		assert.equal(existsSync(join(dir, 'gamma.json')), false)

		assert.equal(await adapter.flush('beta'), 1, 'single-room flush writes 1 file')
		assert.equal(await adapter.flush('beta'), 0, 'clean single-room flush writes 0')
		assert.equal(existsSync(join(dir, 'beta.json')), true)
		assert.equal(existsSync(join(dir, 'gamma.json')), false)

		assert.equal(await adapter.flush(), 1, 'global flush writes remaining dirty room (gamma)')
		assert.equal(existsSync(join(dir, 'gamma.json')), true)
		assert.equal(clock.pendingCount(), 0, 'all timers cleared after flush')

		// Immediate save option bypasses debounce and lands immediately.
		await adapter.saveSnapshot('delta', { clock: 9, documents: [] }, { immediate: true })
		assert.equal(existsSync(join(dir, 'delta.json')), true)
		assert.deepEqual(await adapter.listRooms(), ['alpha', 'beta', 'delta', 'gamma', 'legacy'])

		// deleteRoom cancels pending writes, removes disk file, and updates listRooms.
		await adapter.saveSnapshot('ephemeral', { clock: 1, documents: [] })
		assert.equal(clock.pendingCount(), 1)
		assert.equal(await adapter.deleteRoom('ephemeral'), true, 'deleting pending-only room returns true')
		assert.equal(clock.pendingCount(), 0, 'pending timer cancelled on delete')
		assert.equal(existsSync(join(dir, 'ephemeral.json')), false)

		assert.equal(await adapter.deleteRoom('beta'), true, 'deleting persisted room returns true')
		assert.equal(await adapter.deleteRoom('beta'), false, 'deleting already-removed room returns false')
		assert.equal(existsSync(join(dir, 'beta.json')), false)
		assert.equal(await adapter.loadSnapshot('beta'), null)
		assert.deepEqual(await adapter.listRooms(), ['alpha', 'delta', 'gamma', 'legacy'])

		await adapter.close()

		// Fresh adapter instance reads persisted state across restart.
		const restarted = createLocalFileSyncAdapter({ dataDir: dir })
		assert.deepEqual(await restarted.listRooms(), ['alpha', 'delta', 'gamma', 'legacy'])
		assert.deepEqual(await restarted.loadSnapshot('alpha'), { clock: 108, documents: [] })
		assert.deepEqual(await restarted.loadSnapshot('delta'), { clock: 9, documents: [] })
		await restarted.close()

		console.log(`ok  sync-adapter: load/save/${BURST}-burst coalesce/maxWait/flush/list/delete/restart verified`)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}
