// Diagrams an engine lays out (lib/diagram.mjs, server/diagrams.mjs), without a browser: house styles, a layout made into
// shapes both ways, a person's gestures read back as edits, and the server's record of a diagram with a stand-in engine.
// The real open-diagram engine is checked too when python3 has it; scripts/diagram-e2e.mjs drives a tab.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOUSE, checkHouseStyle, editsFrom, pieceOf, placement, styleFor } from '../lib/diagram.mjs'
import { checkLook, lookRichText } from '../lib/looks.mjs'
import { createPlugins } from '../server/plugins.mjs'
import { createDiagrams } from '../server/diagrams.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ok = (m) => console.log(`ok  ${m}`)

// ---- house styles ------------------------------------------------------------------------------------------------------
assert.equal(checkHouseStyle(HOUSE), HOUSE)
assert.match(checkHouseStyle({ rules: [{ match: {}, style: { color: 'teal' } }] }).message, /teal.*isn't one of/)
assert.match(checkHouseStyle({ rules: [{ style: { font: 'mono' } }] }).message, /sets geo, color/)
assert.match(checkHouseStyle({ rules: [], spread: 9 }).message, /spread/)
assert.deepEqual(styleFor({ kind: 'panel', role: { tone: 'accent' } }), { geo: 'rounded', color: 'yellow', fill: 'solid', dash: 'solid', size: 's', look: { title: 'bold' } })
assert.equal(styleFor({ kind: 'panel', role: { tone: 'accent', status: 'planned' } }).dash, 'dashed', 'later rules win')
assert.equal(styleFor({ kind: 'link', role: { kind: 'planned' } }).dash, 'dotted', "a link's own kind is matched as `line`")
assert.equal(styleFor({ kind: 'panel', role: { tone: 'dark' } }, { rules: [{ match: { tone: ['dark', 'accent'] }, style: { color: 'red' } }] }).color, 'red', 'a list of values')
assert.match(checkHouseStyle({ rules: [{ style: { look: { radius: 99 } } }] }).message, /look: radius: a number from 0 to 40/)
assert.deepEqual(checkLook({ radius: 8, title: 'bold', glow: 1, text: 2 }), { look: { radius: 8, title: 'bold' }, problems: ['glow: a look sets radius, stroke, text, padding, weight, title', 'text: a number from 8 to 72'] })
assert.deepEqual(lookRichText('Title\nsub', { title: 'bold' }).content.map((p) => p.content[0].marks ?? null), [[{ type: 'bold' }], null], 'title bolds the first line only')
assert.deepEqual(lookRichText('a\n\nb', { weight: 'bold' }).content.map((p) => p.content?.[0]?.marks?.length ?? 'empty'), [1, 'empty', 1])
const tg = placement('sys', { pieces: [{ key: 'panel:a', kind: 'panel', box: { x: 0, y: 0, w: 10, h: 10 }, text: 'A', role: { tone: 'dark' } }] })
assert.deepEqual([tg.tg.nodes[0].style.label, tg.tg.nodes[0].meta.look], ['white', { title: 'bold' }], "a house style's look and label colour reach the node")
ok('house styles: checked against tldraw, most general first, a link matched by its line; looks checked, bold written into labels')

// ---- a layout onto the canvas, and back ------------------------------------------------------------------------------------
const layout = {
	diagram: 1,
	title: 'T',
	pieces: [
		{ key: 'group:back', kind: 'group', box: { x: -20, y: -40, w: 700, h: 200 }, text: 'Back end', svg: '<svg/>' },
		{ key: 'panel:a', kind: 'panel', box: { x: 0, y: 0, w: 200, h: 100 }, text: 'A', sub: 'first', detail: ['x', 'y'], role: { tone: 'accent' }, svg: '<svg/>' },
		{ key: 'panel:b', kind: 'panel', box: { x: 400, y: 0, w: 200, h: 100 }, text: 'B', role: {}, svg: '<svg/>' },
		{ key: 'link:a->b', kind: 'link', box: { x: 200, y: 40, w: 200, h: 20 }, from: 'panel:a', to: 'panel:b', text: 'calls', role: { kind: 'flow' }, svg: '<svg/>' },
	],
}
const origin = { x: 1000, y: 500 }
const native = placement('sys', layout, { origin })
assert.equal(native.spread, HOUSE.spread)
assert.deepEqual(native.tg.groups.map((g) => g.key), ['diagram:sys:group:back'])
assert.deepEqual(native.tg.nodes.map((n) => [n.key, n.text]), [['diagram:sys:panel:a', 'A\nfirst'], ['diagram:sys:panel:b', 'B']])
assert.deepEqual(native.tg.edges[0], { from: 'diagram:sys:panel:a', to: 'diagram:sys:panel:b', label: 'calls', style: { color: 'grey', dash: 'solid', size: 's', route: 'arc' }, meta: { diagram: { name: 'sys', piece: 'link:a->b', kind: 'link' } } })
assert.equal(native.tg.nodes[0].meta.detail, 'x · y')
const [a, b] = native.tg.nodes.map((n) => n.box)
assert.equal(b.x - a.x, Math.round(400 * HOUSE.spread), 'spread moves centres apart and keeps sizes')
assert.equal(a.w, 200)
const g = native.tg.groups[0].box
assert.ok(g.x <= a.x && g.x + g.w >= b.x + b.w, 'a spread group still holds its members')
const exact = placement('sys', layout, { mode: 'exact', origin })
assert.equal(exact.spread, 1, 'pictures of lines fit where the panels are: never spread')
assert.deepEqual(exact.pictures.map((p) => [p.key, p.box.x]), [['diagram:sys:group:back', 980], ['diagram:sys:panel:a', 1000], ['diagram:sys:panel:b', 1400], ['diagram:sys:link:a->b', 1200]])
assert.deepEqual(pieceOf('diagram:sys:panel:a'), { name: 'sys', piece: 'panel:a' })
assert.equal(pieceOf('edge:x->y'), null)
ok('placement: native is a graph in the house style, spread; exact is pictures where the engine put them')

// What a person did, read back. Nothing done is no edits.
const same = { pieces: Object.fromEntries(Object.entries(native.last).map(([k, v]) => [k, { box: v.box, text: v.text }])) }
assert.deepEqual(editsFrom(native.last, same, { origin, spread: native.spread }), [])
const now = structuredClone(same)
now.pieces['panel:b'].box.x += 300
now.pieces['panel:a'].text = 'Alpha\nfirst'
delete now.pieces['link:a->b']
now.links = [{ from: 'panel:b', to: 'panel:a', text: 'back' }, { from: 'panel:b', to: 'group:back' }]
const edits = editsFrom(native.last, now, { origin, spread: native.spread })
assert.deepEqual(edits.map((e) => e.op), ['relabel', 'move', 'remove', 'link'], 'an arrow to a group is not a link')
const move = edits.find((e) => e.op === 'move')
assert.equal(move.box.x, Math.round(400 + 300 / HOUSE.spread), 'a move goes back in the layout\'s own coordinates')
assert.deepEqual(move.layout['panel:a'], { x: 0, y: 0, w: 200, h: 100 })
const gone = structuredClone(same)
delete gone.pieces['panel:b']
delete gone.pieces['link:a->b']
assert.deepEqual(editsFrom(native.last, gone, { origin, spread: native.spread }), [{ op: 'remove', key: 'panel:b' }], 'a link goes with its panel')
const pictures = structuredClone(Object.fromEntries(Object.entries(exact.last).map(([k, v]) => [k, { box: v.box, text: 'whatever' }])))
assert.deepEqual(editsFrom(exact.last, { pieces: pictures }, { origin, mode: 'exact' }), [], "a picture's text isn't read")
ok('edits: moves, retitles, removals and drawn links, in the layout\'s coordinates')

// ---- the server's record, with a stand-in engine ---------------------------------------------------------------------------
const tmp = mkdtempSync(join(tmpdir(), 'toucan-diagrams-'))
try {
	const data = join(tmp, 'data'), plug = join(tmp, 'plugins')
	mkdirSync(join(data, 'c.files'), { recursive: true })
	mkdirSync(plug, { mode: 0o755 })
	// Lays a spec of { boxes: [names] } out in a row; edit `remove` drops one; it notes each call it gets.
	const engine = join(plug, 'toucan-diagram-row')
	writeFileSync(engine, `#!${process.execPath}
const fs = require('node:fs')
const verb = process.argv[2]
if (verb === 'describe') { console.log(JSON.stringify({ name: 'row' })); process.exit(0) }
const req = JSON.parse(fs.readFileSync(0, 'utf8'))
fs.appendFileSync(${JSON.stringify(join(tmp, 'calls'))}, verb + ' ' + JSON.stringify(req.edits ?? req.pictures) + '\\n')
if (verb === 'layout') {
	if (!Array.isArray(req.spec.boxes)) { console.error(JSON.stringify({ error: 'invalid', message: 'boxes: a list' })); process.exit(1) }
	console.log(JSON.stringify({ diagram: 1, title: 'row', problems: [], pieces: req.spec.boxes.map((n, i) => ({ key: 'panel:' + n, kind: 'panel', box: { x: i * 300, y: 0, w: 200, h: 80 }, text: n, ...(req.pictures && { svg: '<svg/>' }) })) }))
} else {
	const spec = { ...req.spec, boxes: req.spec.boxes.filter((b) => !req.edits.some((e) => e.op === 'remove' && e.key === 'panel:' + b)) }
	console.log(JSON.stringify({ spec, applied: req.edits, skipped: [] }))
}
`)
	chmodSync(engine, 0o755)
	const plugins = createPlugins({ data, exclude: [ROOT], path: '', pluginPath: plug })
	const diagrams = createDiagrams({ data, filesDir: (c) => join(data, `${c}.files`), plugins, engineOf: (c) => (c === 'x' ? 'excalidraw' : 'tldraw') })
	mkdirSync(join(data, 'x.files'))
	await assert.rejects(diagrams.put('x', 'row', { spec: { boxes: ['a'] }, mode: 'exact' }), /exact drawings need tldraw/)
	assert.equal((await diagrams.put('x', 'row', { spec: { boxes: ['a'] } })).mode, 'native', 'native by default on Excalidraw')
	const drawn = await diagrams.put('c', 'row', { spec: { boxes: ['a', 'b', 'c'] }, mode: 'native', origin: { x: 10, y: 20 } })
	assert.equal(drawn.engine, 'row', 'the one engine there is, when none is named')
	assert.deepEqual(drawn.place.keys, ['diagram:row:panel:a', 'diagram:row:panel:b', 'diagram:row:panel:c'])
	assert.deepEqual(JSON.parse(readFileSync(join(data, 'c.files/diagrams/row.json'), 'utf8')), { boxes: ['a', 'b', 'c'] }, 'the spec is a file anyone can edit')
	assert.deepEqual(diagrams.list('c').map((d) => [d.name, d.mode, d.file]), [['row', 'native', 'files/diagrams/row.json']])
	// The person deleted b: the engine is told, the spec follows, and b's key is the drawing's to remove.
	const now = { pieces: Object.fromEntries(Object.entries(diagrams.get('c', 'row').last).filter(([k]) => k !== 'panel:b').map(([k, v]) => [k, { box: v.box, text: v.text }])) }
	const synced = await diagrams.sync('c', 'row', now)
	assert.deepEqual(synced.applied, [{ op: 'remove', key: 'panel:b' }])
	assert.deepEqual(synced.place.remove, ['diagram:row:panel:b'])
	assert.deepEqual(JSON.parse(readFileSync(join(data, 'c.files/diagrams/row.json'), 'utf8')).boxes, ['a', 'c'])
	assert.deepEqual(await diagrams.sync('c', 'row', { pieces: Object.fromEntries(Object.entries(diagrams.get('c', 'row').last).map(([k, v]) => [k, { box: v.box, text: v.text }])) }), { name: 'row', edits: [], applied: [], skipped: [] }, 'nothing done, nothing asked')
	// Exact asks for pictures; a refused spec and a bad style change nothing.
	assert.ok((await diagrams.put('c', 'row', { mode: 'exact' })).place.pictures.every((p) => p.svg))
	await assert.rejects(diagrams.put('c', 'row', { spec: { boxes: 'no' } }), /row: boxes: a list/)
	await assert.rejects(diagrams.put('c', 'row', { style: 'nope' }), /no house style "nope"/)
	await assert.rejects(diagrams.put('c', 'Bad Name', { spec: {} }), /isn't a diagram name/)
	writeFileSync(join(data, 'c.files/ours.json'), JSON.stringify({ name: 'ours', rules: [{ match: { kind: 'panel' }, style: { color: 'violet' } }] }))
	const styled = await diagrams.put('c', 'row', { mode: 'native', style: 'files/ours.json' })
	assert.ok(styled.place.tg.nodes.every((n) => n.style.color === 'violet'), 'a house style from the canvas\'s files')
	await assert.rejects(diagrams.put('c', 'row', { style: 'files/../../etc/passwd' }), /outside the canvas's files/)
	await assert.rejects(diagrams.put('c', 'row', { style: '/etc/passwd' }), /never|files\/PATH/)
	assert.deepEqual(diagrams.release('c', 'row'), { name: 'row', released: 2 })
	assert.deepEqual(diagrams.list('c'), [])
	ok('server: the spec is a file, edits go through the engine, removed pieces are named, styles and specs are checked first')

	// ---- the open-diagram engine itself, when it can run ---------------------------------------------------------------------
	const od = join(ROOT, 'examples/toucan-diagram-open-diagram')
	const ask = (verb, input) => {
		const r = spawnSync(od, [verb], { input: JSON.stringify(input), encoding: 'utf8' })
		if (r.status) throw new Error(r.stderr)
		return JSON.parse(r.stdout)
	}
	if (spawnSync('python3', ['-c', 'import open_diagram']).status === 0) {
		const spec = { title: 'T', columns: [[{ id: 'a', title: 'A' }], [{ id: 'b', title: 'B' }, { id: 'c', title: 'C' }]], links: [{ from: 'a', to: 'b' }] }
		const laid = ask('layout', { spec, pictures: true })
		assert.deepEqual(laid.pieces.map((p) => p.key), ['panel:a', 'panel:b', 'panel:c', 'link:a->b'])
		assert.ok(laid.pieces.every((p) => p.svg.startsWith('<svg')))
		const now = Object.fromEntries(laid.pieces.filter((p) => p.kind === 'panel').map((p) => [p.key, p.box]))
		const out = ask('edit', { spec, edits: [{ op: 'move', key: 'panel:c', box: { ...now['panel:a'], y: now['panel:a'].y + 200 }, layout: now }, { op: 'relabel', key: 'panel:a', text: 'Alpha\nfirst' }, { op: 'link', from: 'panel:c', to: 'panel:a' }, { op: 'remove', key: 'panel:nope' }] })
		assert.deepEqual(out.spec.columns.map((c) => c.map((p) => p.id)), [['a', 'c'], ['b']], 'dropped under A: C joins its column')
		assert.deepEqual(out.spec.columns[0][0], { id: 'a', title: 'Alpha', sub: 'first' })
		assert.deepEqual(out.skipped.map((s) => s.edit.op), ['remove'])
		assert.equal(spawnSync(od, ['layout'], { input: JSON.stringify({ spec: { title: 'x' } }), encoding: 'utf8' }).status, 1, 'a spec open-diagram refuses is refused')
		ok('open-diagram engine: layout with pictures, and moves, retitles and links as spec edits')
	} else ok('open-diagram engine: skipped (pip install open-diagram)')
} finally {
	rmSync(tmp, { recursive: true, force: true })
}
