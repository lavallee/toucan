// Deterministic check of the warm headless Chromium page pool (server/headless.mjs),
// the server-side SVG fast path & cache (server/picture-svg.mjs), and MCP picture routing
// (lib/mcp.mjs + server/index.mjs /api/canvases/:name/picture), without requiring a live browser.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

import { createHeadless } from '../server/headless.mjs'
import { createPictureCache, renderGraphSvg } from '../server/picture-svg.mjs'
import { handle } from '../lib/mcp.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ok = (msg) => console.log(`ok  ${msg}`)

// ---- 1. Warm headless pool (mock Playwright browser/context/page) -----------------------------
{
	const browsers = []
	let currentHeadless = null

	const makeFactory = () => async () => {
		const b = new EventEmitter()
		b.connected = true
		b.closed = false
		b.contexts = []
		b.isConnected = () => b.connected
		b.close = async () => {
			b.closed = true
			b.connected = false
			b.emit('disconnected')
		}
		b.crash = () => {
			b.connected = false
			b.emit('disconnected')
		}
		b.newContext = async () => {
			const ctx = {
				initScripts: [],
				clearedCookies: 0,
				closed: false,
				pages: [],
				nonce: null,
				addInitScript: async (_fn, args) => {
					ctx.initScripts.push(args)
					ctx.nonce = args[1]
				},
				clearCookies: async () => {
					ctx.clearedCookies++
				},
				close: async () => {
					ctx.closed = true
					for (const p of ctx.pages) {
						if (!p.closed) {
							p.closed = true
							p.emit('close')
						}
					}
				},
				newPage: async () => {
					const page = new EventEmitter()
					page.closed = false
					page.urls = []
					page.ws = null
					page.isClosed = () => page.closed
					page.crash = () => {
						page.emit('crash')
					}
					page.goto = async (url) => {
						page.urls.push(url)
						if (url === 'about:blank') {
							if (page.ws) {
								const prev = page.ws
								page.ws = null
								prev.emit('close')
							}
							return
						}
						const u = new URL(url)
						const canvas = u.searchParams.get('canvas')
						const ws = new EventEmitter()
						ws.readyState = 1
						page.ws = ws
						// Simulate the page connecting back to /ws/canvas with its injected nonce.
						queueMicrotask(() => currentHeadless.claim(canvas, ws, ctx.nonce))
					}
					ctx.pages.push(page)
					return page
				},
			}
			b.contexts.push(ctx)
			return ctx
		}
		browsers.push(b)
		return b
	}

	const pool = createHeadless({
		enabled: true,
		port: 8893,
		token: 'test-token',
		log: () => {},
		idleMs: 35,
		warmIdleMs: 90,
		maxPages: 2,
		startMs: 2000,
		launcher: makeFactory(),
	})
	currentHeadless = pool

	// Cold launch on first canvas
	const wsA = await pool.ensure('alpha')
	assert.equal(wsA.headless, true)
	assert.equal(pool.stats().launches, 1, 'first canvas launches one browser')
	assert.equal(pool.stats().misses, 1)
	assert.equal(pool.stats().hits, 0)
	assert.equal(pool.stats().activePages, 1)
	assert.equal(pool.stats().warmPages, 0)

	// Active hit on same canvas
	const wsA2 = await pool.ensure('alpha')
	assert.equal(wsA2, wsA)
	assert.equal(pool.stats().hits, 1)
	assert.equal(pool.stats().launches, 1)

	// Wait for active idle -> parked into warm pool (browser stays alive)
	await sleep(55)
	assert.equal(pool.has('alpha'), false, 'alpha parked after idleMs')
	assert.equal(pool.stats().activePages, 0)
	assert.equal(pool.stats().warmPages, 1, 'page kept warm in pool')
	assert.equal(browsers[0].closed, false, 'browser stays warm while pooled page exists')
	assert.equal(browsers[0].contexts[0].pages[0].urls.at(-1), 'about:blank', 'page reset to about:blank on park')
	assert.equal(browsers[0].contexts[0].clearedCookies, 1, 'cookies cleared between canvases')

	// Reuse warm pooled page for a different canvas: zero new launch, zero new context
	const wsB = await pool.ensure('beta')
	assert.equal(wsB.headless, true)
	assert.equal(pool.stats().launches, 1, 'still only 1 browser launch')
	assert.equal(pool.stats().hits, 2, 'warm pool hit recorded')
	assert.equal(pool.stats().misses, 1, 'no new context created')
	assert.equal(pool.stats().warmPages, 0)
	assert.equal(pool.stats().activePages, 1)
	assert.equal(browsers[0].contexts.length, 1, 'single context reused across canvases')
	assert.equal(browsers[0].contexts[0].initScripts.length, 1, 'init script registered once without leaking')

	// Fill up to maxPages (2) and verify busy refusal + LRU idle eviction into warm pool reuse
	const wsC = await pool.ensure('gamma')
	assert.equal(wsC.headless, true)
	assert.equal(pool.stats().activePages, 2)
	assert.equal(pool.stats().launches, 1)

	// Both busy -> 3rd canvas refused
	pool.touch('beta', true)
	pool.touch('gamma', true)
	await assert.rejects(() => pool.ensure('delta'), /all 2 headless pages are busy/)

	// Release beta (older) -> delta evicts beta and reuses its warm slot
	pool.touch('beta', false)
	const wsD = await pool.ensure('delta')
	assert.equal(wsD.headless, true)
	assert.equal(pool.has('beta'), false)
	assert.equal(pool.has('delta'), true)
	assert.equal(pool.stats().launches, 1, 'LRU eviction reused warm slot without relaunching')
	assert.equal(pool.stats().hits, 3)
	pool.touch('gamma', false)

	// Page crash recovery: crashing delta discards its context and recovers cleanly on next ensure
	const deltaPage = browsers[0].contexts.flatMap((c) => c.pages).find((p) => p.urls.at(-1)?.includes('canvas=delta'))
	assert.ok(deltaPage)
	deltaPage.crash()
	await sleep(10)
	assert.equal(pool.has('delta'), false, 'crashed page removed')
	const recoveriesAfterPageCrash = pool.stats().recoveries
	assert.ok(recoveriesAfterPageCrash >= 1, 'page crash recovery counted')
	const wsD2 = await pool.ensure('delta')
	assert.equal(wsD2.headless, true)
	assert.equal(pool.stats().launches, 1, 'page crash recovered within existing warm browser')

	// Browser crash recovery: unexpected disconnect triggers automatic relaunch on next ensure
	browsers[0].crash()
	await sleep(10)
	assert.equal(pool.stats().activePages, 0)
	assert.equal(pool.stats().warmPages, 0)
	assert.ok(pool.stats().recoveries > recoveriesAfterPageCrash, 'browser disconnect recovery counted')
	const wsE = await pool.ensure('epsilon')
	assert.equal(wsE.headless, true)
	assert.equal(pool.stats().launches, 2, 'browser automatically relaunched after crash')

	// Warm idle eviction: after activeIdleMs + warmIdleMs, warm page and browser both close cleanly
	await sleep(155)
	assert.equal(pool.stats().activePages, 0)
	assert.equal(pool.stats().warmPages, 0)
	assert.equal(browsers[1].closed, true, 'idle browser closed after warmIdleMs')

	// Shutdown cleanup: closes active + warm pages and browser cleanly
	await pool.ensure('zeta')
	await pool.ensure('eta')
	assert.equal(pool.stats().activePages, 2)
	assert.equal(pool.stats().launches, 3)
	await pool.shutdown()
	assert.equal(pool.stats().activePages, 0)
	assert.equal(pool.stats().warmPages, 0)
	assert.equal(browsers[2].closed, true, 'shutdown closed active browser')
	assert.ok(browsers[2].contexts.every((c) => c.closed), 'shutdown closed every context')

	ok('headless-pool: warm reuse (launches=1 across canvases), LRU handoff, crash recovery, idle eviction, shutdown cleanup')
}

