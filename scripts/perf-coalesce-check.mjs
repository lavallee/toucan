// Regression checks for debounced disk write coalescing (server/persist.mjs) and
// thumbnail delta-gating (lib/thumb-delta.mjs), plus live server burst verification.
//   node scripts/perf-coalesce-check.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { createDebouncedWriter } from '../server/persist.mjs'
import { createThumbnailController, excalidrawThumbSignature, tldrawThumbSignature } from '../lib/thumb-delta.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Deterministic fake timer/clock harness for unit checks. */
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

// ---- 1. Debounced disk writer: burst coalescing, identical-payload skip, bounded maxWait, flush ----
{
	const clock = makeFakeClock()
	let state = { version: 0, shapes: [] }
	const writes = []
	const initial = JSON.stringify(state)
	const writer = createDebouncedWriter({
		serialize: () => JSON.stringify(state),
		write: (data) => writes.push(data),
		debounceMs: 1000,
		maxWaitMs: 5000,
		initialPayload: initial,
		now: clock.now,
		setTimer: clock.setTimer,
		clearTimer: clock.clearTimer,
	})

	// Clean flush on open->close without edits writes nothing.
	assert.equal(writer.flush(), false, 'clean flush should not write')
	assert.equal(writes.length, 0)
	assert.equal(writer.stats().skippedClean, 1)

	// Rapid burst of 50 writes over 250ms coalesces to 1 flush / 1 disk write.
	const BURST = 50
	for (let i = 1; i <= BURST; i++) {
		state = { version: i, shapes: [`s${i}`] }
		writer.schedule()
		await clock.advance(5)
	}
	assert.equal(writes.length, 0, 'no write before debounce settles')
	await clock.advance(1000)
	assert.equal(writes.length, 1, `burst of ${BURST} schedules coalesces to 1 write`)
	assert.equal(JSON.parse(writes[0]).version, BURST, 'latest state persisted')

	// Identical serialized payload is skipped even when scheduled again.
	writer.schedule()
	await clock.advance(1000)
	assert.equal(writes.length, 1, 'identical payload skipped')
	assert.equal(writer.stats().skippedIdentical, 1)

	// Forced flush with identical payload also skips disk write.
	assert.equal(writer.flush({ force: true }), false)
	assert.equal(writes.length, 1)

	// Sustained burst every 400ms for 6000ms must checkpoint at maxWaitMs (bounded, no starvation).
	const writesBeforeSustained = writes.length
	for (let i = 1; i <= 15; i++) {
		state = { version: 100 + i, shapes: [`loop-${i}`] }
		writer.schedule()
		await clock.advance(400)
	}
	assert.ok(writes.length > writesBeforeSustained, 'sustained burst checkpoints at maxWaitMs')
	await clock.advance(1000)
	assert.equal(JSON.parse(writes.at(-1)).version, 115, 'final state after sustained burst persisted')

	// Shutdown flush immediately writes pending dirty state and cancels timer.
	state = { version: 999, shapes: ['final'] }
	writer.schedule()
	assert.equal(writer.pending(), true)
	assert.equal(writer.flush(), true, 'shutdown flush writes pending edit')
	assert.equal(writer.pending(), false)
	assert.equal(clock.pendingCount(), 0, 'timer cleared on flush')
	assert.equal(JSON.parse(writes.at(-1)).version, 999)

	console.log(`ok  persist: ${BURST}-edit burst -> 1 write, identical skipped, maxWait bounded, shutdown flush intact`)
}

