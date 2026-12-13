// Headless pages let background commands use their own editor in Chromium (Playwright). The page
// runs the normal app, so its edits sync like anyone else's. It registers on /ws/canvas and parks
// in a bounded warm pool after sitting idle, avoiding cold Chromium launches across canvases.
//
// Opt-in (--headless / TOUCAN_HEADLESS=1). playwright-core is an optional dependency: without it,
// or without its Chromium, the server runs as before and exec says why it can't go headless.
//
// The token reaches the page through an init script that puts it in the page's localStorage (an
// in-memory, throwaway browser context), never through a URL. Each pooled page also gets a random
// nonce that its relay socket presents, so the server knows which socket is the page it launched.

import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'

const IDLE_MS = Number(process.env.TOUCAN_HEADLESS_IDLE ?? 120) * 1000
const WARM_IDLE_MS = Number(process.env.TOUCAN_HEADLESS_WARM_IDLE ?? process.env.TOUCAN_HEADLESS_IDLE ?? 120) * 1000
const MAX = Number(process.env.TOUCAN_HEADLESS_MAX ?? 2)
const START_MS = 30000

// Browsers a machine may already have, so that most people never download one.
function systemBrowsers({ platform = process.platform, env = process.env } = {}) {
	if (platform === 'darwin') return ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'].map((a) => `/Applications/${a}.app/Contents/MacOS/${a}`)
	if (platform === 'win32') {
		const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
		return roots.flatMap((r) => ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].map((p) => join(r, p)))
	}
	const dirs = (env.PATH ?? '').split(delimiter).filter(Boolean)
	return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].flatMap((n) => dirs.map((d) => join(d, n)))
}

/** Start headless Chromium: Playwright's own if it was downloaded, otherwise whichever Chromium-family browser is here. */
export async function launchBrowser(pw) {
	// The server decides when the browser goes: on a signal it first waits for the page's last edits to arrive.
	const opts = { headless: true, args: ['--disable-dev-shm-usage'], handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false }
	let first
	try {
		return { browser: await pw.chromium.launch(opts), how: "Playwright's Chromium" }
	} catch (e) {
		first = e
	}
	for (const executablePath of systemBrowsers().filter((p) => existsSync(p))) {
		try {
			return { browser: await pw.chromium.launch({ ...opts, executablePath }), how: executablePath }
		} catch {} // try the next one
	}
	throw new Error(`no browser for headless mode (${String(first.message ?? first).split('\n')[0]}). Install Chrome or Chromium, or run \`toucan setup --browser\`.`)
}