// ---- 1b. Headless pool race & lifecycle regressions (booting eviction, closingBrowsers, parkSlot)
{
	// (a) Booting entries (!p.ws) are excluded from LRU eviction, and close()/shutdown() rejects p.settle immediately.
	let releaseGoto
	const bootPool = createHeadless({
		enabled: true,
		port: 8893,
		token: 'test-token',
		log: () => {},
		idleMs: 1000,
		warmIdleMs: 1000,
		maxPages: 1,
		startMs: 10000,
		launcher: async () => {
			const b = new EventEmitter()
			b.connected = true
			b.isConnected = () => b.connected
			b.close = async () => {
				b.connected = false
				b.emit('disconnected')
			}
			b.newContext = async () => ({
				addInitScript: async () => {},
				clearCookies: async () => {},
				close: async () => {},
				newPage: async () => {
					const page = new EventEmitter()
					page.isClosed = () => false
					page.goto = () => new Promise((r) => (releaseGoto = r))
					return page
				},
			})
			return b
		},
	})

	const booting = bootPool.ensure('boot-a')
	// Second ensure while maxPages=1 is booting must NOT evict the booting entry.
	await assert.rejects(() => bootPool.ensure('boot-b'), /all 1 headless pages are busy/)
	assert.equal(bootPool.has('boot-a'), true, 'booting page was not evicted')

	// Closing a booting page rejects its ensure() promise immediately (not waiting for startMs).
	const t0 = performance.now()
	await bootPool.close('boot-a', 'manual cancel')
	await assert.rejects(() => booting, /headless page closed \(manual cancel\)/)
	assert.ok(performance.now() - t0 < 500, 'close() rejected booting ensure() immediately')
	releaseGoto?.()
	await bootPool.shutdown()

	// (b) closingBrowsers WeakSet: slow close() of old browser must not suppress crash recovery of new browser.
	let releaseOldClose
	const browsers2 = []
	let pool2 = null
	pool2 = createHeadless({
		enabled: true,
		port: 8893,
		token: 'test-token',
		log: () => {},
		idleMs: 1000,
		warmIdleMs: 1000,
		maxPages: 2,
		startMs: 2000,
		launcher: async () => {
			const idx = browsers2.length
			const b = new EventEmitter()
			b.connected = true
			b.closed = false
			b.isConnected = () => b.connected
			b.close = async () => {
				b.closed = true
				b.connected = false
				if (idx === 0) await new Promise((r) => (releaseOldClose = r))
				b.emit('disconnected')
			}
			b.crash = () => {
				b.connected = false
				b.emit('disconnected')
			}
			b.newContext = async () => {
				let nonce = null
				return {
					addInitScript: async (_fn, args) => {
						nonce = args[1]
					},
					clearCookies: async () => {},
					close: async () => {},
					newPage: async () => {
						const page = new EventEmitter()
						page.isClosed = () => false
						page.goto = async (url) => {
							if (url === 'about:blank') return
							const canvas = new URL(url).searchParams.get('canvas')
							const ws = new EventEmitter()
							queueMicrotask(() => pool2.claim(canvas, ws, nonce))
						}
						return page
					},
				}
			}
			browsers2.push(b)
			return b
		},
	})

	await pool2.ensure('c1')
	// Discard c1 -> triggers closeBrowserIfEmpty() on browsers2[0], which pauses on releaseOldClose.
	const closingOld = pool2.close('c1', 'discard', { discard: true })
	for (let i = 0; i < 20 && !releaseOldClose; i++) await sleep(5)
	assert.ok(releaseOldClose, 'old browser close is in flight')

	// Launch new browser browsers2[1] while browsers2[0].close() is still pending.
	await pool2.ensure('c2')
	assert.equal(browsers2.length, 2)
	const recBefore = pool2.stats().recoveries
	// Crash browsers2[1] while browsers2[0].close() is STILL in flight: must recover!
	browsers2[1].crash()
	await sleep(10)
	assert.equal(pool2.stats().recoveries, recBefore + 1, 'new browser crash recovered even while old browser close is pending')
	assert.equal(pool2.stats().activePages, 0)

	// Finishing old browser close emits disconnected on browsers2[0] -> must not trigger spurious recovery.
	releaseOldClose()
	await closingOld
	await sleep(10)
	assert.equal(pool2.stats().recoveries, recBefore + 1, 'old browser late disconnect did not trigger recovery')
	await pool2.shutdown()

	// (c) In-flight parkSlot(): closeBrowserIfEmpty() waits while parking > 0, and stale-browser slot is discarded.
	let releaseParkGoto
	const browsers3 = []
	let pool3 = null
	pool3 = createHeadless({
		enabled: true,
		port: 8893,
		token: 'test-token',
		log: () => {},
		idleMs: 1000,
		warmIdleMs: 1000,
		maxPages: 2,
		startMs: 2000,
		launcher: async () => {
			const b = new EventEmitter()
			b.connected = true
			b.closed = false
			b.isConnected = () => b.connected
			b.close = async () => {
				b.closed = true
				b.connected = false
				b.emit('disconnected')
			}
			b.crash = () => {
				b.connected = false
				b.emit('disconnected')
			}
			b.newContext = async () => {
				let nonce = null
				const ctx = {
					closed: false,
					addInitScript: async (_fn, args) => {
						nonce = args[1]
					},
					clearCookies: async () => {},
					close: async () => {
						ctx.closed = true
					},
					newPage: async () => {
						const page = new EventEmitter()
						page.isClosed = () => false
						page.goto = async (url) => {
							if (url === 'about:blank') {
								await new Promise((r) => (releaseParkGoto = r))
								return
							}
							const canvas = new URL(url).searchParams.get('canvas')
							const ws = new EventEmitter()
							queueMicrotask(() => pool3.claim(canvas, ws, nonce))
						}
						return page
					},
				}
				return ctx
			}
			browsers3.push(b)
			return b
		},
	})

	await pool3.ensure('p1')
	await pool3.ensure('p2')
	// Start parking p1 (pauses inside page.goto('about:blank') with parking === 1).
	const parkP1 = pool3.close('p1', 'idle')
	for (let i = 0; i < 20 && !releaseParkGoto; i++) await sleep(5)
	assert.ok(releaseParkGoto, 'parkSlot is awaiting about:blank')

	// Discard p2 -> pages.size === 0 and warmPool.length === 0, but parking === 1 so browser must stay open!
	await pool3.close('p2', 'discard', { discard: true })
	assert.equal(browsers3[0].closed, false, 'browser stayed open while parkSlot was in flight')
	releaseParkGoto()
	await parkP1
	assert.equal(pool3.stats().warmPages, 1, 'parked slot landed in warmPool')
	assert.equal(browsers3[0].closed, false)

	// Now test browser crash + relaunch while parkSlot is awaiting about:blank: stale slot must NOT enter warmPool.
	releaseParkGoto = null
	await pool3.ensure('p3') // reuses warm slot from browsers3[0]
	const parkP3 = pool3.close('p3', 'idle')
	for (let i = 0; i < 20 && !releaseParkGoto; i++) await sleep(5)
	browsers3[0].crash()
	await pool3.ensure('p4') // launches browsers3[1]
	assert.equal(browsers3.length, 2)
	releaseParkGoto()
	await parkP3
	assert.equal(pool3.stats().warmPages, 0, 'slot from crashed browser was discarded instead of pushed to warmPool')
	await pool3.shutdown()

	ok('headless-pool: booting eviction guard, immediate close() reject, closingBrowsers WeakSet, and parkSlot race guards')
}