// ---- 2. Thumbnail delta-gating: tldraw & excalidraw signatures + controller ----
{
	// tldraw signature ignores non-visual meta/isLocked, changes on visual props/bounds/palette.
	const baseShapes = [
		{ id: 'shape:a', type: 'geo', parentId: 'page:1', index: 'a1', x: 10, y: 20, rotation: 0, opacity: 1, isLocked: false, props: { w: 100, h: 50, text: 'hello' }, meta: { key: 'a', step: 1 } },
	]
	const baseBounds = { x: 10, y: 20, w: 100, h: 50 }
	const sig1 = tldrawThumbSignature(baseShapes, baseBounds, 'page:1', 'default')
	const sigMetaOnly = tldrawThumbSignature(
		[{ ...baseShapes[0], isLocked: true, meta: { key: 'a', step: 2, agent: 'codex' } }],
		baseBounds,
		'page:1',
		'default',
	)
	const sigMoved = tldrawThumbSignature(
		[{ ...baseShapes[0], x: 40 }],
		{ ...baseBounds, x: 40 },
		'page:1',
		'default',
	)
	const sigPalette = tldrawThumbSignature(baseShapes, baseBounds, 'page:1', 'blueprint')
	assert.ok(sig1 && sig1.length === 16)
	assert.equal(sigMetaOnly, sig1, 'tldraw signature ignores meta and isLocked')
	assert.notEqual(sigMoved, sig1, 'tldraw signature changes when shape moves')
	assert.notEqual(sigPalette, sig1, 'tldraw signature changes when palette changes')
	assert.equal(tldrawThumbSignature([], baseBounds, 'page:1'), null, 'empty page has null signature')

	// Excalidraw signature ignores version/versionNonce/updated/customData and deleted elements.
	const exBase = [
		{ id: 'e1', type: 'rectangle', x: 0, y: 0, width: 120, height: 60, angle: 0, strokeColor: '#000', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, roundness: null, seed: 42, version: 1, versionNonce: 111, updated: 1000, isDeleted: false, customData: { key: 'k1' } },
	]
	const exSig1 = excalidrawThumbSignature(exBase)
	const exSigBookkeeping = excalidrawThumbSignature([
		{ ...exBase[0], version: 9, versionNonce: 999, updated: 5000, customData: { key: 'k1', note: 'x' } },
		{ ...exBase[0], id: 'e-del', isDeleted: true },
	])
	const exSigChanged = excalidrawThumbSignature([{ ...exBase[0], width: 200 }])
	assert.equal(exSigBookkeeping, exSig1, 'excalidraw signature ignores bookkeeping and deleted elements')
	assert.notEqual(exSigChanged, exSig1, 'excalidraw signature changes on visual edit')
	assert.equal(excalidrawThumbSignature([{ ...exBase[0], isDeleted: true }]), null, 'all-deleted scene has null signature')

	// Controller behavior under rapid burst, unchanged re-triggers, visual changes, and hidden tab.
	const clock = makeFakeClock()
	let visible = true
	let shapes = [...baseShapes]
	let bounds = { ...baseBounds }
	let listener = null
	let renders = 0
	let uploads = 0

	const ctrl = createThumbnailController({
		getSignature: () => tldrawThumbSignature(shapes, bounds, 'page:1', 'default'),
		render: async () => {
			renders++
			return new Uint8Array([0x89, 0x50, 0x4e, 0x47, renders])
		},
		upload: async () => {
			uploads++
		},
		subscribe: (cb) => {
			listener = cb
			return () => {
				listener = null
			}
		},
		isVisible: () => visible,
		initialDelayMs: 3000,
		changeDelayMs: 8000,
		retryDelayMs: 3000,
		now: clock.now,
		setTimer: clock.setTimer,
		clearTimer: clock.clearTimer,
	})

	// Initial upload after 3000ms.
	await clock.advance(3000)
	assert.equal(renders, 1)
	assert.equal(uploads, 1)

	// Burst of 30 non-visual store notifications (meta edits): 0 additional renders, 0 uploads!
	for (let i = 0; i < 30; i++) {
		shapes = [{ ...shapes[0], meta: { key: 'a', tick: i } }]
		listener()
		await clock.advance(100)
	}
	await clock.advance(8000)
	assert.equal(renders, 1, 'unchanged signature skips render')
	assert.equal(uploads, 1, 'unchanged signature skips upload')
	assert.equal(ctrl.stats().skippedUnchanged, 1)

	// Burst of 20 rapid visual edits: coalesces to 1 render + 1 upload after burst settles.
	for (let i = 1; i <= 20; i++) {
		shapes = [{ ...shapes[0], x: 10 + i * 5 }]
		bounds = { ...bounds, x: 10 + i * 5 }
		listener()
		await clock.advance(100)
	}
	assert.equal(uploads, 1, 'no upload mid-burst')
	await clock.advance(8000)
	assert.equal(renders, 2, '20-edit visual burst coalesced to 1 render')
	assert.equal(uploads, 2, '20-edit visual burst coalesced to 1 upload')

	// Hidden tab skips render/upload, then uploads once when tab becomes visible again.
	visible = false
	shapes = [{ ...shapes[0], y: 99 }]
	bounds = { ...bounds, y: 99 }
	listener()
	await clock.advance(8000)
	assert.equal(renders, 2, 'hidden tab skips render')
	assert.equal(uploads, 2, 'hidden tab skips upload')
	visible = true
	ctrl.onVisible()
	await clock.advance(3000)
	assert.equal(renders, 3, 'returning to visible tab renders pending visual change')
	assert.equal(uploads, 3, 'returning to visible tab uploads pending visual change')

	ctrl.stop()
	console.log('ok  thumb-delta: 30 non-visual events -> 0 uploads, 20 visual edits -> 1 upload, visibility recovery works')
}

// ---- 3. Live server integration: Excalidraw WS burst coalescing + server-side thumb dedupe ----
async function freePort() {
	return new Promise((resolvePort, reject) => {
		const s = createNetServer()
		s.listen(0, '127.0.0.1', () => {
			const { port } = s.address()
			s.close(() => resolvePort(port))
		})
		s.on('error', reject)
	})
}

