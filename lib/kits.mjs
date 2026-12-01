// Kits: shapes made from a template, drawn by one tldraw shape type, `kit` (app/kit-shape.tsx).
//
// A kit is a small JSON template: the fields a shape fills in, the tones it comes in, a frame, and rows stacked inside it
// (a header band, text, a row of chips, a rule), or parts placed against its edges (what `toucan kit bake` makes from
// shapes a person or agent drew). Its colours are palette tokens, so a kit follows the canvas palette:
//
//   "grey.semi"   a tldraw colour and its variant (solid, semi, fill...)       "text", "background", "solid"   the palette's own
//   "tone.head"   the value the shape's tone gives `head` in `tones`          "#ffe08a"                       a colour as is
//   "none"        nothing
//
// Text takes a `font` from the palette's four (sans, the default; serif; mono; draw) and `caps: true` to set it in
// capitals. A frame can have an `inset`: a second hairline inside its edge.
//
// A shape stores only { kit, tone, fields, w, h }: its look comes from the template, so changing a kit restyles every shape
// made from it. Built-in kits are here; a canvas's own live in its files (`files/kits/ID.json`) and shared ones in the data
// folder (`_kits/ID.json`), served by server/kits.mjs. Plain JS, shared by the app, server and CLI.

export const KIT_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/
export const FIELD_KINDS = ['text', 'list']
export const KIT_FONTS = ['sans', 'serif', 'mono', 'draw']

// open-diagram's panel: a raised body, a header band in the panel's tone with a step badge, its title and subtitle, then its tiles.
const PANEL = {
	id: 'panel',
	title: 'Panel',
	description: "A part of a system: a header in its tone, a title and subtitle, and tiles for what's inside. open-diagram's panel.",
	w: 300,
	fields: { title: { kind: 'text', default: 'Title' }, sub: { kind: 'text' }, step: { kind: 'text' }, body: { kind: 'text' }, tiles: { kind: 'list' } },
	tones: {
		default: { head: 'black.semi', title: 'text', sub: 'grey.solid', badge: 'yellow.semi', badgeText: 'text' },
		neutral: { head: 'black.semi', title: 'text', sub: 'grey.solid', badge: 'yellow.semi', badgeText: 'text' },
		accent: { head: 'yellow.semi', title: 'text', sub: 'grey.solid', badge: 'black.solid', badgeText: 'background' },
		dark: { head: 'black.solid', title: 'background', sub: 'grey.semi', badge: 'yellow.semi', badgeText: 'text' },
	},
	frame: { fill: 'grey.semi', stroke: 'grey.solid', width: 1, radius: 6, depth: 4 },
	rows: [
		{ type: 'band', fill: 'tone.head', pad: [10, 12, 10, 12], badge: { field: 'step', fill: 'tone.badge', color: 'tone.badgeText', size: 11 }, rows: [
			{ type: 'text', field: 'title', size: 14.5, weight: 'bold', color: 'tone.title' },
			{ type: 'text', field: 'sub', size: 11, color: 'tone.sub', pad: [2, 0, 0, 0] },
		] },
		{ type: 'text', field: 'body', size: 12, color: 'text', pad: [10, 12, 0, 12] },
		{ type: 'chips', field: 'tiles', pad: [12, 12, 12, 12], gap: 8, chip: { h: 30, size: 12, pad: 10, fill: 'solid', stroke: 'black.solid', color: 'text', radius: 3, depth: 3 } },
	],
}

// A note to read: a bold title and wrapped text, on a quiet card. The explainer card on a system canvas.
const CARD = {
	id: 'card',
	title: 'Card',
	description: 'A titled block of text that wraps and grows: an explanation, a step, a decision.',
	w: 360,
	fields: { title: { kind: 'text', default: 'Title' }, body: { kind: 'text' }, tiles: { kind: 'list' } },
	tones: {
		default: { fill: 'solid', edge: 'grey.solid', title: 'text' },
		accent: { fill: 'yellow.semi', edge: 'yellow.solid', title: 'text' },
		dark: { fill: 'black.solid', edge: 'black.solid', title: 'background', body: 'background' },
		quiet: { fill: 'grey.semi', edge: 'grey.semi', title: 'text' },
	},
	frame: { fill: 'tone.fill', stroke: 'tone.edge', width: 1, radius: 8 },
	rows: [
		{ type: 'text', field: 'title', size: 14, weight: 'bold', color: 'tone.title', pad: [14, 16, 0, 16] },
		{ type: 'text', field: 'body', size: 12.5, color: 'tone.body', pad: [6, 16, 0, 16] },
		{ type: 'chips', field: 'tiles', pad: [10, 16, 0, 16], gap: 6, chip: { h: 24, size: 11, pad: 8, fill: 'grey.semi', stroke: 'none', color: 'text', radius: 12 } },
		{ type: 'space', h: 14 },
	],
}

