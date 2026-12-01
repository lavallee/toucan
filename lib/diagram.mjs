// Diagrams drawn by a diagram engine: a spec is the record, an engine (a `toucan-diagram-NAME` plugin, server/plugins.mjs)
// lays it out, and the canvas shows the result, two ways:
//
//   exact   the engine's own drawing of each piece, as a picture (tldraw only). Looks exactly like the engine's output.
//   native  ordinary shapes, styled by a house style: the engine says what a piece *means* (a panel's tone, a link's
//           kind) and the style says how that looks on this canvas. Works in both engines, and can be edited as text.
//
// Either way each piece is one shape keyed `diagram:<name>:<piece>` with meta.diagram = { name, piece, kind }, and what a
// person does to those shapes (moves one, retitles one, deletes one, draws an arrow between two) is read back as edits to
// the spec, which the engine applies and lays out again. Plain JS with no dependencies, shared by the server, CLI and app.

import { STYLE_VALUES } from './tg.mjs'
import { checkLook } from './looks.mjs'

export const MODES = ['exact', 'native']
export const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/
export const keyFor = (name, piece) => `diagram:${name}:${piece}`
/** The piece a key names, or null: `diagram:system:panel:api` -> { name: 'system', piece: 'panel:api' }. */
export function pieceOf(key) {
	const m = /^diagram:([a-z0-9][a-z0-9._-]{0,63}):(.+)$/.exec(String(key ?? ''))
	return m ? { name: m[1], piece: m[2] } : null
}

// ---- house styles --------------------------------------------------------------------------------------------------
//
// A house style is a list of rules, most general first; every rule whose `match` fits a piece adds its `style`, so later
// rules win. `match` keys are a piece's `kind` and anything in its `role` (tone, status, step, type, a link's kind...);
// a value may be a list of values. `style` is TG's vocabulary (geo, color, fill, dash, size; for a link also route: arc or
// elbow), checked against tldraw's, and `look` (lib/looks.mjs: radius, weight, stroke, text, padding) for what those can't say.
// Groups are drawn as frames, which take no style.
//
//   { "name": "ours", "rules": [
//       { "match": { "kind": "panel" }, "style": { "geo": "rectangle", "color": "grey", "fill": "semi" } },
//       { "match": { "kind": "panel", "tone": "accent" }, "style": { "color": "yellow", "fill": "solid" } },
//       { "match": { "kind": "link", "line": "planned" }, "style": { "dash": "dotted" } } ] }
//
// (A link's own kind, flow or planned, is matched as `line`, since `kind` is the piece's.)
// `text` says what a native shape's label holds: "title", "title+sub" (the default) or "title+sub+detail". `spread` moves
// native pieces apart by that factor (sizes stay): tldraw's labels and arrowheads want more room than an engine's lines.

