// Repeatable pan/zoom FPS benchmark for a 130+ node architecture canvas at 25% zoom.
// Measures requestAnimationFrame frame times (mean, p50, p95, p99, max, FPS) in headless Chromium.
//
//   npm run build && node scripts/bench-fps.mjs [--nodes 136] [--zoom 0.25] [--frames 90] [--json]
//
// Uses a throwaway HOME and data directory (never touches ~/.config/toucan).

import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!existsSync(join(ROOT, 'dist/index.html'))) {
	console.error('error: dist/index.html missing — run `npm run build` first')
	process.exit(1)
}

const arg = (name, fallback) => {
	const i = process.argv.indexOf(name)
	return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback
}
const NODE_COUNT = Math.max(130, Number(arg('--nodes', '136')) || 136)
const ZOOM = Math.max(0.1, Math.min(2, Number(arg('--zoom', '0.25')) || 0.25))
const FRAMES = Math.max(30, Number(arg('--frames', '90')) || 90)
const JSON_OUT = process.argv.includes('--json')

const { chromium } = await import('playwright-core')

/** Build a deterministic 130+ node multi-frame architecture graph mixing kit cards and geo boxes. */
function buildLargeGraph(totalNodes) {
	const DOMAINS = 8
	const perDomain = Math.ceil(totalNodes / DOMAINS)
	const domainCols = 4
	const nodesPerRow = 4
	const nodeW = 240
	const nodeH = 110
	const gapX = 48
	const gapY = 44
	const padX = 48
	const padY = 64
	const frameGapX = 140
	const frameGapY = 140

	const rowsPerDomain = Math.ceil(perDomain / nodesPerRow)
	const frameW = padX * 2 + nodesPerRow * nodeW + (nodesPerRow - 1) * gapX
	const frameH = padY + 48 + rowsPerDomain * nodeH + (rowsPerDomain - 1) * gapY

	const groups = []
	const nodes = []
	const edges = []
	const tones = ['default', 'blue', 'green', 'violet', 'orange']
	const colors = ['blue', 'green', 'violet', 'orange', 'grey']

	let created = 0
	for (let d = 0; d < DOMAINS && created < totalNodes; d++) {
		const dc = d % domainCols
		const dr = Math.floor(d / domainCols)
		const fx = dc * (frameW + frameGapX)
		const fy = dr * (frameH + frameGapY)
		const gKey = `domain-${d + 1}`
		groups.push({
			key: gKey,
			label: `Domain ${d + 1}`,
			box: { x: fx, y: fy, w: frameW, h: frameH },
		})

		const domainNodes = []
		for (let i = 0; i < perDomain && created < totalNodes; i++) {
			const nc = i % nodesPerRow
			const nr = Math.floor(i / nodesPerRow)
			const x = fx + padX + nc * (nodeW + gapX)
			const y = fy + padY + nr * (nodeH + gapY)
			const key = `svc-${created + 1}`
			const useKit = created % 2 === 0
			const node = useKit
				? {
						key,
						group: gKey,
						box: { x, y, w: nodeW, h: nodeH },
						kit: {
							id: created % 4 === 0 ? 'panel' : 'card',
							tone: tones[created % tones.length],
							fields:
								created % 4 === 0
									? {
											step: String(created + 1),
											title: `Service ${created + 1}`,
											subtitle: `Domain ${d + 1} worker`,
											tiles: ['http', 'queue', 'db'],
										}
									: {
											title: `Service ${created + 1}`,
											body: `Handles stage ${i + 1} pipeline traffic in Domain ${d + 1}.`,
										},
						},
					}
				: {
						key,
						group: gKey,
						text: `Node ${created + 1}\nDomain ${d + 1}`,
						box: { x, y, w: nodeW, h: nodeH },
						style: { geo: 'rounded', color: colors[created % colors.length], fill: 'semi', size: 's' },
					}
			nodes.push(node)
			domainNodes.push(key)
			if (i > 0) {
				edges.push({ from: domainNodes[i - 1], to: key, style: { color: 'grey' } })
			}
			created++
		}
		if (d > 0 && domainNodes.length) {
			const prevAnchor = `svc-${Math.max(1, created - domainNodes.length)}`
			edges.push({ from: prevAnchor, to: domainNodes[0], label: 'sync', style: { color: 'blue' } })
		}
	}

	return { tg: 1, groups, nodes, edges }
}