// ---- Admiralty: Lyra Forge's collateral, drawn like a chart -----------------------------------------------------------
//
// Four kits for diagrams and figures that sit beside Lyra Forge pages (docs/admiralty.md). They use palette tokens and the
// palette's fonts, so they work on any palette, and on `admiralty` they read in its navy and chart type, as the identity sets
// it (tron brand/identity/site): Instrument Serif for display, Source Sans 3 for text, Fragment Mono only for data (an index
// number, a figure, a date), never uppercase labels; chart magenta only for the one hot spot in a view.

// A figure's title block, as a chart's cartouche: a double rule, a kicker, a display title, a line of text, a source.
const PLATE = {
	id: 'plate',
	title: 'Plate',
	description: "A figure's title block, as a chart's cartouche: kicker, display title, a line of text, and where it comes from.",
	w: 420,
	fields: { kicker: { kind: 'text', default: 'Figure 1' }, title: { kind: 'text', default: 'Title' }, body: { kind: 'text' }, source: { kind: 'text' } },
	tones: {
		default: { fill: 'solid', edge: 'text', inset: 'text', mark: 'grey.solid', title: 'text', body: 'grey.solid', rule: 'black.semi' },
		dark: { fill: 'black.fill', edge: 'black.fill', inset: 'grey.solid', mark: 'grey.semi', title: 'background', body: 'grey.semi', rule: 'grey.solid' },
		quiet: { fill: 'none', edge: 'none', inset: 'none', mark: 'grey.solid', title: 'text', body: 'grey.solid', rule: 'black.semi' },
	},
	frame: { fill: 'tone.fill', stroke: 'tone.edge', width: 1.25, radius: 0, inset: { stroke: 'tone.inset', gap: 4, width: 0.75 } },
	rows: [
		{ type: 'text', field: 'kicker', size: 12.5, weight: 'bold', color: 'tone.mark', pad: [20, 22, 0, 22] },
		{ type: 'text', field: 'title', font: 'serif', size: 32, color: 'tone.title', pad: [4, 22, 0, 22] },
		{ type: 'text', field: 'body', size: 13.5, color: 'tone.body', pad: [8, 22, 0, 22] },
		{ type: 'space', h: 14 },
		{ type: 'rule', color: 'tone.rule', pad: [0, 22, 0, 22] },
		{ type: 'text', field: 'source', size: 11.5, color: 'tone.body', pad: [8, 22, 0, 22] },
		{ type: 'space', h: 18 },
	],
}

// The Admiralty tints by the names a kit's tone uses: categories, drawn as fills (app/canvas-palettes.ts).
export const TINT_TONES = { shallows: 'blue', mist: 'light-blue', buff: 'yellow', drying: 'light-green', rose: 'light-violet', sand: 'light-red' }