export const HOUSE = {
	name: 'house',
	description: "toucan's default: quiet boxes, the accent for what matters, dotted lines for what isn't built",
	text: 'title+sub',
	spread: 1.4,
	rules: [
		{ match: { kind: 'panel' }, style: { geo: 'rounded', color: 'grey', fill: 'semi', dash: 'solid', size: 's', look: { title: 'bold' } } },
		{ match: { kind: 'panel', tone: 'accent' }, style: { color: 'yellow', fill: 'solid' } },
		{ match: { kind: 'panel', tone: 'dark' }, style: { color: 'black', fill: 'fill', label: 'white' } },
		{ match: { kind: 'panel', tone: 'neutral' }, style: { color: 'grey', fill: 'none' } },
		{ match: { kind: 'panel', status: 'planned' }, style: { dash: 'dashed', fill: 'none' } },
		{ match: { kind: 'panel', status: 'building' }, style: { color: 'blue' } },
		{ match: { kind: 'panel', status: 'trial' }, style: { color: 'violet' } },
		{ match: { kind: 'panel', status: 'retiring' }, style: { color: 'red', dash: 'dotted' } },
		{ match: { kind: 'panel', type: 'resource' }, style: { fill: 'none' } },
		{ match: { kind: 'link' }, style: { color: 'grey', dash: 'solid', size: 's', route: 'arc' } },
		{ match: { kind: 'link', line: 'planned' }, style: { dash: 'dotted' } },
	],
}
// The same diagram as kit panels (lib/kits.mjs): open-diagram's header band, step badge and tiles, on tldraw. Elsewhere
// (Excalidraw) a kit panel is drawn as the house style's box.
export const PANELS = {
	name: 'panels',
	description: "open-diagram's panels as kit shapes: a header in the panel's tone, a step badge, tiles; editable on the canvas",
	text: 'title+sub',
	spread: 1.25,
	rules: [
		...HOUSE.rules,
		{ match: { kind: 'panel' }, style: { kit: 'panel' } },
	],
}
// Lyra Forge Admiralty (docs/admiralty.md): white boxes on a navy hairline with bold titles, magenta for the one hot spot,
// navy for what's central, buff for the outside; status as the identity draws it (live filled, earlier an outline, to come a
// dotted outline; dashed is kept for proposals); links in slate, squared off as a chart's tracks. Best on `toucan meta --palette admiralty`.
// `admiralty-stations` draws its panels as station kits instead.
export const ADMIRALTY = {
	name: 'admiralty',
	description: 'Lyra Forge Admiralty: navy hairline boxes with bold titles, magenta for the one hot spot, squared slate links',
	text: 'title+sub',
	spread: 1.4,
	rules: [
		{ match: { kind: 'panel' }, style: { geo: 'rectangle', color: 'black', fill: 'semi', dash: 'solid', size: 's', align: 'start', look: { title: 'bold', padding: 12 } } },
		{ match: { kind: 'panel', tone: 'accent' }, style: { color: 'violet', fill: 'solid', label: 'black' } },
		{ match: { kind: 'panel', tone: 'dark' }, style: { color: 'black', fill: 'fill', label: 'white' } },
		{ match: { kind: 'panel', tone: 'neutral' }, style: { color: 'grey', fill: 'none' } },
		{ match: { kind: 'panel', type: 'resource' }, style: { color: 'yellow', fill: 'solid', label: 'black' } },
		{ match: { kind: 'panel', status: 'live' }, style: { fill: 'solid' } },
		{ match: { kind: 'panel', status: 'building' }, style: { fill: 'none' } },
		{ match: { kind: 'panel', status: 'trial' }, style: { fill: 'none' } },
		{ match: { kind: 'panel', status: 'planned' }, style: { dash: 'dotted', fill: 'none' } },
		{ match: { kind: 'panel', status: 'retiring' }, style: { color: 'orange', fill: 'none' } },
		{ match: { kind: 'link' }, style: { color: 'grey', dash: 'solid', size: 's', route: 'elbow' } },
		{ match: { kind: 'link', line: 'planned' }, style: { dash: 'dotted' } },
	],
}
export const ADMIRALTY_STATIONS = {
	name: 'admiralty-stations',
	description: 'Lyra Forge Admiralty with its panels as station kits: a rule in the tone, an index, a title, tags',
	text: 'title+sub',
	spread: 1.3,
	rules: [
		...ADMIRALTY.rules,
		{ match: { kind: 'panel' }, style: { kit: 'station' } },
	],
}
export const BUILTIN_STYLES = { house: HOUSE, panels: PANELS, admiralty: ADMIRALTY, 'admiralty-stations': ADMIRALTY_STATIONS }
export const TEXTS = ['title', 'title+sub', 'title+sub+detail']

/** A house style checked, or an Error saying what's wrong with it. */
export function checkHouseStyle(style) {
	if (!style || typeof style !== 'object' || Array.isArray(style)) return new Error('a house style is an object: { "name", "rules": [{ "match", "style" }] }')
	if (!Array.isArray(style.rules)) return new Error('rules: a list of { "match": {...}, "style": {...} }')
	if (style.text !== undefined && !TEXTS.includes(style.text)) return new Error(`text: one of ${TEXTS.join(', ')}`)
	if (style.spread !== undefined && !(typeof style.spread === 'number' && style.spread >= 1 && style.spread <= 4)) return new Error('spread: a number from 1 to 4')
	for (const [i, r] of style.rules.entries()) {
		if (!r || typeof r !== 'object' || typeof r.style !== 'object' || (r.match !== undefined && typeof r.match !== 'object')) return new Error(`rules[${i}]: { "match": {...}, "style": {...} }`)
		for (const [field, value] of Object.entries(r.style)) {
			if (field === 'kit') {
				if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value)) return new Error(`rules[${i}].style.kit: a kit's id`)
				continue
			}
			if (field === 'look') {
				const { problems } = checkLook(value)
				if (problems.length) return new Error(`rules[${i}].style.look: ${problems[0]}`)
				continue
			}
			if (field === 'route') {
				if (!['arc', 'elbow'].includes(value)) return new Error(`rules[${i}].style.route: arc or elbow`)
				continue
			}
			if (!STYLE_VALUES[field]) return new Error(`rules[${i}].style.${field}: a house style sets ${[...Object.keys(STYLE_VALUES), 'route'].join(', ')}`)
			if (!STYLE_VALUES[field].includes(value)) return new Error(`rules[${i}].style.${field}: "${value}" isn't one of ${STYLE_VALUES[field].join(', ')}`)
		}
	}
	return style
}