function summarizeDeltas(deltas) {
	const sorted = [...deltas].sort((a, b) => a - b)
	const n = sorted.length
	const pct = (p) => sorted[Math.min(n - 1, Math.floor(p * (n - 1)))]
	const sum = deltas.reduce((s, v) => s + v, 0)
	const meanMs = sum / n
	const p50Ms = pct(0.5)
	const p95Ms = pct(0.95)
	const p99Ms = pct(0.99)
	const maxMs = sorted[n - 1]
	const over16 = deltas.filter((d) => d > 16.67).length
	const over33 = deltas.filter((d) => d > 33.33).length
	return {
		samples: n,
		meanMs: Number(meanMs.toFixed(2)),
		p50Ms: Number(p50Ms.toFixed(2)),
		p95Ms: Number(p95Ms.toFixed(2)),
		p99Ms: Number(p99Ms.toFixed(2)),
		maxMs: Number(maxMs.toFixed(2)),
		fps: Number((1000 / meanMs).toFixed(1)),
		p95Fps: Number((1000 / p95Ms).toFixed(1)),
		over16ms: over16,
		over33ms: over33,
	}
}

const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), platform() === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright')
const home = mkdtempSync(join(tmpdir(), 'toucan-bench-home-'))
const data = mkdtempSync(join(tmpdir(), 'toucan-bench-data-'))
const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
})
const env = { ...process.env, HOME: home, PLAYWRIGHT_BROWSERS_PATH: browsers }
for (const k of ['TOUCAN_URL', 'TOUCAN_CANVAS', 'TOUCAN_AGENT', 'TOUCAN_TOKEN', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete env[k]

const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))
for (let i = 0; i < 60 && !serverLog.includes('listening'); i++) await new Promise((r) => setTimeout(r, 100))
if (!serverLog.includes('listening')) {
	server.kill()
	throw new Error(`toucan server failed to start:\n${serverLog}`)
}

const run = promisify(execFile)
const toucan = (...args) => run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), '--server', `http://127.0.0.1:${port}`, ...args], { env, maxBuffer: 64 << 20 })