// A part of a system, as a charted station: a rule in its tone across the top, an index number, a title, a line, and tags.
const STATION = {
	id: 'station',
	title: 'Station',
	description: 'A part of a system: a rule in its tone, an index number, a title and a line, and tags for what it holds.',
	w: 240,
	fields: { step: { kind: 'text' }, title: { kind: 'text', default: 'Title' }, sub: { kind: 'text' }, tiles: { kind: 'list' } },
	// Ink outlines everywhere; a tint tone is a fill and a deeper rule of the same tint (docs/admiralty.md).
	tones: {
		default: { fill: 'solid', edge: 'black.solid', bar: 'black.solid', mark: 'grey.solid', title: 'text', sub: 'grey.solid', chip: 'black.semi', chipText: 'text' },
		neutral: { fill: 'none', edge: 'grey.solid', bar: 'grey.solid', mark: 'grey.solid', title: 'text', sub: 'grey.solid', chip: 'grey.semi', chipText: 'text' },
		accent: { fill: 'violet.semi', edge: 'violet.solid', bar: 'violet.solid', mark: 'violet.solid', title: 'text', sub: 'grey.solid', chip: 'solid', chipText: 'text' },
		dark: { fill: 'black.fill', edge: 'black.fill', bar: 'grey.solid', mark: 'grey.semi', title: 'background', sub: 'grey.semi', chip: 'grey.solid', chipText: 'background' },
		...Object.fromEntries(Object.entries(TINT_TONES).map(([tone, color]) => [tone, { fill: `${color}.semi`, edge: 'black.solid', bar: `${color}.fill`, mark: 'grey.solid', title: 'text', sub: 'grey.solid', chip: 'solid', chipText: 'text' }])),
	},
	frame: { fill: 'tone.fill', stroke: 'tone.edge', width: 1, radius: 2 },
	rows: [
		{ type: 'rule', width: 3, color: 'tone.bar' },
		{ type: 'text', field: 'step', font: 'mono', size: 11, color: 'tone.mark', pad: [10, 14, 0, 14] },
		{ type: 'text', field: 'title', size: 15.5, weight: 'bold', color: 'tone.title', pad: [4, 14, 0, 14] },
		{ type: 'text', field: 'sub', size: 12.5, color: 'tone.sub', pad: [2, 14, 0, 14] },
		{ type: 'chips', field: 'tiles', pad: [10, 14, 0, 14], gap: 5, chip: { h: 22, size: 11.5, pad: 8, fill: 'tone.chip', stroke: 'none', color: 'tone.chipText', radius: 2 } },
		{ type: 'space', h: 14 },
	],
}

// The one thing to notice, as a chart's caution: a bar in magenta, a kicker, and the text. One to a view: it's the hot spot.
const BEACON = {
	id: 'beacon',
	title: 'Beacon',
	description: "The one thing to notice in a view: a decision, a timing, a caution. A coloured bar, a kicker and text.",
	w: 300,
	fields: { kicker: { kind: 'text', default: 'Note' }, body: { kind: 'text', default: 'What to notice' } },
	tones: {
		default: { fill: 'violet.semi', bar: 'violet.solid', mark: 'violet.solid', body: 'text' },
		source: { fill: 'blue.semi', bar: 'black.solid', mark: 'grey.solid', body: 'text' },
		quiet: { fill: 'solid', bar: 'grey.solid', mark: 'grey.solid', body: 'text' },
		dark: { fill: 'black.fill', bar: 'light-violet.fill', mark: 'light-violet.fill', body: 'background' },
	},
	frame: { fill: 'tone.fill', stroke: 'none', radius: 0 },
	rows: [
		{ type: 'text', field: 'kicker', size: 12.5, weight: 'bold', color: 'tone.mark', pad: [12, 16, 0, 20] },
		{ type: 'text', field: 'body', size: 14, color: 'tone.body', pad: [3, 16, 14, 20] },
	],
	parts: [{ type: 'box', at: { left: 0, top: 0, bottom: 0, w: 4 }, fill: 'tone.bar', stroke: 'none' }],
}

// A number worth reading, as a chart's sounding: the figure in display type, what it counts, and its source.
const SOUNDING = {
	id: 'sounding',
	title: 'Sounding',
	description: 'One figure worth reading: the number large, what it counts, and its source and date.',
	w: 200,
	fields: { value: { kind: 'text', default: '0' }, label: { kind: 'text', default: 'What it counts' }, source: { kind: 'text' } },
	tones: {
		default: { figure: 'text', label: 'text', source: 'grey.solid', rule: 'text' },
		accent: { figure: 'violet.solid', label: 'text', source: 'grey.solid', rule: 'violet.solid' },
	},
	frame: { fill: 'none', stroke: 'none', radius: 0 },
	rows: [
		{ type: 'rule', width: 1.5, color: 'tone.rule' },
		{ type: 'text', field: 'value', font: 'serif', size: 48, color: 'tone.figure', pad: [6, 0, 0, 0] },
		{ type: 'text', field: 'label', size: 13.5, color: 'tone.label', pad: [0, 0, 0, 0] },
		{ type: 'text', field: 'source', size: 11, color: 'tone.source', pad: [4, 0, 0, 0] },
		{ type: 'space', h: 4 },
	],
}