{
	const work = mkdtempSync(join(tmpdir(), 'toucan-perf-data-'))
	const home = mkdtempSync(join(tmpdir(), 'toucan-perf-home-'))
	const port = await freePort()
	const env = {
		...process.env,
		HOME: home,
		TOUCAN_PERSIST_DEBOUNCE_MS: '150',
		TOUCAN_PERSIST_MAX_WAIT_MS: '600',
	}
	for (const k of ['TOUCAN_CANVAS', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME', 'TOUCAN_URL', 'TOUCAN_TOKEN']) delete env[k]

	const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--host', '127.0.0.1', '--port', String(port), '--data', work], {
		env,
		stdio: ['ignore', 'pipe', 'pipe'],
	})
	let stderr = ''
	server.stderr.on('data', (c) => (stderr += c.toString()))

	const baseUrl = `http://127.0.0.1:${port}`
	const cfgPath = join(home, '.config', 'toucan', 'server.json')
	let token = ''
	let auth = {}

	try {
		// Wait for server config + health.
		const deadline = Date.now() + 8000
		let ready = false
		while (Date.now() < deadline) {
			try {
				if (!token) token = JSON.parse(readFileSync(cfgPath, 'utf8')).token ?? ''
				if (token) {
					auth = { authorization: `Bearer ${token}` }
					const r = await fetch(`${baseUrl}/api/health`, { headers: auth })
					if (r.ok) {
						ready = true
						break
					}
				}
			} catch {}
			await new Promise((r) => setTimeout(r, 50))
		}
		assert.ok(ready, `server failed to start: ${stderr}`)

		// Create an Excalidraw canvas and send a 20-update burst over WS.
		const createRes = await fetch(`${baseUrl}/api/canvases`, {
			method: 'POST',
			headers: { ...auth, 'content-type': 'application/json' },
			body: JSON.stringify({ name: 'burst-test', engine: 'excalidraw' }),
		})
		assert.equal(createRes.status, 201)

		const sceneFile = join(work, 'burst-test.excalidraw')
		const initialMtime = statSync(sceneFile).mtimeMs

		const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/excalidraw?canvas=burst-test&token=${token}`)
		await new Promise((res, rej) => {
			ws.once('message', res) // initial scene message
			ws.once('error', rej)
		})

		for (let i = 1; i <= 20; i++) {
			ws.send(JSON.stringify({
				type: 'update',
				elements: [{ id: 'rect-1', type: 'rectangle', x: i * 10, y: 0, width: 100, height: 50, version: i, versionNonce: i, isDeleted: false }],
			}))
			await new Promise((r) => setTimeout(r, 5))
		}

		// Wait for debounced write to settle (> 150ms).
		await new Promise((r) => setTimeout(r, 250))
		const afterBurst = JSON.parse(readFileSync(sceneFile, 'utf8'))
		assert.equal(afterBurst.elements.length, 1)
		assert.equal(afterBurst.elements[0].version, 20, 'coalesced write contains final element version 20')
		const afterBurstMtime = statSync(sceneFile).mtimeMs
		assert.ok(afterBurstMtime >= initialMtime)

		// Close WS without further edits: clean flush must NOT rewrite the identical file.
		await new Promise((r) => setTimeout(r, 20))
		ws.close()
		await new Promise((r) => setTimeout(r, 100))
		assert.equal(statSync(sceneFile).mtimeMs, afterBurstMtime, 'closing clean session does not rewrite identical scene file')

		// Thumbnail PUT deduplication on server: identical PNG returns unchanged: true and keeps mtime.
		const png1 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02])
		const png2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x03, 0x04])
		const r1 = await fetch(`${baseUrl}/api/canvases/burst-test/thumb`, { method: 'PUT', headers: { ...auth, 'content-type': 'image/png' }, body: png1 })
		assert.equal(r1.status, 200)
		assert.equal((await r1.json()).unchanged, undefined)
		const thumbFile = join(work, 'burst-test.thumb.png')
		const thumbMtime1 = statSync(thumbFile).mtimeMs

		await new Promise((r) => setTimeout(r, 20))
		const r2 = await fetch(`${baseUrl}/api/canvases/burst-test/thumb`, { method: 'PUT', headers: { ...auth, 'content-type': 'image/png' }, body: png1 })
		assert.equal(r2.status, 200)
		assert.equal((await r2.json()).unchanged, true, 'duplicate thumbnail PNG skipped on server')
		assert.equal(statSync(thumbFile).mtimeMs, thumbMtime1, 'duplicate thumbnail PNG preserves file mtime')

		const r3 = await fetch(`${baseUrl}/api/canvases/burst-test/thumb`, { method: 'PUT', headers: { ...auth, 'content-type': 'image/png' }, body: png2 })
		assert.equal(r3.status, 200)
		assert.equal((await r3.json()).unchanged, undefined)
		assert.deepEqual(readFileSync(thumbFile), png2, 'changed thumbnail PNG written')

		console.log('ok  server-integration: WS 20-update burst coalesced, clean close skipped write, duplicate thumb PUT skipped')
	} finally {
		server.kill('SIGTERM')
		await new Promise((r) => {
			server.once('exit', r)
			setTimeout(r, 3000).unref()
		})
		rmSync(work, { recursive: true, force: true })
		rmSync(home, { recursive: true, force: true })
	}
}
