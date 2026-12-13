// Deterministic regression tests for `toucan export` / `toucan screenshot` `--keys`, `--scale`, and `--max`.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { computePngScale, normalizeKeys, resolveExcalidrawExportElements, resolveTldrawExportIds } from '../lib/export-utils.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin/toucan.mjs')

// ---- 1. normalizeKeys -------------------------------------------------------------------------
assert.equal(normalizeKeys(null), null)
assert.equal(normalizeKeys(undefined), null)
assert.deepEqual(normalizeKeys('a, b , a, ,c'), ['a', 'b', 'c'])
assert.deepEqual(normalizeKeys([' lane ', '', 'a', 'lane']), ['lane', 'a'])
console.log('ok  export: normalizeKeys trims, deduplicates, and preserves null')

// ---- 2. computePngScale -----------------------------------------------------------------------
assert.equal(computePngScale(800), 1, 'default: small canvas stays 1x')
assert.equal(computePngScale(3600), 0.5, 'default: large canvas caps at 1800px')
assert.equal(computePngScale(3600, { max: 4000 }), 1, '--max 4000 lets 3600px canvas export at 1x')
assert.equal(computePngScale(6000, { max: 4000 }), 4000 / 6000, '--max 4000 caps 6000px canvas at 4000px')
assert.equal(computePngScale(800, { scale: 2 }), 2, '--scale 2 doubles small canvas')
assert.equal(computePngScale(2400, { scale: 2 }), 2, '--scale 2 is not clamped to default 1800px')
assert.equal(computePngScale(2400, { scale: 2, max: 3000 }), 3000 / 2400, '--scale 2 --max 3000 caps at 3000px')
assert.equal(computePngScale(800, { scale: 2, max: 3000 }), 2, '--scale 2 --max 3000 keeps 2x when under max')
assert.equal(computePngScale(800, { scale: 0.5 }), 0.5, 'fractional --scale works')
console.log('ok  export: computePngScale handles default, --max, --scale, and combinations')

