// Deterministic regression checks for lib/spatial-verbs.mjs and the `toucan arrange` CLI.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { arrangeBoxes, validateArrangeOptions } from '../lib/spatial-verbs.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin/toucan.mjs')

const approx = (a, b, eps = 1e-9, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? 'approx'}: expected ${a} ≈ ${b}`)

function assertNoOverlap(items, moves, label) {
	const placed = items.map((item, i) => ({
		key: item.key,
		x: moves[i].x,
		y: moves[i].y,
		w: item.w,
		h: item.h,
	}))
	for (let i = 0; i < placed.length; i++) {
		for (let j = i + 1; j < placed.length; j++) {
			const a = placed[i], b = placed[j]
			const overlapX = a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9
			const overlapY = a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9
			assert.ok(!(overlapX && overlapY), `${label}: boxes ${a.key} and ${b.key} overlap`)
		}
	}
}

function assertDeltaConsistency(items, moves, label) {
	assert.equal(moves.length, items.length, `${label}: move count`)
	for (let i = 0; i < items.length; i++) {
		assert.equal(moves[i].key, items[i].key, `${label}: preserves input order at ${i}`)
		approx(items[i].x + moves[i].dx, moves[i].x, 1e-9, `${label}: x + dx === nx for ${items[i].key}`)
		approx(items[i].y + moves[i].dy, moves[i].y, 1e-9, `${label}: y + dy === ny for ${items[i].key}`)
	}
}

// 1. align (all 6 edges)
{
	const boxes = [
		{ key: 'a', x: 100, y: 20, w: 80, h: 40 },
		{ key: 'b', x: 240, y: 90, w: 120, h: 60 },
		{ key: 'c', x: 160, y: 180, w: 60, h: 80 },
	]
	// minX=100, maxX=360, midX=230; minY=20, maxY=260, midY=140
	const left = arrangeBoxes(boxes, 'align', { edge: 'left' })
	assertDeltaConsistency(boxes, left, 'align left')
	assert.deepEqual(left.map((m) => m.x), [100, 100, 100])
	assert.deepEqual(left.map((m) => m.y), [20, 90, 180])

	const center = arrangeBoxes(boxes, 'align', { edge: 'center' })
	assertDeltaConsistency(boxes, center, 'align center')
	assert.deepEqual(center.map((m, i) => m.x + boxes[i].w / 2), [230, 230, 230])

	const right = arrangeBoxes(boxes, 'align', { edge: 'right' })
	assertDeltaConsistency(boxes, right, 'align right')
	assert.deepEqual(right.map((m, i) => m.x + boxes[i].w), [360, 360, 360])

	const top = arrangeBoxes(boxes, 'align', { edge: 'top' })
	assertDeltaConsistency(boxes, top, 'align top')
	assert.deepEqual(top.map((m) => m.y), [20, 20, 20])
	assert.deepEqual(top.map((m) => m.x), [100, 240, 160])

	const middle = arrangeBoxes(boxes, 'align', { edge: 'middle' })
	assertDeltaConsistency(boxes, middle, 'align middle')
	assert.deepEqual(middle.map((m, i) => m.y + boxes[i].h / 2), [140, 140, 140])

	const bottom = arrangeBoxes(boxes, 'align', { edge: 'bottom' })
	assertDeltaConsistency(boxes, bottom, 'align bottom')
	assert.deepEqual(bottom.map((m, i) => m.y + boxes[i].h), [260, 260, 260])

	console.log('ok  spatial-verbs: align covers all 6 edges and preserves input order')
}

// 2. distribute (x and y, unsorted input, uniform gaps between outer bounds)
{
	// Deliberately out of spatial order: c (x=400), a (x=0), b (x=60), d (x=250)
	// Sorted: a [0..80], b [60..160], d [250..310], c [400..500]
	// span = 500 - 0 = 500; total w = 80+100+60+100 = 340; gap = 160 / 3? Let's choose clean integer gap = 40:
	// a: x=0 w=80; b: x=90 w=100; d: x=170 w=60; c: x=360 w=100 -> span=460, total=340, gap=120/3=40
	const boxes = [
		{ key: 'c', x: 360, y: 10, w: 100, h: 40 },
		{ key: 'a', x: 0, y: 20, w: 80, h: 40 },
		{ key: 'b', x: 90, y: 30, w: 100, h: 40 },
		{ key: 'd', x: 170, y: 40, w: 60, h: 40 },
	]
	const dxMoves = arrangeBoxes(boxes, 'distribute', { axis: 'x' })
	assertDeltaConsistency(boxes, dxMoves, 'distribute x')
	const byKeyX = Object.fromEntries(dxMoves.map((m) => [m.key, m]))
	assert.equal(byKeyX.a.x, 0)
	assert.equal(byKeyX.b.x, 120) // 0 + 80 + 40
	assert.equal(byKeyX.d.x, 260) // 120 + 100 + 40
	assert.equal(byKeyX.c.x, 360) // 260 + 60 + 40 (pinned outer bound)
	assert.equal(byKeyX.a.dx, 0)
	assert.equal(byKeyX.c.dx, 0)

	// Y axis: a [10..50], b [40..100], c [200..250] -> span=240, total=40+60+50=150, gap=45
	const yBoxes = [
		{ key: 'c', x: 50, y: 200, w: 80, h: 50 },
		{ key: 'a', x: 10, y: 10, w: 80, h: 40 },
		{ key: 'b', x: 30, y: 40, w: 80, h: 60 },
	]
	const dyMoves = arrangeBoxes(yBoxes, 'distribute', { axis: 'y' })
	assertDeltaConsistency(yBoxes, dyMoves, 'distribute y')
	const byKeyY = Object.fromEntries(dyMoves.map((m) => [m.key, m]))
	assert.equal(byKeyY.a.y, 10)
	assert.equal(byKeyY.b.y, 95) // 10 + 40 + 45
	assert.equal(byKeyY.c.y, 200) // 95 + 60 + 45

	// 2 items: outer bounds already fixed -> no-op
	const pair = arrangeBoxes(yBoxes.slice(0, 2), 'distribute', { axis: 'y' })
	assert.deepEqual(pair.map((m) => [m.dx, m.dy]), [[0, 0], [0, 0]])

	console.log('ok  spatial-verbs: distribute produces uniform gaps between outer bounds on x and y')
}

// 3. stack (x and y, gap, start/center/end cross alignment)
{
	const boxes = [
		{ key: 'a', x: 50, y: 100, w: 100, h: 40 },
		{ key: 'b', x: 20, y: 300, w: 200, h: 80 },
		{ key: 'c', x: 80, y: 150, w: 140, h: 60 },
	]
	// origin = (20, 100); maxW = 200, maxH = 80
	const vyStart = arrangeBoxes(boxes, 'stack', { axis: 'y', gap: 20, align: 'start' })
	assertDeltaConsistency(boxes, vyStart, 'stack y start')
	assertNoOverlap(boxes, vyStart, 'stack y start')
	assert.deepEqual(vyStart.map((m) => [m.x, m.y]), [[20, 100], [20, 160], [20, 260]])

	const vyCenter = arrangeBoxes(boxes, 'stack', { axis: 'y', gap: 20, align: 'center' })
	assertDeltaConsistency(boxes, vyCenter, 'stack y center')
	assert.deepEqual(vyCenter.map((m) => [m.x, m.y]), [[70, 100], [20, 160], [50, 260]])

	const vyEnd = arrangeBoxes(boxes, 'stack', { axis: 'y', gap: 20, align: 'end' })
	assertDeltaConsistency(boxes, vyEnd, 'stack y end')
	assert.deepEqual(vyEnd.map((m) => [m.x, m.y]), [[120, 100], [20, 160], [80, 260]])

	const hxCenter = arrangeBoxes(boxes, 'stack', { axis: 'x', gap: 15, align: 'center' })
	assertDeltaConsistency(boxes, hxCenter, 'stack x center')
	assertNoOverlap(boxes, hxCenter, 'stack x center')
	assert.deepEqual(hxCenter.map((m) => [m.x, m.y]), [[20, 120], [135, 100], [350, 110]])

	console.log('ok  spatial-verbs: stack handles x/y axes, gap, and start/center/end alignment')
}

// 4. pack (zero-overlap shelf bin-packing with columns, maxWidth, and auto-width)
{
	const boxes = [
		{ key: 'k1', x: 10, y: 20, w: 120, h: 60 },
		{ key: 'k2', x: 500, y: 400, w: 80, h: 100 },
		{ key: 'k3', x: 30, y: 10, w: 150, h: 50 },
		{ key: 'k4', x: 200, y: 30, w: 90, h: 70 },
		{ key: 'k5', x: 40, y: 80, w: 300, h: 40 }, // wider than maxWidth=250 -> gets its own shelf
		{ key: 'k6', x: 90, y: 90, w: 110, h: 55 },
	]
	const byCols = arrangeBoxes(boxes, 'pack', { gap: 16, columns: 2 })
	assertDeltaConsistency(boxes, byCols, 'pack columns=2')
	assertNoOverlap(boxes, byCols, 'pack columns=2')
	// Row 1: k1 (10,10), k2 (146,10) -> rowH=100; Row 2 starts y=126
	assert.equal(byCols[0].x, 10)
	assert.equal(byCols[0].y, 10)
	assert.equal(byCols[1].x, 10 + 120 + 16)
	assert.equal(byCols[1].y, 10)
	assert.equal(byCols[2].x, 10)
	assert.equal(byCols[2].y, 10 + 100 + 16)

	const byWidth = arrangeBoxes(boxes, 'pack', { gap: 20, maxWidth: 250 })
	assertDeltaConsistency(boxes, byWidth, 'pack maxWidth=250')
	assertNoOverlap(boxes, byWidth, 'pack maxWidth=250')
	// Determinism check
	assert.deepEqual(byWidth, arrangeBoxes(boxes, 'pack', { gap: 20, maxWidth: 250 }))

	const auto = arrangeBoxes(boxes, 'pack', { gap: 12 })
	assertDeltaConsistency(boxes, auto, 'pack auto')
	assertNoOverlap(boxes, auto, 'pack auto')

	console.log('ok  spatial-verbs: pack produces deterministic zero-overlap layouts (columns, maxWidth, auto)')
}

// 5. Edge cases (< 2 items, invalid verbs & options)
{
	assert.deepEqual(arrangeBoxes([], 'align', { edge: 'left' }), [])
	const single = [{ key: 'solo', x: 42, y: 99, w: 100, h: 50 }]
	assert.deepEqual(arrangeBoxes(single, 'pack', { gap: 16, columns: 3 }), [{ key: 'solo', x: 42, y: 99, dx: 0, dy: 0 }])

	// Validation runs even with < 2 items
	assert.throws(() => arrangeBoxes([], 'swirl', {}), /unknown verb/)
	assert.throws(() => arrangeBoxes(single, 'align', { edge: 'diagonal' }), /invalid edge/)
	assert.throws(() => arrangeBoxes(single, 'distribute', { axis: 'z' }), /invalid axis/)
	assert.throws(() => arrangeBoxes(single, 'stack', { gap: -1 }), /gap must be/)
	assert.throws(() => arrangeBoxes(single, 'stack', { align: 'justify' }), /invalid align/)
	assert.throws(() => arrangeBoxes(single, 'pack', { columns: 0 }), /columns must be/)
	assert.throws(() => arrangeBoxes(single, 'pack', { columns: 1.5 }), /columns must be/)
	assert.throws(() => arrangeBoxes(single, 'pack', { maxWidth: 0 }), /maxWidth must be/)
	assert.throws(() => arrangeBoxes('not-array', 'align', {}), /items must be an array/)
	assert.throws(() => arrangeBoxes([{ key: 'a', x: 0, y: 0, w: -5, h: 10 }], 'align', {}), /non-negative/)
	assert.throws(() => validateArrangeOptions('align', null), /options must be an object/)

	console.log('ok  spatial-verbs: <2 items and invalid verbs/options handled cleanly')
}

// 6. CLI `toucan arrange` --help and offline validation
{
	const work = mkdtempSync(join(tmpdir(), 'toucan-arrange-check-'))
	const home = mkdtempSync(join(tmpdir(), 'toucan-arrange-home-'))
	const env = {
		...process.env,
		HOME: home,
		TOUCAN_NO_AUTOSTART: '1',
		TOUCAN_URL: 'http://127.0.0.1:1',
		TOUCAN_TOKEN: 'test-token',
	}
	for (const k of ['TOUCAN_CANVAS', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete env[k]

	const run = (args, extraEnv = {}) =>
		spawnSync(process.execPath, [BIN, ...args], {
			cwd: work,
			env: { ...env, ...extraEnv },
			encoding: 'utf8',
		})

	try {
		for (const args of [['arrange', '--help'], ['arrange', '-h'], ['help', 'arrange']]) {
			const r = run(args, { TOUCAN_URL: '', TOUCAN_TOKEN: '' })
			assert.equal(r.status, 0, `toucan ${args.join(' ')} exit status (stderr: ${r.stderr})`)
			assert.match(r.stdout, /arrange <align\|distribute\|stack\|pack>/, `toucan ${args.join(' ')} usage`)
		}

		for (const [args, pattern] of [
			[['arrange'], /usage: arrange/],
			[['arrange', 'swirl', '--keys', 'a,b'], /unknown verb/],
			[['arrange', 'align', '--edge', 'left'], /--keys is required/],
			[['arrange', 'align', '--keys', 'a,b', '--edge', 'diagonal'], /invalid edge/],
			[['arrange', 'distribute', '--keys', 'a,b', '--axis', 'z'], /invalid axis/],
			[['arrange', 'stack', '--keys', 'a,b', '--gap', '-5'], /gap must be/],
			[['arrange', 'stack', '--keys', 'a,b', '--gap', 'abc'], /--gap must be a number/],
			[['arrange', 'pack', '--keys', 'a,b', '--columns', '0'], /columns must be/],
			[['arrange', 'pack', '--keys', 'a,b', '--columns', '1.5'], /columns must be/],
			[['arrange', 'pack', '--keys', 'a,b', '--max-width', '0'], /maxWidth must be/],
		]) {
			const r = run(['--canvas', 'demo', ...args])
			assert.equal(r.status, 1, `toucan ${args.join(' ')} should exit 1`)
			assert.match(r.stderr, pattern, `toucan ${args.join(' ')} error message`)
			assert.doesNotMatch(r.stderr, /\bat (Object\.|Module\.|file:)/, `toucan ${args.join(' ')} must not print stack trace`)
		}
		console.log('ok  cli: toucan arrange --help and option validation pass cleanly')
	} finally {
		rmSync(work, { recursive: true, force: true })
		rmSync(home, { recursive: true, force: true })
	}
}

// 7. Static wiring check: both arrange() helpers filter plan-pinned shapes BEFORE arrangeBoxes()
{
	for (const rel of ['app/helpers.js', 'app/excalidraw-helpers.js']) {
		const src = readFileSync(join(ROOT, rel), 'utf8')
		const fnStart = src.indexOf('function arrange(verb, keys, opts = {})')
		assert.ok(fnStart >= 0, `${rel}: defines arrange()`)
		const fnBody = src.slice(fnStart, fnStart + 2500)
		const planGuardIdx = fnBody.search(/scene\.isPlan\([^)]+\)\s*\|\|\s*scene\.holdsPlan\([^)]+\)/)
		const arrangeCallIdx = fnBody.indexOf('arrangeBoxes(')
		assert.ok(planGuardIdx >= 0, `${rel}: checks scene.isPlan || scene.holdsPlan in arrange()`)
		assert.ok(arrangeCallIdx >= 0, `${rel}: calls arrangeBoxes() in arrange()`)
		assert.ok(
			planGuardIdx < arrangeCallIdx,
			`${rel}: must filter plan-pinned shapes before calling arrangeBoxes()`,
		)
	}
	console.log('ok  spatial-verbs: both canvas arrange() helpers filter plan-pinned shapes before arrangeBoxes()')
}