export function createHeadless({
	enabled,
	port,
	token,
	log = console.log,
	idleMs = IDLE_MS,
	warmIdleMs = WARM_IDLE_MS,
	maxPages = MAX,
	max,
	startMs = START_MS,
	launcher,
} = {}) {
	const limit = Math.max(1, Number(max ?? maxPages) || MAX)
	const activeIdleMs = Math.max(1, Number(idleMs) || IDLE_MS)
	const poolIdleMs = Math.max(1, Number(warmIdleMs ?? activeIdleMs) || activeIdleMs)
	const bootTimeoutMs = Math.max(1, Number(startMs) || START_MS)

	const pages = new Map() // canvas -> { nonce, slot, ready: Promise<ws>, settle, ws, timer, last, busy }
	const warmPool = [] // [{ context, page, nonce, dead, timer, parkedAt, browser }]
	let browser // Promise<Browser>, shared by active and warm pooled pages
	let activeBrowser = null // resolved Browser instance
	const closingBrowsers = new WeakSet()
	let parking = 0
	let shuttingDown = false

	const metrics = {
		launches: 0,
		hits: 0,
		misses: 0,
		evictions: 0,
		recoveries: 0,
	}

	function removeWarmSlot(slot) {
		const idx = warmPool.indexOf(slot)
		if (idx !== -1) warmPool.splice(idx, 1)
		if (slot.timer) {
			clearTimeout(slot.timer)
			slot.timer = null
		}
	}

	async function destroySlot(slot) {
		if (!slot) return
		slot.dead = true
		removeWarmSlot(slot)
		await slot.context?.close?.().catch(() => {})
	}

	async function closeBrowserIfEmpty() {
		if (pages.size || warmPool.length || parking || !browser) return
		const pending = browser
		browser = undefined
		activeBrowser = null
		const b = await pending.catch(() => null)
		if (!b) return
		if (activeBrowser === b) activeBrowser = null
		closingBrowsers.add(b)
		await b.close?.().catch(() => {})
	}

	function onBrowserDisconnected(b) {
		if (closingBrowsers.has(b) || activeBrowser !== b) return
		activeBrowser = null
		if (browser) {
			browser = undefined
			if (!shuttingDown) {
				metrics.recoveries++
				log('headless: browser disconnected, will relaunch on next request')
			}
			const staleWarm = warmPool.splice(0)
			for (const slot of staleWarm) {
				slot.dead = true
				if (slot.timer) clearTimeout(slot.timer)
			}
			for (const [canvas, p] of [...pages]) {
				p.settle?.reject?.(new Error('headless browser disconnected'))
				close(canvas, 'browser disconnected', { discard: true })
			}
		}
	}

	async function launch() {
		let b
		if (launcher) {
			b = await launcher()
		} else {
			let pw
			try {
				pw = await import('playwright-core')
			} catch {
				throw new Error('headless mode needs playwright-core, an optional dependency that is missing here: reinstall toucan with optional dependencies')
			}
			b = (await launchBrowser(pw)).browser
		}
		metrics.launches++
		activeBrowser = b
		b.on?.('disconnected', () => onBrowserDisconnected(b))
		return b
	}

	async function getBrowser() {
		if (activeBrowser && activeBrowser.isConnected?.() === false) {
			activeBrowser = null
			browser = undefined
			metrics.recoveries++
		}
		if (!browser) {
			const pending = launch().catch((e) => {
				if (browser === pending) browser = undefined
				throw e
			})
			browser = pending
		}
		return browser
	}

	async function createSlot(b) {
		const nonce = randomBytes(12).toString('hex')
		const context = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
		// Registered once per context: clears previous canvas storage before every navigation and injects auth + nonce.
		await context.addInitScript(([t, n]) => {
			try {
				localStorage.clear()
				sessionStorage.clear()
				localStorage.setItem('toucan.token', t)
			} catch {}
			window.__toucanHeadless = n
		}, [token, nonce])
		const page = await context.newPage()
		const slot = { context, page, nonce, dead: false, timer: null, parkedAt: 0, browser: b, canvas: null }
		page.on?.('pageerror', (e) => log(`headless ${slot.canvas ?? 'pool'}: ${e.message}`))
		page.on?.('crash', () => {
			if (slot.dead) return
			slot.dead = true
			if (!shuttingDown) metrics.recoveries++
			log(`headless: page crashed (${slot.canvas ?? 'warm pool'})`)
			const boundCanvas = slot.canvas
			if (boundCanvas && pages.get(boundCanvas)?.slot === slot) {
				pages.get(boundCanvas)?.settle?.reject?.(new Error(`headless page on "${boundCanvas}" crashed`))
				close(boundCanvas, 'page crashed', { discard: true })
			} else {
				destroySlot(slot).then(() => closeBrowserIfEmpty())
			}
		})
		page.on?.('close', () => {
			if (slot.dead) return
			slot.dead = true
			const boundCanvas = slot.canvas
			if (boundCanvas && pages.get(boundCanvas)?.slot === slot) {
				pages.get(boundCanvas)?.settle?.reject?.(new Error(`headless page on "${boundCanvas}" closed`))
				close(boundCanvas, 'page closed', { discard: true })
			} else {
				removeWarmSlot(slot)
			}
		})
		return slot
	}

	async function acquireSlot(b) {
		while (warmPool.length) {
			const slot = warmPool.pop()
			if (slot.timer) {
				clearTimeout(slot.timer)
				slot.timer = null
			}
			const usable = !slot.dead && slot.browser === b && !slot.page?.isClosed?.()
			if (usable) {
				metrics.hits++
				return slot
			}
			await destroySlot(slot)
		}
		metrics.misses++
		return createSlot(b)
	}

	async function parkSlot(slot) {
		if (!slot) return
		slot.canvas = null
		parking++
		let parked = false
		try {
			if (shuttingDown || slot.dead || slot.page?.isClosed?.() || slot.browser !== activeBrowser || warmPool.length >= limit) {
				await destroySlot(slot)
				return
			}
			try {
				// Reset page state cleanly between canvases: disconnects old WebSockets and clears app state.
				await slot.page.goto('about:blank')
				await slot.context.clearCookies?.().catch(() => {})
			} catch {
				metrics.recoveries++
				await destroySlot(slot)
				return
			}
			if (shuttingDown || slot.dead || slot.page?.isClosed?.() || slot.browser !== activeBrowser || warmPool.length >= limit) {
				await destroySlot(slot)
				return
			}
			slot.parkedAt = Date.now()
			slot.timer = setTimeout(() => {
				metrics.evictions++
				log('headless: evicted idle warm page')
				destroySlot(slot).then(() => closeBrowserIfEmpty())
			}, poolIdleMs)
			slot.timer.unref?.()
			warmPool.push(slot)
			parked = true
		} finally {
			parking--
			if (!parked) await closeBrowserIfEmpty()
		}
	}

	async function close(canvas, why = 'idle', { discard = false } = {}) {
		const p = pages.get(canvas)
		if (!p) return
		pages.delete(canvas)
		clearTimeout(p.timer)
		p.timer = null
		if (!p.ws) p.settle?.reject?.(new Error(`headless page closed (${why})`))
		const slot = p.slot
		p.slot = null
		if (why === 'idle' || why === 'making room') metrics.evictions++
		const shouldDiscard = discard || shuttingDown || why === 'server stopping' || why === 'failed to start' || why === 'page crashed' || why === 'page closed' || why === 'browser disconnected' || why === 'socket closed'
		if (slot) {
			if (shouldDiscard) {
				await destroySlot(slot)
			} else {
				await parkSlot(slot)
			}
		}
		log(`headless: ${shouldDiscard ? 'closed' : 'parked'} ${canvas} (${why})`)
		if (shouldDiscard) await closeBrowserIfEmpty()
	}

	/** Keep the page while it is used; park it in the warm pool after activeIdleMs of inactivity. */
	function touch(canvas, busy) {
		const p = pages.get(canvas)
		if (!p) return
		p.last = Date.now()
		p.busy = Math.max(0, p.busy + (busy ? 1 : -1))
		clearTimeout(p.timer)
		p.timer = null
		if (!p.busy) {
			p.timer = setTimeout(() => close(canvas, 'idle'), activeIdleMs)
			p.timer.unref?.()
		}
	}

	/** The headless page's relay socket on `canvas`, reusing an active or warm pooled page when available. */
	function ensure(canvas) {
		if (!enabled) return Promise.reject(new Error('headless mode is off (start the server with --headless or TOUCAN_HEADLESS=1)'))
		if (shuttingDown) return Promise.reject(new Error('headless pool is shutting down'))
		if (pages.has(canvas)) {
			metrics.hits++
			return pages.get(canvas).ready
		}
		let evicted = Promise.resolve()
		if (pages.size >= limit) {
			// Make room by parking the least recently used idle page back into the warm pool; refuse if every page is working.
			const idle = [...pages].filter(([, p]) => p.ws && !p.busy).sort((a, b) => a[1].last - b[1].last)[0]
			if (!idle) return Promise.reject(new Error(`all ${limit} headless pages are busy (TOUCAN_HEADLESS_MAX); try again shortly or open the canvas in a browser`))
			evicted = close(idle[0], 'making room')
		}
		const p = { nonce: null, slot: null, busy: 0, last: Date.now(), timer: null }
		let settle
		p.ready = new Promise((resolve, reject) => (settle = { resolve, reject }))
		p.ready.catch(() => {})
		p.settle = settle
		pages.set(canvas, p)
		const started = Date.now()
		const fail = (e) => {
			settle.reject(e)
			close(canvas, 'failed to start', { discard: true })
		}
		const deadline = setTimeout(() => fail(new Error(`headless page on "${canvas}" did not come up within ${bootTimeoutMs / 1000}s`)), bootTimeoutMs)
		deadline.unref?.()
		p.ready.then(() => (clearTimeout(deadline), log(`headless: opened ${canvas} in ${Date.now() - started} ms`)), () => clearTimeout(deadline))
		;(async () => {
			await evicted
			const b = await getBrowser()
			if (pages.get(canvas) !== p) return
			const slot = await acquireSlot(b)
			if (pages.get(canvas) !== p) {
				await parkSlot(slot)
				return
			}
			slot.canvas = canvas
			p.slot = slot
			p.nonce = slot.nonce
			await slot.page.goto(`http://127.0.0.1:${port}/?canvas=${encodeURIComponent(canvas)}`)
		})().catch((e) => {
			fail(e)
		})
		return p.ready
	}

	/** Called for every /ws/canvas socket; true when it is one of our pages (it is then marked `headless`). */
	function claim(canvas, ws, nonce) {
		const p = pages.get(canvas)
		if (!nonce || !p || p.nonce !== nonce) return false
		ws.headless = true
		p.ws = ws
		ws.on('close', () => pages.get(canvas) === p && close(canvas, 'socket closed', { discard: true }))
		p.settle.resolve(ws)
		touch(canvas, false)
		return true
	}

	const shutdown = async () => {
		shuttingDown = true
		try {
			await Promise.all([...pages.keys()].map((c) => close(c, 'server stopping', { discard: true })))
			const pooled = warmPool.splice(0)
			await Promise.all(pooled.map((slot) => destroySlot(slot)))
			await closeBrowserIfEmpty()
		} finally {
			shuttingDown = false
		}
	}

	const stats = () => ({
		enabled: !!enabled,
		launches: metrics.launches,
		hits: metrics.hits,
		misses: metrics.misses,
		activePages: pages.size,
		warmPages: warmPool.length,
		maxPages: limit,
		idleMs: activeIdleMs,
		warmIdleMs: poolIdleMs,
		evictions: metrics.evictions,
		recoveries: metrics.recoveries,
	})

	return { enabled, ensure, claim, touch, close, shutdown, stats, has: (canvas) => pages.has(canvas), idleMs: activeIdleMs, warmIdleMs: poolIdleMs, max: limit, maxPages: limit }
}