const fits = (want, have) => (Array.isArray(want) ? want.includes(have) : want === have)
/** The style a house style gives one piece. */
export function styleFor(piece, house = HOUSE) {
	const facts = { ...(piece.role ?? {}), kind: piece.kind, ...(piece.kind === 'link' && { line: piece.role?.kind }) }
	const out = {}
	for (const r of house.rules) if (Object.entries(r.match ?? {}).every(([k, v]) => fits(v, facts[k]))) Object.assign(out, r.style)
	return out
}

/** A panel piece as a kit's fields: what the built-in panel kit shows (lib/kits.mjs). */
const kitFields = (p) => ({ title: p.text ?? '', ...(p.sub && { sub: p.sub }), ...(p.role?.step != null && { step: String(p.role.step) }), ...(p.detail?.length && { tiles: p.detail }) })
const labelOf = (piece, text = 'title+sub') => [piece.text ?? '', text !== 'title' && piece.sub, text === 'title+sub+detail' && piece.detail?.length && piece.detail.join(' · ')].filter(Boolean).join('\n')

// ---- a layout onto the canvas ----------------------------------------------------------------------------------------

/** Where a layout's pieces go on the page: its own coordinates spread apart by `spread` (about their centres) and moved by `origin`. */
const at = (b, origin, spread = 1) => ({ x: Math.round((b.x + b.w / 2) * spread - b.w / 2 + origin.x), y: Math.round((b.y + b.h / 2) * spread - b.h / 2 + origin.y), w: Math.max(1, Math.round(b.w)), h: Math.max(1, Math.round(b.h)) })
/** A group's box spread whole, so the members spread inside it stay inside. */
const around = (b, origin, spread = 1) => ({ x: Math.round(b.x * spread + origin.x), y: Math.round(b.y * spread + origin.y), w: Math.round(b.w * spread), h: Math.round(b.h * spread) })
/** The other way: a box on the page back in the layout's own coordinates. */
const back = (b, origin, spread = 1) => ({ ...b, x: Math.round((b.x - origin.x + b.w / 2) / spread - b.w / 2), y: Math.round((b.y - origin.y + b.h / 2) / spread - b.h / 2) })

/**
 * What to put on the canvas for a layout. Native: a TG graph (groups are frames, panels boxes, links arrows), for
 * applyGraph with move. Exact: the pictures, each with its box, for the engine's place helper. Either way `keys` is every
 * key the drawing owns, so a piece that has gone can be removed, and `last` is what was drawn, to read edits against.
 */