// ---- 3. resolveTldrawExportIds ----------------------------------------------------------------
{
	const idFor = (key) => `shape:${String(key).replace(/[^\w.:-]/g, '_')}`
	const keyOf = (s) => (s.meta?.key && idFor(s.meta.key) === s.id ? s.meta.key : s.id.replace(/^shape:/, ''))
	const shapes = [
		// Canonical frame + children + internal arrow + outside box + cross arrow
		{ id: 'shape:lane', type: 'frame', parentId: 'page:1', meta: { key: 'lane' } },
		{ id: 'shape:a', type: 'geo', parentId: 'shape:lane', meta: { key: 'a' } },
		{ id: 'shape:b', type: 'geo', parentId: 'shape:lane', meta: { key: 'b' } },
		{ id: 'shape:c', type: 'geo', parentId: 'page:1', meta: { key: 'c' } },
		{ id: 'shape:edge:a->b', type: 'arrow', parentId: 'page:1', meta: { key: 'edge:a->b' } },
		{ id: 'shape:edge:b->c', type: 'arrow', parentId: 'page:1', meta: { key: 'edge:b->c' } },
		// Frame created with random tldraw ID and meta.key (id !== idFor(meta.key))
		{ id: 'shape:randFrame1', type: 'frame', parentId: 'page:1', meta: { key: 'custom-frame' } },
		{ id: 'shape:randChild1', type: 'geo', parentId: 'shape:randFrame1', meta: { key: 'custom-child-1' } },
		{ id: 'shape:randChild2', type: 'geo', parentId: 'shape:randFrame1', meta: { key: 'custom-child-2' } },
		{ id: 'shape:randArrow', type: 'arrow', parentId: 'page:1', meta: {} },
		// Hand-drawn shape without meta.key
		{ id: 'shape:hand1', type: 'geo', parentId: 'page:1', meta: {} },
		// Duplicated shape keeping original meta.key
		{ id: 'shape:dupA', type: 'geo', parentId: 'page:1', meta: { key: 'a' } },
		// Shape on another page (must not be returned)
		{ id: 'shape:otherPage', type: 'geo', parentId: 'page:2', meta: { key: 'offpage' } },
	]
	const byId = new Map(shapes.map((s) => [s.id, s]))
	const pageShapes = shapes.filter((s) => {
		let cur = s
		while (cur && cur.parentId?.startsWith('shape:')) cur = byId.get(cur.parentId)
		return cur?.parentId === 'page:1'
	})
	const pageIds = new Set(pageShapes.map((s) => s.id))
	const bindings = new Map([
		['shape:edge:a->b', [{ props: { terminal: 'start' }, toId: 'shape:a' }, { props: { terminal: 'end' }, toId: 'shape:b' }]],
		['shape:edge:b->c', [{ props: { terminal: 'start' }, toId: 'shape:b' }, { props: { terminal: 'end' }, toId: 'shape:c' }]],
		['shape:randArrow', [{ props: { terminal: 'start' }, toId: 'shape:randChild1' }, { props: { terminal: 'end' }, toId: 'shape:randChild2' }]],
	])
	const editor = {
		getCurrentPageShapeIds: () => pageIds,
		getCurrentPageShapes: () => pageShapes,
		getShape: (id) => byId.get(id),
		getShapeAndDescendantIds: (roots) => {
			const out = new Set(roots)
			let grew = true
			while (grew) {
				grew = false
				for (const s of pageShapes) if (out.has(s.parentId) && !out.has(s.id)) out.add(s.id), (grew = true)
			}
			return out
		},
		getBindingsFromShape: (s) => bindings.get(s.id) ?? [],
	}

	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, null), [...pageIds], 'null keys returns whole page')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['lane']), ['shape:lane', 'shape:edge:a->b'], 'canonical frame includes internal bound arrow, not outside arrow')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['custom-frame']), ['shape:randFrame1', 'shape:randArrow'], 'random-id frame resolves via meta.key and includes internal arrow')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['custom-child-1']), ['shape:randChild1'], 'random-id child resolves via meta.key')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['shape:hand1']), ['shape:hand1'], 'full shape: ID resolves without doubling prefix')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['hand1']), ['shape:hand1'], 'stripped shape ID resolves')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['a']), ['shape:a'], 'canonical owner wins over duplicate with same meta.key')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['dupA']), ['shape:dupA'], 'duplicate still addressable by its own id')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ' a , b '), ['shape:a', 'shape:b', 'shape:edge:a->b'], 'multi-key selection trims whitespace and brings connecting arrow')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['missing']), [], 'unknown key returns empty list instead of non-existent shape ID')
	assert.deepEqual(resolveTldrawExportIds(editor, { idFor, keyOf }, ['offpage']), [], 'shape on another page is excluded')
	console.log('ok  export: resolveTldrawExportIds handles frames, random-id meta.key, shape: IDs, multi-keys, and missing keys')
}

// ---- 4. resolveExcalidrawExportElements -------------------------------------------------------
{
	const live = [
		{ id: 'f1', type: 'frame', name: 'Lane', customData: { key: 'lane' } },
		{ id: 'b1', type: 'rectangle', frameId: 'f1', customData: { key: 'a' } },
		{ id: 't1', type: 'text', containerId: 'b1', frameId: 'f1', text: 'Alpha' },
		{ id: 'b2', type: 'rectangle', frameId: 'f1', customData: { key: 'b' } },
		{ id: 't2', type: 'text', containerId: 'b2', frameId: 'f1', text: 'Beta' },
		{ id: 'b3', type: 'rectangle', frameId: null, customData: { key: 'c' } },
		{ id: 't3', type: 'text', containerId: 'b3', frameId: null, text: 'Gamma' },
		{ id: 'arr1', type: 'arrow', frameId: null, startBinding: { elementId: 'b1' }, endBinding: { elementId: 'b2' } },
		{ id: 'arr1Lbl', type: 'text', containerId: 'arr1', text: 'flows' },
		{ id: 'arr2', type: 'arrow', frameId: null, startBinding: { elementId: 'b2' }, endBinding: { elementId: 'b3' } },
	]
	const keyOf = (e) => e.customData?.key ?? e.id
	const idsOf = (els) => els.map((e) => e.id)

	assert.deepEqual(idsOf(resolveExcalidrawExportElements(live, { keyOf }, null)), idsOf(live), 'null keys returns all live elements')
	assert.deepEqual(idsOf(resolveExcalidrawExportElements(live, { keyOf }, ['lane'])), ['f1', 'b1', 't1', 'b2', 't2', 'arr1', 'arr1Lbl'], 'frame includes children, labels, and internal arrow + arrow label')
	assert.deepEqual(idsOf(resolveExcalidrawExportElements(live, { keyOf }, ['a'])), ['b1', 't1'], 'single shape includes its bound label')
	assert.deepEqual(idsOf(resolveExcalidrawExportElements(live, { keyOf }, 'a, b')), ['b1', 't1', 'b2', 't2', 'arr1', 'arr1Lbl'], 'multi-key includes both shapes, labels, and connecting arrow')
	assert.deepEqual(idsOf(resolveExcalidrawExportElements(live, { keyOf }, ['missing'])), [], 'unknown key returns empty list')
	console.log('ok  export: resolveExcalidrawExportElements handles frames, labels, arrows, and missing keys')
}