let browser
try {
	const token = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8')).token
	await toucan('new', 'bench')
	await toucan('--canvas', 'bench', 'meta', '--palette', 'diagram')

	const graph = buildLargeGraph(NODE_COUNT)
	const graphFile = join(home, 'large-canvas.tg.json')
	writeFileSync(graphFile, JSON.stringify(graph))

	const launchCandidates = [
		() => chromium.launch({ headless: true }),
		() => (existsSync('/usr/bin/google-chrome') ? chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome' }) : Promise.reject(new Error('no google-chrome'))),
		() => (existsSync('/usr/bin/chromium') ? chromium.launch({ headless: true, executablePath: '/usr/bin/chromium' }) : Promise.reject(new Error('no chromium'))),
	]
	let lastErr
	for (const fn of launchCandidates) {
		try {
			browser = await fn()
			break
		} catch (e) {
			lastErr = e
		}
	}
	if (!browser) throw lastErr

	const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
	const page = await context.newPage()
	await page.goto(`http://127.0.0.1:${port}/?canvas=bench#token=${token}`, { waitUntil: 'domcontentloaded' })
	await page.waitForFunction(() => Boolean(window.editor && window.toucan), { timeout: 15000 })

	await toucan('--canvas', 'bench', 'import', graphFile, '--move')
	await page.waitForFunction((want) => window.editor.getCurrentPageShapes().length >= want, NODE_COUNT, { timeout: 20000 })

	// Settle at target zoom (25%) and measure scene stats.
	const sceneInfo = await page.evaluate(async (targetZoom) => {
		const editor = window.editor
		const bounds = editor.getCurrentPageBounds()
		const cx = bounds ? bounds.x + bounds.w / 2 : 0
		const cy = bounds ? bounds.y + bounds.h / 2 : 0
		editor.setCamera({ x: -cx + 720 / targetZoom, y: -cy + 450 / targetZoom, z: targetZoom }, { animation: { duration: 0 } })
		await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
		const shapes = editor.getCurrentPageShapes()
		const counts = { total: shapes.length, kit: 0, geo: 0, frame: 0, arrow: 0 }
		for (const s of shapes) if (s.type in counts) counts[s.type]++
		const svgNodes = document.querySelectorAll('.tl-shape svg *').length
		const domShapes = document.querySelectorAll('.tl-shape').length
		let renderer = 'unknown'
		try {
			const c = document.createElement('canvas')
			const gl = c.getContext('webgl') || c.getContext('experimental-webgl')
			const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info')
			if (gl && dbg) renderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
		} catch {}
		return { counts, domShapes, svgNodes, zoom: Number(editor.getZoomLevel().toFixed(3)), renderer }
	}, ZOOM)

	// Phase 1: Continuous pan at 25% zoom via editor.setCamera per animation frame.
	const panDeltas = await page.evaluate(async ({ targetZoom, frames }) => {
		const editor = window.editor
		const startCam = editor.getCamera()
		const deltas = []
		let prev = performance.now()
		for (let i = 0; i < frames + 10; i++) {
			await new Promise((r) => requestAnimationFrame(r))
			const now = performance.now()
			if (i >= 10) deltas.push(now - prev) // skip 10 warmup frames
			prev = now
			const angle = (i / frames) * Math.PI * 2
			editor.setCamera(
				{
					x: startCam.x + Math.cos(angle) * 600,
					y: startCam.y + Math.sin(angle) * 350,
					z: targetZoom,
				},
				{ animation: { duration: 0 } },
			)
		}
		editor.setCamera(startCam, { animation: { duration: 0 } })
		return deltas
	}, { targetZoom: ZOOM, frames: FRAMES })

	// Phase 2: Zoom sweep crossing the 0.35 LOD threshold (0.20 <-> 0.55).
	const zoomDeltas = await page.evaluate(async ({ frames }) => {
		const editor = window.editor
		const startCam = editor.getCamera()
		const deltas = []
		let prev = performance.now()
		for (let i = 0; i < frames + 10; i++) {
			await new Promise((r) => requestAnimationFrame(r))
			const now = performance.now()
			if (i >= 10) deltas.push(now - prev)
			prev = now
			const t = (Math.sin((i / frames) * Math.PI * 2) + 1) / 2
			const z = 0.2 + t * 0.35
			editor.setCamera({ x: startCam.x, y: startCam.y, z }, { animation: { duration: 0 } })
		}
		editor.setCamera(startCam, { animation: { duration: 0 } })
		return deltas
	}, { frames: FRAMES })

	// Phase 3: Real wheel-pan input at 25% zoom (measures full pointer/wheel -> render loop).
	await page.mouse.move(720, 450)
	const wheelPromise = page.evaluate(async (frames) => {
		const deltas = []
		let prev = performance.now()
		for (let i = 0; i < frames; i++) {
			await new Promise((r) => requestAnimationFrame(r))
			const now = performance.now()
			if (i > 0) deltas.push(now - prev)
			prev = now
		}
		return deltas
	}, Math.min(FRAMES, 60))
	for (let i = 0; i < 30; i++) {
		const dir = i < 15 ? 1 : -1
		await page.mouse.wheel(dir * 90, dir * 45)
		await new Promise((r) => setTimeout(r, 16))
	}
	const wheelDeltas = await wheelPromise

	const report = {
		config: { nodes: NODE_COUNT, zoom: ZOOM, frames: FRAMES, viewport: '1440x900' },
		scene: sceneInfo,
		pan25pct: summarizeDeltas(panDeltas),
		zoomSweep: summarizeDeltas(zoomDeltas),
		wheelPan25pct: summarizeDeltas(wheelDeltas),
	}

	if (JSON_OUT) {
		console.log(JSON.stringify(report, null, 2))
	} else {
		console.log(`Toucan FPS Benchmark (${report.config.nodes} nodes, ${report.scene.counts.total} total shapes @ ${Math.round(ZOOM * 100)}% zoom)`)
		console.log(`  scene:    ${report.scene.counts.kit} kits, ${report.scene.counts.geo} geo, ${report.scene.counts.frame} frames, ${report.scene.counts.arrow} arrows`)
		console.log(`  dom@25%:  ${report.scene.domShapes} .tl-shape nodes, ${report.scene.svgNodes} SVG child elements`)
		console.log(`  renderer: ${report.scene.renderer}`)
		for (const [name, s] of [
			['pan@25%     ', report.pan25pct],
			['zoom-sweep  ', report.zoomSweep],
			['wheel-pan25%', report.wheelPan25pct],
		]) {
			console.log(
				`  ${name}: ${s.fps} FPS (mean ${s.meanMs}ms | p50 ${s.p50Ms}ms | p95 ${s.p95Ms}ms [${s.p95Fps} FPS] | p99 ${s.p99Ms}ms | max ${s.maxMs}ms | >16.7ms: ${s.over16ms}/${s.samples}, >33.3ms: ${s.over33ms}/${s.samples})`,
			)
		}
	}
} finally {
	await browser?.close().catch(() => {})
	server.kill('SIGTERM')
	rmSync(home, { recursive: true, force: true })
	rmSync(data, { recursive: true, force: true })
}