export function placement(name, layout, { mode = 'native', origin = { x: 0, y: 0 }, house = HOUSE } = {}) {
	const pieces = layout.pieces ?? []
	const meta = (p) => ({ diagram: { name, piece: p.key, kind: p.kind } })
	const keys = pieces.map((p) => keyFor(name, p.key))
	// Pictures of lines are drawn for where the panels are, so an exact drawing is never spread.
	const spread = mode === 'exact' ? 1 : house.spread ?? 1
	const asKit = (p) => mode !== 'exact' && p.kind === 'panel' && styleFor(p, house).kit
	const last = Object.fromEntries(pieces.map((p) => [p.key, {
		kind: p.kind, box: (p.kind === 'group' ? around : at)(p.box, origin, spread), text: p.kind === 'panel' ? labelOf(p, house.text) : p.text ?? '',
		...(asKit(p) && { fields: { title: p.text ?? '', sub: p.sub ?? '' } }),
		...(p.from && { from: p.from, to: p.to }),
	}]))
	if (mode === 'exact') {
		const pictures = pieces.filter((p) => p.svg).map((p) => ({ key: keyFor(name, p.key), kind: p.kind, box: at(p.box, origin), svg: p.svg, meta: { ...meta(p), text: p.text ?? '', ...(p.sub && { sub: p.sub }), ...(p.detail && { detail: p.detail.join(' · ') }) }, ...(p.from && { from: keyFor(name, p.from), to: keyFor(name, p.to) }) }))
		const missing = pieces.filter((p) => !p.svg).map((p) => p.key)
		return { mode, spread, keys, last, pictures, ...(missing.length && { missing }) }
	}
	const tg = { tg: 1, groups: [], nodes: [], edges: [] }
	// A group is a frame, drawn first so it sits behind. Its members aren't put inside it: an engine's groups overlap and nest
	// in ways frames can't (an enclosure in another, a panel in two groups), and a frame clips what it holds.
	for (const p of pieces.filter((p) => p.kind === 'group').sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)) {
		tg.groups.push({ key: keyFor(name, p.key), label: [p.text, p.sub].filter(Boolean).join(' — '), box: around(p.box, origin, spread), meta: meta(p) })
	}
	for (const p of pieces.filter((p) => p.kind === 'panel')) {
		const { route: _, look, kit, ...shape } = styleFor(p, house)
		tg.nodes.push({
			key: keyFor(name, p.key), text: labelOf(p, house.text), box: at(p.box, origin, spread), style: shape,
			...(kit && { kit: { id: kit, tone: p.role?.tone ?? 'default', fields: kitFields(p) } }),
			meta: { ...meta(p), ...(p.detail?.length && { detail: p.detail.join(' · ') }), ...(look && { look }) },
		})
	}
	for (const p of pieces.filter((p) => p.kind === 'link')) {
		const { look, ...style } = styleFor(p, house)
		tg.edges.push({ from: keyFor(name, p.from), to: keyFor(name, p.to), ...(p.text && { label: p.text }), style, meta: { ...meta(p), ...(look && { look }) } })
	}
	return { mode, spread, keys, last, tg }
}

// ---- what a person did, as edits to the spec --------------------------------------------------------------------------

const moved = (a, b, by = 4) => Math.abs(a.x - b.x) > by || Math.abs(a.y - b.y) > by
/**
 * Edits from the drawing as it was placed (`last`, from placement) and as it is now (`now`, from the tab: { pieces: {piece:
 * {box, text}}, links: [{from, to, text}] } where links are arrows a person drew between two of the diagram's panels).
 * Positions go back in the diagram's own coordinates (less `origin`, and gathered in by `spread`). A panel that moved and was retitled is both.
 */
export function editsFrom(last, now, { origin = { x: 0, y: 0 }, mode = 'native', spread = 1 } = {}) {
	const edits = []
	const layoutNow = {}
	for (const [piece, was] of Object.entries(last)) if (was.kind === 'panel') layoutNow[piece] = back(was.box, origin, spread)
	for (const [piece, was] of Object.entries(last)) {
		const is = now.pieces?.[piece]
		if (!is) {
			// A link goes with either of its panels; removing the panel says so already.
			const withPanel = was.kind === 'link' && (!now.pieces?.[was.from] || !now.pieces?.[was.to])
			if (was.kind !== 'group' && !withPanel) edits.push({ op: 'remove', key: piece })
			continue
		}
		if (was.kind === 'panel' && is.box && moved(is.box, was.box)) edits.push({ op: 'move', key: piece, box: back(is.box, origin, spread), layout: layoutNow })
		// Pictures can't be retyped; only native shapes' text is read back, and a kit panel's title and subtitle.
		if (was.fields && is.fields) {
			const t = (is.fields.title ?? '').trim(), s = (is.fields.sub ?? '').trim()
			if (t !== (was.fields.title ?? '').trim() || s !== (was.fields.sub ?? '').trim()) edits.push({ op: 'relabel', key: piece, text: [t, s].filter(Boolean).join('\n') })
		} else if (mode === 'native' && was.kind !== 'group' && is.text !== undefined && is.text.trim() !== (was.text ?? '').trim()) edits.push({ op: 'relabel', key: piece, text: is.text })
	}
	for (const l of now.links ?? []) if (last[l.from]?.kind === 'panel' && last[l.to]?.kind === 'panel') edits.push({ op: 'link', from: l.from, to: l.to, ...(l.text && { text: l.text }) })
	return edits
}
