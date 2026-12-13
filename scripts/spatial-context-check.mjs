// Regression checks for lib/spatial-context.mjs, GET /api/canvases/:canvas/spatial-context,
// and the toucan_spatial_context MCP tool.
//   node scripts/spatial-context-check.mjs

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSpatialContext, directionFromViewport, parseViewportParam } from '../lib/spatial-context.mjs'
import { handle as mcpHandle } from '../lib/mcp.mjs'
import { toExcalidrawElements } from '../lib/tg.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// ---- 1. Viewport parsing & in-viewport simplification / reading order / maxInViewport / margin ----
{
	assert.deepEqual(parseViewportParam('10,20,800,600'), { x: 10, y: 20, w: 800, h: 600 })
	assert.deepEqual(parseViewportParam({ x: -50, y: 0, width: 400, height: 300 }), { x: -50, y: 0, w: 400, h: 300 })
	assert.equal(parseViewportParam(''), null)
	assert.equal(parseViewportParam(null), null)
	assert.throws(() => parseViewportParam('10,20,0,600'), RangeError)
	assert.throws(() => parseViewportParam('10,20,-5,600'), RangeError)
	assert.throws(() => parseViewportParam('bad,viewport'), RangeError)

	const graph = {
		tg: 1,
		groups: [{ key: 'core', label: 'Core Flow', box: { x: 0, y: 0, w: 700, h: 500 } }],
		nodes: [
			{ key: 'b2', text: 'Second   row\nright', group: 'core', box: { x: 300.4, y: 220.6, w: 150.2, h: 60.4 }, style: { geo: 'diamond', color: 'blue', fill: 'semi' }, meta: { huge: 'omitted' } },
			{ key: 'a2', text: 'First row right', group: 'core', box: { x: 320, y: 40, w: 140, h: 50 }, style: { geo: 'ellipse' } },
			{ key: 'a1', text: 'First row left', group: 'core', box: { x: 40, y: 40, w: 140, h: 50 }, style: { geo: 'rectangle' } },
			{ key: 'b1', text: 'Second row left', group: 'core', box: { x: 40, y: 220, w: 140, h: 50 }, style: { geo: 'note' } },
			{ key: 'fringe', text: 'Just outside right edge', box: { x: 830, y: 100, w: 120, h: 50 } },
		],
		edges: [
			{ key: 'e1', from: 'a1', to: 'a2', label: 'next' },
			{ key: 'e2', from: 'a2', to: 'fringe', label: 'offscreen' },
		],
	}

	const ctx = buildSpatialContext(graph, { viewport: { x: 0, y: 0, w: 800, h: 600 } })
	assert.deepEqual(
		ctx.inViewport.map((s) => s.key),
		['a1', 'a2', 'b1', 'b2'],
		'inViewport sorted by reading order (y, then x, then key)',
	)
	assert.deepEqual(ctx.inViewport[0], {
		key: 'a1',
		type: 'rectangle',
		text: 'First row left',
		x: 40,
		y: 40,
		w: 140,
		h: 50,
		group: 'core',
	})
	assert.equal(ctx.inViewport[3].type, 'diamond')
	assert.equal(ctx.inViewport[3].text, 'Second row right', 'whitespace collapsed in simplified text')
	assert.equal('meta' in ctx.inViewport[3], false, 'verbose metadata stripped from simplified shape')
	assert.deepEqual(ctx.edges, [{ from: 'a1', to: 'a2', label: 'next' }], 'only in-viewport edges included')
	assert.deepEqual(ctx.metrics, {
		inViewportCount: 4,
		inViewportTotal: 4,
		inViewportTruncated: 0,
		offViewportCount: 1,
		clusterCount: 1,
		totalShapes: 5,
	})

	// maxInViewport caps inViewport deterministically
	const capped = buildSpatialContext(graph, { viewport: { x: 0, y: 0, w: 800, h: 600 }, maxInViewport: 2 })
	assert.deepEqual(capped.inViewport.map((s) => s.key), ['a1', 'a2'])
	assert.equal(capped.metrics.inViewportCount, 2)
	assert.equal(capped.metrics.inViewportTotal, 4)
	assert.equal(capped.metrics.inViewportTruncated, 2)

	// margin includes fringe shape
	const withMargin = buildSpatialContext(graph, { viewport: { x: 0, y: 0, w: 800, h: 600 }, margin: 50 })
	assert.equal(withMargin.metrics.inViewportCount, 5)
	assert.equal(withMargin.metrics.offViewportCount, 0)
	assert.equal(withMargin.offViewportClusters.length, 0)
	console.log('ok  buildSpatialContext: simplification, reading order, maxInViewport, margin')
}