export const BUILTIN_KITS = { panel: PANEL, card: CARD, plate: PLATE, station: STATION, beacon: BEACON, sounding: SOUNDING }

// ---- checking a template ---------------------------------------------------------------------------------------------

const isNum = (v, min = -1e6, max = 1e6) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const isPad = (p) => p === undefined || isNum(p, 0, 200) || (Array.isArray(p) && (p.length === 2 || p.length === 4) && p.every((v) => isNum(v, 0, 200)))
const isPaint = (p) => p === undefined || (typeof p === 'string' && p.length < 64)

/** A template checked, or an Error saying what's wrong with it. */
export function checkKit(kit, { id } = {}) {
	const bad = (m) => new Error(m)
	if (!kit || typeof kit !== 'object' || Array.isArray(kit)) return bad('a kit is an object: { "id", "fields", "rows" or "parts" }')
	if (id !== undefined && kit.id !== undefined && kit.id !== id) return bad(`id: "${kit.id}" but saved as "${id}"`)
	const kid = kit.id ?? id
	if (!KIT_ID.test(kid ?? '')) return bad(`id: lower case letters, digits, and . _ - after the first (got "${kid}")`)
	if (kit.fields !== undefined && (typeof kit.fields !== 'object' || Array.isArray(kit.fields))) return bad('fields: { name: { "kind": "text" | "list", "default"? } }')
	for (const [name, f] of Object.entries(kit.fields ?? {})) {
		if (!/^[a-z][a-z0-9_]{0,31}$/.test(name)) return bad(`fields.${name}: a field name is lower case letters, digits and _`)
		if (!f || !FIELD_KINDS.includes(f.kind ?? 'text')) return bad(`fields.${name}.kind: one of ${FIELD_KINDS.join(', ')}`)
	}
	if (kit.tones !== undefined && (typeof kit.tones !== 'object' || Array.isArray(kit.tones))) return bad('tones: { name: { token: paint } }')
	if (kit.w !== undefined && !isNum(kit.w, 20, 4000)) return bad('w: a default width from 20 to 4000')
	if (kit.h !== undefined && !isNum(kit.h, 10, 4000)) return bad('h: a default height from 10 to 4000')
	const f = kit.frame ?? {}
	if (f.inset !== undefined && (typeof f.inset !== 'object' || !isPaint(f.inset.stroke) || (f.inset.gap !== undefined && !isNum(f.inset.gap, 0, 100)) || (f.inset.width !== undefined && !isNum(f.inset.width, 0, 20)))) return bad('frame.inset: { stroke, gap (0-100), width (0-20) }')
	if (!isPaint(f.fill) || !isPaint(f.stroke) || (f.radius !== undefined && !isNum(f.radius, 0, 200)) || (f.width !== undefined && !isNum(f.width, 0, 20)) || (f.depth !== undefined && !isNum(f.depth, 0, 20))) return bad('frame: { fill, stroke, width (0-20), radius (0-200), depth (0-20) }')
	const known = new Set(Object.keys(kit.fields ?? {}))
	const checkRows = (rows, where) => {
		if (!Array.isArray(rows)) return bad(`${where}: a list`)
		for (const [i, r] of rows.entries()) {
			const at = `${where}[${i}]`
			if (!r || !['text', 'band', 'chips', 'rule', 'space'].includes(r.type)) return bad(`${at}.type: text, band, chips, rule or space`)
			if (!isPad(r.pad)) return bad(`${at}.pad: a number, [v, h] or [top, right, bottom, left]`)
			if (r.field !== undefined && !known.has(r.field)) return bad(`${at}.field: "${r.field}" isn't one of the kit's fields`)
			for (const t of [r, r.chip, r.badge]) if (t?.font !== undefined && !KIT_FONTS.includes(t.font)) return bad(`${at}.font: one of ${KIT_FONTS.join(', ')}`)
			if (r.type === 'text' && r.field === undefined && typeof r.text !== 'string') return bad(`${at}: a text row shows a field or some text`)
			if (r.type === 'chips' && r.field === undefined) return bad(`${at}: chips show a list field`)
			if (r.type === 'band') {
				const inner = checkRows(r.rows ?? [], `${at}.rows`)
				if (inner) return inner
				if (r.badge && !known.has(r.badge.field)) return bad(`${at}.badge.field: one of the kit's fields`)
			}
		}
		return null
	}
	const rows = checkRows(kit.rows ?? [], 'rows')
	if (rows) return rows
	if (kit.parts !== undefined) {
		if (!Array.isArray(kit.parts)) return bad('parts: a list')
		for (const [i, p] of kit.parts.entries()) {
			if (!p || !['box', 'text', 'chips'].includes(p.type)) return bad(`parts[${i}].type: box, text or chips`)
			if (!p.at || typeof p.at !== 'object') return bad(`parts[${i}].at: { left, top, right, bottom, w, h } against the shape's edges`)
			if (p.field !== undefined && !known.has(p.field)) return bad(`parts[${i}].field: "${p.field}" isn't one of the kit's fields`)
			for (const t of [p, p.chip]) if (t?.font !== undefined && !KIT_FONTS.includes(t.font)) return bad(`parts[${i}].font: one of ${KIT_FONTS.join(', ')}`)
		}
	}
	if (!(kit.rows?.length || kit.parts?.length)) return bad('a kit draws something: give rows or parts')
	return { ...kit, id: kid }
}

