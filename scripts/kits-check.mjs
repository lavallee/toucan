// Kits (lib/kits.mjs, server/kits.mjs) without a browser: templates are checked, laid out with wrapping and growing, and
// kept per canvas or shared, a canvas's own winning; and a kit shape's record is one the server's schema accepts.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTLSchema, defaultBindingSchemas, defaultShapeSchemas } from '@tldraw/tlschema'
import { BUILTIN_KITS, bakeKit, checkKit, fieldsOf, kitFonts, kitText, layoutKit, toneOf } from '../lib/kits.mjs'
import { KIT_SHAPE, kitShapeProps } from '../lib/kit-schema.mjs'
import { createKits, KitError } from '../server/kits.mjs'

const ok = (m) => console.log(`ok  ${m}`)
// Words of 7px a letter at 12px, wrapped greedily: enough to check the layout's arithmetic.
const measure = (t, { size, width }) => {
	const W = (s) => (s.length * 7 * size) / 12
	const out = []
	let cur = ''
	for (const word of t.split(' ')) {
		const next = cur ? `${cur} ${word}` : word
		if (W(next) > width && cur) out.push({ text: cur, w: W(cur) }), (cur = word)
		else cur = next
	}
	out.push({ text: cur, w: W(cur) })
	return out
}

for (const kit of Object.values(BUILTIN_KITS)) assert.ok(!(checkKit(kit) instanceof Error), `${kit.id}: ${checkKit(kit).message}`)
assert.match(checkKit({ id: 'Bad' }).message, /id: lower case/)
assert.match(checkKit({ id: 'x', fields: { a: { kind: 'text' } }, rows: [{ type: 'text', field: 'b' }] }).message, /rows\[0\]\.field: "b" isn't one of the kit's fields/)
assert.match(checkKit({ id: 'x', rows: [] }).message, /draws something/)
assert.match(checkKit({ id: 'x', fields: { t: {} }, rows: [{ type: 'band', rows: [{ type: 'wiggle' }] }] }).message, /rows\[0\]\.rows\[0\]\.type/)
assert.match(checkKit({ id: 'x', fields: { t: {} }, parts: [{ type: 'box' }] }).message, /parts\[0\]\.at/)
ok('templates: the built-in kits are sound, and a bad one is refused by what is wrong')

// Admiralty kits: text in the palette's fonts, capitals where asked, and a frame's inner rule.
assert.match(checkKit({ id: 'x', fields: { t: {} }, rows: [{ type: 'text', field: 't', font: 'comic' }] }).message, /rows\[0\]\.font: one of sans, serif, mono, draw/)
assert.match(checkKit({ id: 'x', fields: { t: {} }, frame: { inset: 'navy' }, rows: [{ type: 'text', field: 't' }] }).message, /frame\.inset/)
const plate = layoutKit(BUILTIN_KITS.plate, { w: 420, fields: fieldsOf(BUILTIN_KITS.plate, { kicker: 'Fig. 2', title: 'The canvas', source: 'toucan 0.24' }) }, measure)
const textOf = (out, t) => out.items.find((i) => i.type === 'text' && i.lines[0].text === t)
assert.equal(textOf(plate, 'Fig. 2')?.font, 'sans', 'a kicker is text, as written: no uppercase mono labels')
assert.equal(textOf(plate, 'The canvas')?.font, 'serif', 'a plate title is display type')
assert.deepEqual(kitFonts(BUILTIN_KITS.plate).sort(), ['sans', 'serif'], 'what an export has to carry')
const capped = layoutKit({ id: 'c', fields: { t: {} }, rows: [{ type: 'text', field: 't', caps: true, font: 'mono' }] }, { w: 200, fields: { t: 'Fig. 2' } }, measure)
assert.equal(textOf(capped, 'FIG. 2')?.font, 'mono', 'caps and font, where a kit asks for them')
assert.deepEqual(kitFonts(BUILTIN_KITS.card), ['sans'])
const station = layoutKit(BUILTIN_KITS.station, { w: 240, tone: 'accent', fields: fieldsOf(BUILTIN_KITS.station, { step: '02', title: 'Relay', tiles: ['ws', 'sync'] }) }, measure)
assert.equal(textOf(station, '02')?.font, 'mono', "a station's index number is data, in mono")
assert.equal(textOf(station, 'ws')?.font, 'sans', 'its tags are text')
const buff = layoutKit(BUILTIN_KITS.station, { w: 240, tone: 'buff', fields: { title: 'Partner' } }, measure)
assert.equal(toneOf(BUILTIN_KITS.station, 'buff').fill, 'yellow.semi', 'a tint tone is its fill')
assert.equal(toneOf(BUILTIN_KITS.station, 'buff').edge, 'black.solid', 'and keeps an ink outline')
assert.ok(buff.items.length, 'and draws')
ok('admiralty kits: fonts by role, capitals where asked, tints as fills, and the fonts an export carries')