// ---- 2. Server-side SVG fast path & LRU cache (server/picture-svg.mjs) ------------------------
{
	const sampleGraph = {
		tg: 1,
		groups: [{ key: 'grp', label: 'Pipeline <v1>', box: { x: 0, y: 0, w: 520, h: 180 } }],
		nodes: [
			{ key: 'a', text: 'Ingest & Parse', group: 'grp', box: { x: 24, y: 50, w: 160, h: 64 }, style: { color: 'blue', fill: 'semi', geo: 'rounded' } },
			{ key: 'b', text: 'Transform "SVG"', group: 'grp', box: { x: 310, y: 50, w: 170, h: 64 }, style: { color: 'green', fill: 'solid', geo: 'diamond' } },
			{ key: 'c', text: 'External Sink', box: { x: 600, y: 50, w: 150, h: 64 }, style: { color: 'orange', dash: 'dashed' } },
		],
		edges: [
			{ key: 'e1', from: 'a', to: 'b', label: 'fast' },
			{ key: 'e2', from: 'b', to: 'c', label: 'out' },
		],
	}

	const t0 = performance.now()
	const rendered = renderGraphSvg(sampleGraph, { title: 'Test <Canvas>', padding: 24 })
	const renderMs = performance.now() - t0
	assert.ok(rendered.svg?.startsWith('<svg '), 'produces valid SVG root')
	assert.ok(rendered.svg.includes('data-toucan-source="server-svg"'))
	assert.ok(rendered.svg.includes('<title>Test &lt;Canvas&gt;</title>'), 'XML-escapes title')
	assert.ok(rendered.svg.includes('Ingest &amp; Parse'), 'XML-escapes node text')
	assert.ok(rendered.svg.includes('Transform &quot;SVG&quot;'))
	assert.ok(rendered.width > 700 && rendered.height > 200)
	assert.equal(rendered.source, 'server-svg')

	// Keys filter includes group + children + internal edge, excludes unrelated node c
	const filtered = renderGraphSvg(sampleGraph, { keys: ['grp'] })
	assert.ok(filtered.svg.includes('Ingest &amp; Parse'))
	assert.ok(filtered.svg.includes('Transform &quot;SVG&quot;'))
	assert.equal(filtered.svg.includes('External Sink'), false)

	// Empty graph
	assert.equal(renderGraphSvg({ groups: [], nodes: [], edges: [] }).svg, null)

	// Picture cache
	const cache = createPictureCache({ maxEntries: 2 })
	assert.equal(cache.get('c1:fast:', 100), null)
	cache.set('c1:fast:', 'c1', 100, rendered)
	assert.equal(cache.get('c1:fast:', 100)?.svg, rendered.svg)
	assert.equal(cache.get('c1:fast:', 101), null, 'stale updated invalidates entry')
	cache.set('c1:fast:', 'c1', 101, rendered)
	cache.set('c2:fast:', 'c2', 200, rendered)
	cache.set('c3:fast:', 'c3', 300, rendered)
	assert.equal(cache.stats().size, 2, 'cache bounded by maxEntries')
	cache.invalidate('c3')
	assert.equal(cache.get('c3:fast:', 300), null)

	ok(`picture-svg: server SVG rendered in ${renderMs.toFixed(2)} ms, escaping, key filter, and bounded LRU cache`)
}