// ---- laying a kit out ------------------------------------------------------------------------------------------------
//
// layoutKit(kit, { w, h, tone, fields }, measure) -> { h, items } where items are drawn in order:
//   { type: 'rect', x, y, w, h, fill, stroke, width, radius, clip? }     paints are still tokens; the app resolves them
//   { type: 'text', x, y, w, size, weight, font, color, align, lines: [{ text, x, y, w }] }
// `measure(text, { size, weight, font, width })` -> [{ text, w }] lines, wrapped at width (the app's comes from the browser).
// The height is the content's or the shape's, whichever is more: a kit grows to show everything.

const pads = (p) => (p === undefined ? [0, 0, 0, 0] : typeof p === 'number' ? [p, p, p, p] : p.length === 2 ? [p[0], p[1], p[0], p[1]] : p)
const valueOf = (fields, name) => fields?.[name]
const filled = (v) => (Array.isArray(v) ? v.some((x) => String(x).trim()) : v !== undefined && v !== null && String(v).trim() !== '')
const cased = (r, v) => (r?.caps ? String(v).toUpperCase() : String(v))
export const toneOf = (kit, tone) => kit.tones?.[tone] ?? kit.tones?.default ?? {}

export function layoutKit(kit, { w, h = 0, tone = 'default', fields = {} }, measure) {
	const items = []
	const lineH = (size) => Math.round(size * 1.35 * 10) / 10
	function text(r, x, y, width, value) {
		const size = r.size ?? 12
		const font = r.font ?? 'sans'
		const lines = []
		let yy = y
		for (const para of cased(r, value).split('\n')) {
			const wrapped = para ? measure(para, { size, weight: r.weight ?? 'normal', font, width }) : [{ text: '', w: 0 }]
			for (const l of wrapped) {
				const lx = r.align === 'middle' ? x + (width - l.w) / 2 : r.align === 'end' ? x + width - l.w : x
				lines.push({ text: l.text, x: lx, y: yy, w: l.w })
				yy += lineH(size)
			}
		}
		items.push({ type: 'text', x, y, w: width, size, weight: r.weight ?? 'normal', font, color: r.color ?? 'text', align: r.align ?? 'start', lines })
		return yy - y
	}
	function chips(r, x, y, width, list) {
		const c = r.chip ?? {}
		const ch = c.h ?? 28, gap = r.gap ?? 8, cpad = c.pad ?? 10, size = c.size ?? 12
		let cx = x, cy = y
		const font = c.font ?? 'sans'
		for (const label of list.map((v) => cased(c, v)).filter((s) => s.trim())) {
			const [line] = measure(label, { size, weight: c.weight ?? 'normal', font, width: 10000 })
			const cw = Math.min(width, Math.ceil((line?.w ?? 0) + cpad * 2))
			if (cx > x && cx + cw > x + width) (cx = x), (cy += ch + gap)
			if (c.depth) items.push({ type: 'rect', x: cx + c.depth, y: cy - c.depth, w: cw, h: ch, fill: c.stroke ?? 'text', stroke: 'none', radius: c.radius ?? 3 })
			items.push({ type: 'rect', x: cx, y: cy, w: cw, h: ch, fill: c.fill ?? 'solid', stroke: c.stroke ?? 'none', width: c.width ?? 1, radius: c.radius ?? 3 })
			const tw = Math.min(line?.w ?? 0, cw - cpad * 2)
			items.push({ type: 'text', x: cx + (cw - tw) / 2, y: cy + (ch - lineH(size)) / 2, w: tw, size, weight: c.weight ?? 'normal', font, color: c.color ?? 'text', align: 'start', lines: [{ text: line?.text ?? label, x: cx + (cw - tw) / 2, y: cy + (ch - lineH(size)) / 2, w: tw }] })
			cx += cw + gap
		}
		return cy + ch - y
	}
	function stack(rows, x, y, width) {
		let yy = y
		for (const r of rows) {
			const [pt, pr, pb, pl] = pads(r.pad)
			const value = r.field !== undefined ? valueOf(fields, r.field) : r.text
			if (r.type === 'space') {
				yy += r.h ?? 8
				continue
			}
			if (r.type === 'rule') {
				items.push({ type: 'rect', x: x + pl, y: yy + pt, w: width - pl - pr, h: r.width ?? 1, fill: r.color ?? 'grey.semi', stroke: 'none' })
				yy += pt + (r.width ?? 1) + pb
				continue
			}
			if (r.type !== 'band' && !filled(value)) continue
			if (r.type === 'text') yy += pt + text(r, x + pl, yy + pt, width - pl - pr, value) + pb
			else if (r.type === 'chips') yy += pt + chips(r, x + pl, yy + pt, width - pl - pr, Array.isArray(value) ? value : String(value).split('\n')) + pb
			else if (r.type === 'band') {
				const at = items.length
				const badge = r.badge && filled(valueOf(fields, r.badge.field)) ? r.badge : null
				const bsize = badge ? Math.round((badge.size ?? 11) * 1.9) : 0
				const inner = stack(r.rows ?? [], x + pl + (badge ? bsize + 8 : 0), yy + pt, width - pl - pr - (badge ? bsize + 8 : 0))
				const bandH = Math.max(pt + inner + pb, badge ? pt + bsize + pb : 0)
				items.splice(at, 0, { type: 'rect', x, y: yy, w: width, h: bandH, fill: r.fill ?? 'grey.semi', stroke: 'none', clip: true })
				if (badge) {
					const by = yy + pt + Math.max(0, (Math.min(inner, bsize * 1.6) - bsize) / 2)
					items.push({ type: 'rect', x: x + pl, y: by, w: bsize, h: bsize, fill: badge.fill ?? 'yellow.semi', stroke: 'none', radius: bsize / 2 })
					const label = String(valueOf(fields, badge.field))
					const bfont = badge.font ?? 'sans'
					const [line] = measure(label, { size: badge.size ?? 11, weight: 'bold', font: bfont, width: 1000 })
					items.push({ type: 'text', x: x + pl, y: by + (bsize - lineH(badge.size ?? 11)) / 2, w: bsize, size: badge.size ?? 11, weight: 'bold', font: bfont, color: badge.color ?? 'text', align: 'middle', lines: [{ text: label, x: x + pl + (bsize - (line?.w ?? 0)) / 2, y: by + (bsize - lineH(badge.size ?? 11)) / 2, w: line?.w ?? 0 }] })
				}
				yy += bandH
			}
		}
		return yy - y
	}
	const contentH = stack(kit.rows ?? [], 0, 0, w)
	// Parts placed against the edges (a baked kit): laid out once the height is known.
	const H = Math.max(h, contentH, 1)
	for (const p of kit.parts ?? []) {
		const a = p.at
		const pw = a.w ?? w - (a.left ?? 0) - (a.right ?? 0)
		const ph = a.h ?? H - (a.top ?? 0) - (a.bottom ?? 0)
		const px = a.left ?? w - (a.right ?? 0) - pw
		const py = a.top ?? H - (a.bottom ?? 0) - ph
		const value = p.field !== undefined ? valueOf(fields, p.field) : p.text
		if (p.type === 'box') items.push({ type: 'rect', x: px, y: py, w: pw, h: ph, fill: p.fill ?? 'none', stroke: p.stroke ?? 'none', width: p.width ?? 1, radius: p.radius ?? 0, dash: p.dash })
		else if (p.type === 'text' && filled(value)) {
			const at = items.length
			const th = text({ ...p, pad: undefined }, px, py, pw, value)
			// Placed in the middle of its box unless it says otherwise, as a box's label is.
			if (p.valign !== 'start') {
				const dy = p.valign === 'end' ? ph - th : (ph - th) / 2
				for (const it of items.slice(at)) (it.y += dy), it.lines.forEach((l) => (l.y += dy))
			}
		} else if (p.type === 'chips' && filled(value)) chips(p, px, py, pw, Array.isArray(value) ? value : String(value).split('\n'))
	}
	return { h: H, contentH, items }
}