const panel = BUILTIN_KITS.panel
const short = layoutKit(panel, { w: 300, tone: 'accent', fields: fieldsOf(panel, { title: 'API', step: '2', tiles: ['a', 'b'] }) }, measure)
const long = layoutKit(panel, { w: 300, tone: 'accent', fields: fieldsOf(panel, { title: 'API', sub: 'one two three four five six seven eight nine ten eleven twelve thirteen', tiles: ['alpha beta', 'gamma delta', 'epsilon zeta', 'eta theta', 'iota kappa'] }) }, measure)
assert.ok(long.h > short.h, 'a longer subtitle and more tiles make a taller panel')
assert.equal(layoutKit(panel, { w: 300, h: 500, fields: { title: 'x' } }, measure).h, 500, 'a shape taller than its content keeps its height')
const badge = short.items.find((i) => i.type === 'text' && i.lines[0].text === '2')
assert.ok(badge && badge.color === 'tone.badgeText', 'the step badge is drawn, in the tone\'s colours')
const tiles = short.items.filter((i) => i.type === 'text' && ['a', 'b'].includes(i.lines[0].text))
assert.equal(tiles.length, 2)
assert.ok(!short.items.some((i) => i.type === 'text' && i.lines[0].text === ''), 'an empty field draws nothing')
const wrapped = layoutKit(BUILTIN_KITS.card, { w: 200, fields: { title: 'T', body: 'a b c d e f g h i j k l m n o p q r s t u v w x y z' } }, measure).items.find((i) => i.lines?.length > 1)
assert.ok(wrapped.lines.every((l) => l.w <= 200 - 32), 'body text wraps inside the padding')
assert.deepEqual(fieldsOf(panel, { tiles: 'a\nb', step: 3 }), { title: 'Title', tiles: ['a', 'b'], step: '3' }, 'defaults filled, lists split, text as text')
assert.equal(kitText(panel, { title: 'API', sub: 'REST', tiles: ['a', 'b'] }), 'API\nREST\na · b')
// A baked kit's parts sit against its edges and grow with it.
const baked = checkKit({ id: 'b', h: 100, fields: { t: { kind: 'text' } }, parts: [{ type: 'box', at: { left: 0, right: 0, top: 0, h: 30 }, fill: 'black.semi' }, { type: 'text', field: 't', at: { left: 10, right: 10, bottom: 0, h: 40 } }] })
const laid = layoutKit(baked, { w: 200, h: 100, fields: { t: 'hi' } }, measure)
assert.deepEqual(laid.items[0], { type: 'rect', x: 0, y: 0, w: 200, h: 30, fill: 'black.semi', stroke: 'none', width: 1, radius: 0, dash: undefined })
assert.ok(laid.items[1].y > 60, 'a part held to the bottom edge sits at the bottom')
ok('layout: text wraps, the shape grows, empty fields vanish, badges and chips drawn, parts held to edges')

// Baking: what was drawn, made into a template.
const drawn = [
	{ type: 'box', box: { x: 0, y: 0, w: 300, h: 140 }, shape: 'rounded', radius: 10, color: 'grey', fill: 'semi', dash: 'solid' },
	{ type: 'box', box: { x: 0, y: 0, w: 300, h: 40 }, shape: 'rectangle', color: 'violet', fill: 'solid', dash: 'none', text: '{title=Orders API}', label: 'black', size: 15, align: 'start', bold: true },
	{ type: 'text', box: { x: 12, y: 50, w: 276, h: 20 }, color: 'grey', size: 12, text: '{sub=REST}' },
	{ type: 'text', box: { x: 12, y: 100, w: 276, h: 28 }, color: 'black', size: 12, text: '{tiles[]=orders|refunds}' },
	{ type: 'text', box: { x: 250, y: 50, w: 40, h: 20 }, color: 'grey', size: 10, text: 'v2' },
]
const { kit: bakedKit, values } = bakeKit(drawn, { id: 'service', w: 300, h: 140 })
assert.deepEqual(bakedKit.frame, { fill: 'solid', stroke: 'grey.solid', width: 1, radius: 10 }, 'the box as big as the drawing is the frame')
assert.deepEqual(bakedKit.parts.map((p) => [p.type, p.field ?? p.text]), [['box', undefined], ['text', 'title'], ['text', 'sub'], ['chips', 'tiles'], ['text', 'v2']])
assert.deepEqual(bakedKit.parts[0].at, { left: 0, right: 0, top: 0, h: 40 }, 'a band across the top stays across the top')
assert.deepEqual(bakedKit.parts[3].at, { left: 12, right: 12, bottom: 12, h: 28 }, 'what sits low is held to the bottom')
assert.deepEqual(bakedKit.parts[4].at, { right: 10, w: 40, top: 50, h: 20 }, 'what sits right is held to the right')
assert.equal(bakedKit.parts[0].fill, 'violet.semi', "a solid fill is its colour's tint, so the kit follows the palette")
assert.deepEqual(values, { title: 'Orders API', sub: 'REST', tiles: ['orders', 'refunds'] })
assert.deepEqual(bakedKit.fields.tiles, { kind: 'list', default: ['orders', 'refunds'] })
const wider = layoutKit(bakedKit, { w: 400, h: 140, fields: values }, measure)
assert.equal(wider.items[0].w, 400, 'and stretches with the shape')
const autoBaked = bakeKit([{ type: 'box', box: { x: 0, y: 0, w: 200, h: 80 }, shape: 'rectangle', color: 'blue', fill: 'semi', dash: 'solid', text: 'Hello' }, { type: 'text', box: { x: 10, y: 50, w: 100, h: 20 }, color: 'black', size: 12, text: 'world' }], { id: 'a', w: 200, h: 80 })
assert.deepEqual(autoBaked.values, { title: 'Hello', sub: 'world' }, 'with no {…} anywhere, every text is a field, in reading order')
assert.match(bakeKit([{ type: 'text', box: { x: 0, y: 0, w: 10, h: 10 }, text: '{a}' }, { type: 'text', box: { x: 0, y: 20, w: 10, h: 10 }, text: '{a}' }], { id: 'b', w: 10, h: 30 }).message, /both \{a\}/)
assert.match(bakeKit([], { id: 'c', w: 1, h: 1 }).message, /nothing to bake/)
ok('bake: the frame, parts held to their edges, fields from {…} or in reading order, colours as palette tokens')