// ---- 2. 8-direction off-viewport cluster map (frame/group first, spatial proximity for ungrouped) ----
{
	const viewport = { x: 0, y: 0, w: 800, h: 600 } // center (400, 300)
	const dirCases = [
		['N', 340, -700],
		['NE', 1300, -600],
		['E', 1400, 260],
		['SE', 1300, 1200],
		['S', 340, 1300],
		['SW', -600, 1200],
		['W', -700, 260],
		['NW', -600, -600],
	]
	for (const [expected, x, y] of dirCases) {
		assert.equal(directionFromViewport({ x, y, w: 120, h: 60 }, viewport), expected, `direction ${expected}`)
	}

	const nodes = [
		{ key: 'center-1', text: 'Focus card', box: { x: 300, y: 240, w: 200, h: 80 } },
		// Grouped off-viewport shapes in N and E
		{ key: 'n-1', text: 'North A', group: 'grp-north', box: { x: 320, y: -700, w: 120, h: 50 } },
		{ key: 'n-2', text: 'North B', group: 'grp-north', box: { x: 470, y: -700, w: 120, h: 50 } },
		{ key: 'e-1', text: 'East A', group: 'grp-east', box: { x: 1400, y: 240, w: 120, h: 50 } },
		{ key: 'e-2', text: 'East B', group: 'grp-east', box: { x: 1560, y: 310, w: 120, h: 50 } },
		// Ungrouped proximity pair in NE (within radius 250)
		{ key: 'ne-1', text: 'NE alpha', box: { x: 1300, y: -600, w: 120, h: 50 } },
		{ key: 'ne-2', text: 'NE beta', box: { x: 1460, y: -560, w: 120, h: 50 } },
		// Remaining 5 compass directions as ungrouped singletons
		{ key: 'se-1', text: 'SE node', box: { x: 1300, y: 1200, w: 120, h: 50 } },
		{ key: 's-1', text: 'S node', box: { x: 340, y: 1300, w: 120, h: 50 } },
		{ key: 'sw-1', text: 'SW node', box: { x: -600, y: 1200, w: 120, h: 50 } },
		{ key: 'w-1', text: 'W node', box: { x: -700, y: 260, w: 120, h: 50 } },
		{ key: 'nw-1', text: 'NW node', box: { x: -600, y: -600, w: 120, h: 50 } },
	]
	const groups = [
		{ key: 'grp-north', label: 'North Roadmap' },
		{ key: 'grp-east', label: 'East Backlog' },
	]

	const ctxA = buildSpatialContext({ groups, nodes }, { viewport, clusterRadius: 250 })
	const ctxB = buildSpatialContext({ groups, nodes: nodes.slice().reverse() }, { viewport, clusterRadius: 250 })
	assert.deepEqual(ctxA, ctxB, 'buildSpatialContext is deterministic regardless of input node order')

	assert.equal(ctxA.metrics.inViewportCount, 1)
	assert.equal(ctxA.metrics.offViewportCount, 11)
	assert.equal(ctxA.metrics.clusterCount, 8)
	assert.deepEqual(
		ctxA.offViewportClusters.map((c) => c.direction),
		['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
		'all 8 directions present and sorted in compass order',
	)

	const north = ctxA.offViewportClusters.find((c) => c.id === 'group:grp-north')
	assert.ok(north)
	assert.equal(north.label, 'North Roadmap')
	assert.equal(north.count, 2)
	assert.deepEqual(north.sampleKeys, ['n-1', 'n-2'])
	assert.deepEqual(north.bounds, { x: 320, y: -700, w: 270, h: 50 })

	const ne = ctxA.offViewportClusters.find((c) => c.direction === 'NE')
	assert.ok(ne)
	assert.equal(ne.count, 2)
	assert.deepEqual(ne.sampleKeys, ['ne-1', 'ne-2'])
	assert.match(ne.label, /NE alpha \(\+1\)/)
	console.log('ok  buildSpatialContext: 8-direction cluster map, group-first & proximity clustering, determinism')
}

// ---- 3. Token-saving compression on 100+ shapes ----
{
	const groups = []
	const nodes = []
	// 8 shapes inside viewport (0, 0, 900, 600)
	for (let i = 0; i < 8; i++) {
		nodes.push({
			key: `vp-${i}`,
			text: `Active node ${i}: concise architecture step`,
			box: { x: 40 + (i % 4) * 200, y: 40 + Math.floor(i / 4) * 180, w: 160, h: 70 },
			style: { geo: 'rectangle', color: 'blue', fill: 'semi', size: 'm', dash: 'solid' },
			meta: { owner: 'platform', notes: 'extra verbose metadata that would waste prompt tokens'.repeat(3) },
		})
	}
	// 120 off-viewport shapes across 6 frames (20 each)
	const offsets = [
		['north-frame', 'North Specs', 0, -1800],
		['east-frame', 'East Services', 2000, 0],
		['se-frame', 'Southeast Analytics', 2000, 1600],
		['south-frame', 'South Archive', 0, 1800],
		['west-frame', 'West Legacy', -2000, 0],
		['nw-frame', 'Northwest Research', -2000, -1600],
	]
	for (const [gKey, gLabel, ox, oy] of offsets) {
		groups.push({ key: gKey, label: gLabel })
		for (let j = 0; j < 20; j++) {
			nodes.push({
				key: `${gKey}-n${j}`,
				group: gKey,
				text: `${gLabel} item ${j} with detailed implementation notes and acceptance criteria`,
				box: { x: ox + (j % 5) * 180, y: oy + Math.floor(j / 5) * 110, w: 150, h: 64 },
				style: { geo: 'rectangle', color: 'grey', fill: 'none', size: 's', dash: 'solid' },
				meta: { revision: j, payload: 'verbose-shape-properties-for-compression-benchmark'.repeat(2) },
			})
		}
	}

	const rawGraph = { tg: 1, groups, nodes, edges: [] }
	const rawBytes = Buffer.byteLength(JSON.stringify(rawGraph), 'utf8')
	const spatial = buildSpatialContext(rawGraph, { viewport: { x: 0, y: 0, w: 900, h: 600 } })
	const compactBytes = Buffer.byteLength(JSON.stringify(spatial), 'utf8')

	assert.equal(spatial.metrics.totalShapes, 128)
	assert.equal(spatial.metrics.inViewportCount, 8)
	assert.equal(spatial.metrics.offViewportCount, 120)
	assert.equal(spatial.metrics.clusterCount, 6)
	const ratio = compactBytes / rawBytes
	assert.ok(ratio < 0.2, `expected >80% byte compression on 128 shapes, got ${(ratio * 100).toFixed(1)}% (${compactBytes} vs ${rawBytes})`)
	console.log(`ok  compression on 128 shapes: ${compactBytes}B vs ${rawBytes}B (${((1 - ratio) * 100).toFixed(1)}% reduction)`)
}

// ---- 4. Live HTTP endpoint + MCP toucan_spatial_context tool ----
const tmp = mkdtempSync(join(tmpdir(), 'toucan-spatial-ctx-'))
const home = join(tmp, 'home')
const data = join(tmp, 'data')
for (const d of [home, data]) mkdirSync(d, { recursive: true })

const liveGraph = {
	tg: 1,
	groups: [
		{ key: 'far-east', label: 'Far East Queue', box: { x: 1500, y: 100, w: 380, h: 240 } },
	],
	nodes: [
		{ key: 'vp-top', text: 'API Gateway', box: { x: 80, y: 80, w: 160, h: 64 }, style: { geo: 'rectangle', color: 'blue' } },
		{ key: 'vp-bot', text: 'Auth Service', box: { x: 340, y: 220, w: 160, h: 64 }, style: { geo: 'rectangle', color: 'green' } },
		{ key: 'east-1', text: 'Worker 1', group: 'far-east', box: { x: 1540, y: 150, w: 140, h: 56 } },
		{ key: 'east-2', text: 'Worker 2', group: 'far-east', box: { x: 1710, y: 150, w: 140, h: 56 } },
		{ key: 'south-1', text: 'Cold Storage', box: { x: 260, y: 1400, w: 180, h: 64 } },
	],
	edges: [
		{ key: 'e-vp', from: 'vp-top', to: 'vp-bot', label: 'verify' },
	],
}

writeFileSync(
	join(data, 'spatial-demo.excalidraw'),
	JSON.stringify({ type: 'excalidraw', version: 2, elements: toExcalidrawElements(liveGraph) }, null, 2),
)
writeFileSync(
	join(data, '_index.json'),
	JSON.stringify({ 'spatial-demo': { title: 'Spatial Demo', engine: 'excalidraw', created: Date.now() } }, null, 2),
)

const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => {
		const p = s.address().port
		s.close(() => r(p))
	})
})