// ---- 5. CLI flag parsing, --help, and payload forwarding --------------------------------------
const work = mkdtempSync(join(tmpdir(), 'toucan-export-check-'))
const home = mkdtempSync(join(tmpdir(), 'toucan-export-home-'))
const execCalls = []
let nextExecResult = null

// Minimal 1x1 PNG bytes (valid signature + IHDR + IDAT + IEND)
const TINY_PNG = Buffer.from(
	'89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
	'hex',
)

const server = createServer((req, res) => {
	const chunks = []
	req.on('data', (c) => chunks.push(c))
	req.on('end', () => {
		const url = new URL(req.url, 'http://127.0.0.1')
		if (url.pathname.endsWith('/info')) {
			res.writeHead(200, { 'content-type': 'application/json' })
			return res.end(JSON.stringify({ title: 'Demo Canvas' }))
		}
		if (url.pathname.endsWith('/graph') && url.searchParams.get('format') === 'text') {
			res.writeHead(200, { 'content-type': 'text/plain' })
			return res.end('Demo Canvas\n')
		}
		if (url.pathname.endsWith('/graph') && url.searchParams.get('format') === 'tg') {
			res.writeHead(200, { 'content-type': 'application/json' })
			return res.end(JSON.stringify({ v: 1, groups: [], nodes: [], edges: [] }))
		}
		if (url.pathname.endsWith('/exec')) {
			const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
			execCalls.push(body.code)
			res.writeHead(200, { 'content-type': 'application/json' })
			return res.end(JSON.stringify({ ok: true, result: nextExecResult }))
		}
		res.writeHead(404, { 'content-type': 'application/json' })
		res.end(JSON.stringify({ error: 'not found' }))
	})
})

const runCli = (args, port) =>
	new Promise((resolveRun) => {
		const env = {
			...process.env,
			HOME: home,
			TOUCAN_NO_AUTOSTART: '1',
			TOUCAN_URL: `http://127.0.0.1:${port}`,
			TOUCAN_TOKEN: 'test-token',
		}
		delete env.TOUCAN_CANVAS
		delete env.TOUCAN_CONFIG_DIR
		delete env.XDG_CONFIG_HOME
		const child = spawn(process.execPath, [BIN, ...args], { cwd: work, env })
		let stdout = ''
		let stderr = ''
		child.stdout.on('data', (d) => (stdout += d))
		child.stderr.on('data', (d) => (stderr += d))
		child.on('close', (status) => resolveRun({ status, stdout, stderr }))
	})