// The server's rooms accept a kit shape, and refuse one that isn't.
const schema = createTLSchema({ shapes: { ...defaultShapeSchemas, [KIT_SHAPE]: { props: kitShapeProps } }, bindings: defaultBindingSchemas })
const shape = { id: 'shape:k', typeName: 'shape', type: 'kit', x: 0, y: 0, rotation: 0, index: 'a1', parentId: 'page:page', isLocked: false, opacity: 1, meta: {}, props: { w: 300, h: 80, kit: 'panel', tone: 'accent', fields: { title: 'API', tiles: ['a'] } } }
assert.doesNotThrow(() => schema.types.shape.validate(shape))
assert.throws(() => schema.types.shape.validate({ ...shape, props: { ...shape.props, w: 0 } }))
ok('schema: a kit shape is a valid record')

const tmp = mkdtempSync(join(tmpdir(), 'toucan-kits-'))
try {
	const told = []
	const kits = createKits({ data: tmp, filesDir: (c) => join(tmp, `${c}.files`), broadcast: (c, m) => told.push([c, m.type]), canvasNames: () => ['a', 'b'] })
	assert.deepEqual(kits.list('a').map((k) => [k.id, k.source]), Object.keys(BUILTIN_KITS).map((id) => [id, 'built-in']))
	const mine = { id: 'note', fields: { text: { kind: 'text' } }, rows: [{ type: 'text', field: 'text' }] }
	assert.equal(kits.put('a', 'note', mine).file, 'files/kits/note.json')
	assert.deepEqual(told, [['a', 'kits']], "a canvas's own kit is news to its tabs")
	assert.deepEqual(kits.list('b').map((k) => k.id), Object.keys(BUILTIN_KITS), "and only that canvas's")
	kits.put('a', 'card', { ...BUILTIN_KITS.card, frame: { ...BUILTIN_KITS.card.frame, radius: 0 } }, { shared: true })
	assert.deepEqual(told.slice(1), [['a', 'kits'], ['b', 'kits']], 'a shared kit tells every canvas')
	assert.equal(kits.get('b', 'card').source, 'shared', 'a shared kit wins over a built-in one')
	kits.put('a', 'card', BUILTIN_KITS.card)
	assert.equal(kits.get('a', 'card').source, 'canvas', "and a canvas's own over a shared one")
	writeFileSync(join(tmp, 'a.files/kits/broken.json'), '{ nope')
	assert.match(kits.list('a').find((k) => k.id === 'broken').problem, /not JSON/)
	assert.throws(() => kits.put('a', 'x', { id: 'y', rows: [{ type: 'text', text: 'a' }] }), (e) => e instanceof KitError && /id: "y" but saved as "x"/.test(e.message))
	assert.throws(() => kits.remove('a', 'panel'), /built in; there's nothing to remove/)
	kits.remove('a', 'note')
	assert.ok(!kits.list('a').some((k) => k.id === 'note'))
	assert.equal(JSON.parse(readFileSync(join(tmp, '_kits/card.json'), 'utf8')).frame.radius, 0)
	ok("kits: a canvas's own, shared, built in; the nearest wins; saved checked; tabs told")
} finally {
	rmSync(tmp, { recursive: true, force: true })
}