// ---- 3. MCP SVG-first routing & backward compatibility (lib/mcp.mjs) --------------------------
{
	const calls = []
	const cliCalls = []
	const fakeDeps = {
		ensure: async () => {},
		findProject: () => ({ canvas: 'proj' }),
		connect: ({ canvas }) => ({
			path: (sub) => `/api/canvases/${canvas}${sub}`,
			call: async (path) => {
				calls.push(path)
				if (path.includes('since=999')) return { canvas, title: 'Demo', shapes: 2, updated: 999, same: true }
				return { canvas, title: 'Demo', shapes: 2, updated: 1000, width: 320, height: 180, svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', source: 'server-svg' }
			},
		}),
		cli: async (argv) => {
			cliCalls.push(argv)
			return { out: '', pngBase64: Buffer.from('fake-png-bytes').toString('base64') }
		},
	}

	const rpc = async (method, params) => {
		let reply
		await handle({ jsonrpc: '2.0', id: 1, method, params }, (m) => (reply = m), fakeDeps)
		return reply.result
	}

	// Backward-compatible toucan_canvas_picture (no format/fast args)
	const pic1 = await rpc('tools/call', { name: 'toucan_canvas_picture', arguments: { canvas: 'demo' } })
	assert.equal(calls.at(-1), '/api/canvases/demo/picture')
	assert.equal(pic1.structuredContent.svg, '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
	assert.equal(pic1.content[0].text, 'Demo: a picture of 2 shapes')
	assert.equal(cliCalls.length, 0, 'SVG picture never spawns CLI')

	// Backward-compatible `since`
	const picSame = await rpc('tools/call', { name: 'toucan_canvas_picture', arguments: { canvas: 'demo', since: '999' } })
	assert.equal(calls.at(-1), '/api/canvases/demo/picture?since=999')
	assert.equal(picSame.structuredContent.same, true)
	assert.equal(picSame.content[0].text, 'Demo: unchanged')

	// Explicit fast: true
	await rpc('tools/call', { name: 'toucan_canvas_picture', arguments: { canvas: 'demo', fast: true } })
	assert.equal(calls.at(-1), '/api/canvases/demo/picture?fast=1')

	// Explicit format: 'png' fallback on toucan_canvas_picture
	const picPng = await rpc('tools/call', { name: 'toucan_canvas_picture', arguments: { canvas: 'demo', format: 'png' } })
	assert.equal(picPng.content[0].type, 'image')
	assert.equal(picPng.content[0].mimeType, 'image/png')
	assert.equal(cliCalls.length, 1)

	// toucan_screenshot with format: 'svg' fast path + keys
	const shotSvg = await rpc('tools/call', { name: 'toucan_screenshot', arguments: { canvas: 'demo', format: 'svg', keys: ['a', 'b'] } })
	assert.equal(calls.at(-1), '/api/canvases/demo/picture?fast=1&keys=a%2Cb')
	assert.equal(shotSvg.content[0].type, 'text')
	assert.equal(shotSvg.content[1].text, '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
	assert.equal(cliCalls.length, 1, 'SVG screenshot skips CLI rasterization')

	// toucan_screenshot default (backward compatible PNG)
	const shotPng = await rpc('tools/call', { name: 'toucan_screenshot', arguments: { canvas: 'demo' } })
	assert.equal(shotPng.content[0].type, 'image')
	assert.equal(shotPng.content[0].mimeType, 'image/png')
	assert.equal(cliCalls.length, 2)

	ok('mcp: SVG-first fast path, since/fast/keys query routing, and backward-compatible PNG fallback')
}

// ---- 4. Live server HTTP /picture fast path + /health pool stats (no browser open) ------------
{
	const home = mkdtempSync(join(tmpdir(), 'toucan-pool-home-'))
	const data = mkdtempSync(join(tmpdir(), 'toucan-pool-data-'))
	const port = await new Promise((r) => {
		const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
	})
	const env = { ...process.env, HOME: home, TOUCAN_CONFIG_DIR: join(home, '.config/toucan') }
	delete env.TOUCAN_URL
	delete env.TOUCAN_CANVAS
	delete env.TOUCAN_HEADLESS

	const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { env, stdio: ['ignore', 'pipe', 'pipe'] })
	let logs = ''
	server.stdout.on('data', (d) => (logs += d))
	server.stderr.on('data', (d) => (logs += d))
	try {
		for (let i = 0; i < 60 && !logs.includes('listening'); i++) await sleep(50)
		assert.ok(logs.includes('listening'), `server started: ${logs}`)
		const { token } = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8'))
		const api = async (path, init = {}) => {
			const res = await fetch(`http://127.0.0.1:${port}${path}`, {
				...init,
				headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
			})
			return { status: res.status, body: await res.json() }
		}

		// Health exposes headlessPool stats
		const health = await api('/api/health')
		assert.equal(health.status, 200)
		assert.equal(health.body.headless, false)
		assert.equal(typeof health.body.headlessPool.launches, 'number')
		assert.equal(typeof health.body.headlessPool.hits, 'number')
		assert.equal(typeof health.body.headlessPool.warmPages, 'number')

		// Create an Excalidraw canvas seeded with a graph (no browser tab open, no headless mode)
		const created = await api('/api/canvases', {
			method: 'POST',
			body: JSON.stringify({
				name: 'fast-svg',
				title: 'Fast SVG Canvas',
				engine: 'excalidraw',
				graph: {
					tg: 1,
					groups: [],
					nodes: [
						{ key: 'n1', text: 'Source', box: { x: 0, y: 0, w: 160, h: 64 }, style: { color: 'blue', fill: 'semi' } },
						{ key: 'n2', text: 'Target', box: { x: 260, y: 0, w: 160, h: 64 }, style: { color: 'green', fill: 'semi' } },
					],
					edges: [{ key: 'e1', from: 'n1', to: 'n2', label: 'sync' }],
				},
			}),
		})
		assert.equal(created.status, 201)

		// First /picture call: instant server-side SVG with zero browser tabs open
		const t0 = performance.now()
		const first = await api('/api/canvases/fast-svg/picture')
		const firstMs = performance.now() - t0
		assert.equal(first.status, 200)
		assert.equal(first.body.source, 'server-svg')
		assert.ok(first.body.svg?.startsWith('<svg '), 'returned SVG without any open browser tab')
		assert.ok(first.body.svg.includes('Source') && first.body.svg.includes('Target'))

		// Second /picture call: served from server picture cache
		const t1 = performance.now()
		const second = await api('/api/canvases/fast-svg/picture')
		const cachedMs = performance.now() - t1
		assert.equal(second.status, 200)
		assert.equal(second.body.cached, true)
		assert.equal(second.body.svg, first.body.svg)

		// Third /picture call with ?since=<updated>: unchanged
		const same = await api(`/api/canvases/fast-svg/picture?since=${first.body.updated}`)
		assert.equal(same.status, 200)
		assert.equal(same.body.same, true)

		ok(`server /picture: no-tab SVG fast path (${firstMs.toFixed(1)} ms cold, ${cachedMs.toFixed(1)} ms cached) + /health headlessPool stats`)
	} finally {
		server.kill('SIGTERM')
		await new Promise((r) => server.once('exit', r))
		rmSync(home, { recursive: true, force: true })
		rmSync(data, { recursive: true, force: true })
	}
}