/** The palette fonts a kit's text uses (sans when it names none), so an export can carry them. */
export function kitFonts(kit) {
	const out = new Set()
	const walk = (rows) => {
		for (const r of rows ?? []) {
			if (r.type === 'text') out.add(r.font ?? 'sans')
			if (r.type === 'chips') out.add(r.chip?.font ?? 'sans')
			if (r.type === 'band') (r.badge && out.add(r.badge.font ?? 'sans'), walk(r.rows))
		}
	}
	walk(kit?.rows)
	for (const p of kit?.parts ?? []) if (p.type === 'text') out.add(p.font ?? 'sans'); else if (p.type === 'chips') out.add(p.chip?.font ?? 'sans')
	return [...out]
}

/** What a kit shape says, as plain text: its fields' text, title first. For summaries, graphs and Excalidraw. */
export function kitText(kit, fields = {}) {
	const order = Object.keys(kit?.fields ?? fields)
	return order.map((k) => fields[k]).filter(filled).map((v) => (Array.isArray(v) ? v.join(' · ') : String(v))).join('\n')
}

/** A shape's fields, with the kit's defaults where it has none. */
export function fieldsOf(kit, fields = {}) {
	const out = {}
	for (const [k, f] of Object.entries(kit?.fields ?? {})) {
		const v = fields[k] ?? f.default
		if (v !== undefined) out[k] = f.kind === 'list' ? (Array.isArray(v) ? v.map(String) : String(v).split('\n').filter(Boolean)) : String(v)
	}
	return out
}