try {
	await new Promise((r) => server.listen(0, '127.0.0.1', r))
	const { port } = server.address()

	// --help shows --keys, --scale, --max
	const helpExport = await runCli(['export', '--help'], port)
	assert.equal(helpExport.status, 0)
	assert.match(helpExport.stdout, /--keys/, 'export --help documents --keys')
	assert.match(helpExport.stdout, /--scale/, 'export --help documents --scale')
	assert.match(helpExport.stdout, /--max/, 'export --help documents --max')

	const helpShot = await runCli(['screenshot', '--help'], port)
	assert.equal(helpShot.status, 0)
	assert.match(helpShot.stdout, /--scale/, 'screenshot --help documents --scale')

	// Validation errors
	for (const [args, re] of [
		[['--canvas', 'demo', 'export', 'out.png', '--scale', '0'], /--scale must be a positive number/],
		[['--canvas', 'demo', 'export', 'out.png', '--scale', 'abc'], /--scale must be a positive number/],
		[['--canvas', 'demo', 'export', 'out.png', '--max', '-10'], /--max must be a positive number/],
		[['--canvas', 'demo', 'export', 'out.png', '--keys'], /--keys needs a comma-separated list/],
		[['--canvas', 'demo', 'export', 'out.png', '--keys', ''], /--keys needs at least one shape key/],
		[['--canvas', 'demo', 'export', 'out.png', '--keys', ' , '], /--keys needs at least one shape key/],
		[['--canvas', 'demo', 'screenshot', 'out.png', '--keys', ''], /--keys needs at least one shape key/],
	]) {
		const r = await runCli(args, port)
		assert.equal(r.status, 1, `expected exit 1 for ${args.join(' ')}`)
		assert.match(r.stderr, re, `expected error ${re} for ${args.join(' ')}`)
	}

	// export PNG with --scale 2 (must NOT send max: 1800)
	nextExecResult = TINY_PNG.toString('base64')
	const out1 = join(work, 'scale2.png')
	const r1 = await runCli(['--canvas', 'demo', 'export', out1, '--keys', 'lane', '--scale', '2'], port)
	assert.equal(r1.status, 0, r1.stderr)
	assert.equal(execCalls.at(-1), 'return toucan.screenshot({"keys":["lane"],"scale":2})')
	assert.equal(readFileSync(out1).subarray(1, 4).toString(), 'PNG')

	// export PNG with flags BEFORE OUT, trimmed keys, and --max 4000
	const out2 = join(work, 'max4000.png')
	const r2 = await runCli(['--canvas', 'demo', 'export', '--max', '4000', '--keys', 'a, b', out2], port)
	assert.equal(r2.status, 0, r2.stderr)
	assert.equal(execCalls.at(-1), 'return toucan.screenshot({"keys":["a","b"],"max":4000})')

	// export PNG with both --scale and --max
	const out3 = join(work, 'both.png')
	const r3 = await runCli(['--canvas', 'demo', 'export', out3, '--scale', '2', '--max', '3000'], port)
	assert.equal(r3.status, 0, r3.stderr)
	assert.equal(execCalls.at(-1), 'return toucan.screenshot({"keys":null,"max":3000,"scale":2})')

	// export SVG with --keys
	nextExecResult = { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"></svg>', width: 100, height: 50 }
	const out4 = join(work, 'frame.svg')
	const r4 = await runCli(['--canvas', 'demo', 'export', out4, '--keys', 'lane'], port)
	assert.equal(r4.status, 0, r4.stderr)
	assert.match(execCalls.at(-1), /^return toucan\.svg\(\{"keys":\["lane"\],/)
	assert.match(readFileSync(out4, 'utf8'), /<svg/)

	// Missing keys returns actionable error instead of "canvas is empty"
	nextExecResult = null
	const r5 = await runCli(['--canvas', 'demo', 'export', join(work, 'miss.svg'), '--keys', 'nope'], port)
	assert.equal(r5.status, 1)
	assert.match(r5.stderr, /no shapes match --keys: nope/)

	const r6 = await runCli(['--canvas', 'demo', 'export', join(work, 'miss.png'), '--keys', 'nope'], port)
	assert.equal(r6.status, 1)
	assert.match(r6.stderr, /no shapes match --keys: nope/)

	console.log('ok  export: CLI --help, validation, --keys, --scale, and --max forwarding')
} finally {
	server.close()
	rmSync(work, { recursive: true, force: true })
	rmSync(home, { recursive: true, force: true })
}