const env = { ...process.env, HOME: home }
for (const k of ['TOUCAN_URL', 'TOUCAN_CANVAS', 'TOUCAN_TOKEN', 'TOUCAN_AGENT', 'TOUCAN_CONFIG_DIR', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME']) {
	delete env[k]
}

const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], {
	env,
	stdio: ['ignore', 'pipe', 'pipe'],
})
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, test, ms = 8000) => {
	for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
		const v = await test()
		if (v) return v
	}
	throw new Error(`timed out waiting for ${what}\n${serverLog.slice(-1500)}`)
}

try {
	await until('server listening', () => serverLog.includes('listening'))
	const cfgPath = join(home, '.config/toucan/server.json')
	await until('server config', () => existsSync(cfgPath))
	const { token, url } = JSON.parse(readFileSync(cfgPath, 'utf8'))
	const headers = { authorization: `Bearer ${token}` }

	// Direct HTTP GET /api/canvases/:canvas/spatial-context with viewport + includePicture=1
	const res = await fetch(`${url}/api/canvases/spatial-demo/spatial-context?viewport=0,0,800,600&includePicture=1`, { headers })
	assert.equal(res.status, 200, `expected 200, got ${res.status}`)
	const payload = await res.json()
	assert.equal(payload.canvas, 'spatial-demo')
	assert.equal(payload.title, 'Spatial Demo')
	assert.deepEqual(payload.inViewport.map((s) => s.key), ['vp-top', 'vp-bot'])
	assert.equal(payload.metrics.inViewportCount, 2)
	assert.equal(payload.metrics.offViewportCount, 3)
	assert.equal(payload.metrics.totalShapes, 5)
	assert.ok(payload.offViewportClusters.some((c) => c.direction === 'E' && c.count === 2))
	assert.ok(payload.offViewportClusters.some((c) => c.direction === 'S' && c.count === 1))
	assert.ok(payload.picture && typeof payload.picture.svg === 'string' && payload.picture.svg.startsWith('<svg'), 'includePicture=1 returns SVG payload')
	assert.match(payload.picture.svg, /API Gateway/)
	assert.ok(!payload.picture.svg.includes('Cold Storage'), 'viewport SVG picture scopes to in-viewport shapes')

	// Validation errors (400) and missing canvas (404)
	const badVp = await fetch(`${url}/api/canvases/spatial-demo/spatial-context?viewport=bad`, { headers })
	assert.equal(badVp.status, 400)
	const missing = await fetch(`${url}/api/canvases/does-not-exist/spatial-context`, { headers })
	assert.equal(missing.status, 404)
	console.log('ok  HTTP GET /api/canvases/:canvas/spatial-context (viewport, includePicture=1, 400/404)')

	// MCP tools/list + tools/call for toucan_spatial_context against live server
	const replies = []
	const send = (m) => replies.push(m)
	const liveDeps = {
		ensure: async () => {},
		connect: ({ canvas }) => ({
			path: (sub = '') => `/api/canvases/${encodeURIComponent(canvas)}${sub}`,
			call: async (path) => {
				const r = await fetch(`${url}${path}`, { headers })
				const body = await r.json()
				if (!r.ok) throw new Error(`${r.status} ${body.error ?? ''}`.trim())
				return body
			},
		}),
	}

	await mcpHandle({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }, send, liveDeps)
	const listReply = replies.pop()
	const spatialTool = listReply.result.tools.find((t) => t.name === 'toucan_spatial_context')
	assert.ok(spatialTool, 'toucan_spatial_context exposed in MCP tools/list')
	assert.equal(spatialTool.annotations.readOnlyHint, true)

	await mcpHandle(
		{
			jsonrpc: '2.0',
			id: 2,
			method: 'tools/call',
			params: {
				name: 'toucan_spatial_context',
				arguments: {
					canvas: 'spatial-demo',
					viewport: { x: 0, y: 0, w: 800, h: 600 },
					includePicture: true,
				},
			},
		},
		send,
		liveDeps,
	)
	const callReply = replies.pop()
	assert.ok(!callReply.error, `unexpected MCP error: ${JSON.stringify(callReply.error)}`)
	assert.ok(!callReply.result.isError, `unexpected tool error: ${JSON.stringify(callReply.result)}`)
	const structured = callReply.result.structuredContent
	assert.equal(structured.canvas, 'spatial-demo')
	assert.deepEqual(structured.inViewport.map((s) => s.key), ['vp-top', 'vp-bot'])
	assert.equal(structured.metrics.offViewportCount, 3)
	assert.ok(structured.picture.svg.startsWith('<svg'))
	const parsedText = JSON.parse(callReply.result.content[0].text)
	assert.deepEqual(parsedText.metrics, structured.metrics)
	console.log('ok  MCP toucan_spatial_context tool discovery + live call response')
} finally {
	server.kill('SIGTERM')
	await new Promise((r) => server.once('close', r))
	rmSync(tmp, { recursive: true, force: true })
}