// ---- baking: shapes someone drew, made into a kit --------------------------------------------------------------------
//
// bakeKit(items, { id, w, h }) -> { kit, values } | Error. `items` are the drawn shapes in a neutral form, each placed in the
// selection's own box (0,0 to w,h), back to front:
//
//   { type: 'box', box, shape: 'rectangle'|'rounded'|'ellipse', radius?, color, fill, dash, text?, label?, size?, align?, valign?, bold? }
//   { type: 'text', box, color, size, align?, bold?, text }
//
// `color` is a tldraw colour name, `fill` its fill style, `size` a font size in px. A box as big as the selection is the frame.
// Text says what's a field: `{title}` or `{title=Orders API}` is a text field, `{tiles[]=a|b|c}` a list drawn as chips; any
// other text stays as it is. With no `{…}` anywhere, every text is a field: the first (top, then left) `title`, the next `sub`,
// then text3, text4... `values` are the fields' current values, for the shape that replaces the drawing.

const FIELD_RE = /^\s*\{\s*([a-z][a-z0-9_]{0,31})(\[\])?\s*(?:=([\s\S]*))?\}\s*$/
const near = (a, b, by = 3) => Math.abs(a - b) <= by
const paintOf = (color, fill) => (fill === 'none' ? 'none' : fill === 'semi' ? 'solid' : fill === 'fill' ? `${color}.fill` : `${color}.semi`)

export function bakeKit(items, { id, title, description, w, h } = {}) {
	if (!items?.length) return new Error('nothing to bake: select the shapes that make the design')
	const kit = { id, title: title ?? id, ...(description && { description }), w: Math.round(w), h: Math.round(h), fields: {}, frame: {}, parts: [] }
	const values = {}
	const anyPlaceholder = items.some((it) => FIELD_RE.test(it.text ?? ''))
	const autoNames = ['title', 'sub']
	let auto = 0
	// Text in reading order gets the automatic names.
	const order = [...items].filter((it) => (it.text ?? '').trim()).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
	const nameOf = new Map()
	for (const it of order) {
		const m = FIELD_RE.exec(it.text)
		if (m) {
			const [, name, list, dflt] = m
			if (kit.fields[name]) return new Error(`two shapes are both {${name}}: a field shows in one place`)
			kit.fields[name] = { kind: list ? 'list' : 'text', ...(dflt !== undefined && dflt !== '' && { default: list ? dflt.split('|') : dflt }) }
			values[name] = list ? (dflt ? dflt.split('|') : []) : dflt ?? ''
			nameOf.set(it, { name, list: !!list })
		} else if (!anyPlaceholder) {
			const name = autoNames[auto] ?? `text${auto + 1}`
			auto++
			kit.fields[name] = { kind: 'text', default: it.text }
			values[name] = it.text
			nameOf.set(it, { name, list: false })
		}
	}
	// A part held to the edges nearest it; stretched where it spans the shape, so it grows as the shape does.
	const at = (b) => {
		const a = {}
		if (near(b.x, 0) && near(b.x + b.w, w)) (a.left = 0), (a.right = 0)
		else if (b.w >= w * 0.8) (a.left = Math.round(b.x)), (a.right = Math.round(w - b.x - b.w))
		else if (b.x + b.w / 2 <= w / 2) (a.left = Math.round(b.x)), (a.w = Math.round(b.w))
		else (a.right = Math.round(w - b.x - b.w)), (a.w = Math.round(b.w))
		if (near(b.y, 0) && near(b.y + b.h, h)) (a.top = 0), (a.bottom = 0)
		else if (b.y + b.h / 2 > h * 0.66) (a.bottom = Math.round(h - b.y - b.h)), (a.h = Math.round(b.h))
		else (a.top = Math.round(b.y)), (a.h = Math.round(b.h))
		return a
	}
	const textPart = (it, box, color, { align, valign } = {}) => {
		const f = nameOf.get(it)
		const base = { at: at(box), size: Math.round(it.size ?? 14), color, align: align ?? it.align ?? 'start', ...((valign ?? it.valign) && { valign: valign ?? it.valign }), ...(it.bold && { weight: 'bold' }) }
		if (f?.list) return { type: 'chips', field: f.name, at: at(box), gap: 6, chip: { h: Math.max(20, Math.round((it.size ?? 14) * 1.9)), size: Math.round(it.size ?? 14), pad: 8, fill: 'grey.semi', stroke: 'none', color, radius: 4 } }
		return f ? { type: 'text', field: f.name, ...base } : { type: 'text', text: it.text, ...base }
	}
	let framed = false
	for (const it of items) {
		const whole = near(it.box.x, 0) && near(it.box.y, 0) && near(it.box.x + it.box.w, w) && near(it.box.y + it.box.h, h)
		if (it.type === 'box') {
			const stroke = it.dash === 'none' ? 'none' : `${it.color}.solid`
			const fill = paintOf(it.color, it.fill)
			const radius = it.shape === 'ellipse' ? Math.round(Math.min(it.box.w, it.box.h) / 2) : it.shape === 'rounded' ? it.radius ?? 8 : 0
			if (whole && !framed) {
				kit.frame = { fill, stroke, width: 1, radius }
				framed = true
			} else kit.parts.push({ type: 'box', at: at(it.box), fill, stroke, radius, ...(it.dash === 'dashed' || it.dash === 'dotted' ? { dash: it.dash } : {}) })
			if ((it.text ?? '').trim()) {
				const pad = 8
				const inner = { x: it.box.x + pad, y: it.box.y + pad, w: Math.max(1, it.box.w - pad * 2), h: Math.max(1, it.box.h - pad * 2) }
				kit.parts.push(textPart(it, inner, `${it.label ?? 'black'}.solid`, { valign: it.valign ?? 'middle', align: it.align ?? 'middle' }))
			}
		} else if (it.type === 'text' && (it.text ?? '').trim()) kit.parts.push(textPart(it, it.box, `${it.color ?? 'black'}.solid`, { valign: 'start' }))
	}
	if (!framed) kit.frame = { fill: 'none', stroke: 'none', radius: 0 }
	if (!Object.keys(kit.fields).length) delete kit.fields
	const checked = checkKit(kit)
	return checked instanceof Error ? checked : { kit: checked, values }
}
