// Baking, in the tab: shapes someone drew (boxes, text, sticky notes) read into the neutral form lib/kits.mjs bakes into a kit
// template. `toucan kit bake` saves the template and puts one shape made from it where the drawing was.
//
//   toucan.kitTools.read({ keys?, ids? })   -> { items, box, ids, skipped }   (the selection when neither is given)
//   toucan.kitTools.bake({ id, title?, keys?, ids? }) -> { kit, values, box, ids, skipped } | { error }
//   toucan.kitTools.load()                   the kits again, from the server

import { renderPlaintextFromRichText } from 'tldraw'
import { bakeKit } from '../lib/kits.mjs'
import { loadKits } from './kits'

// tldraw's font sizes for a box's label and a text shape, as multiples of the palette's base size.
const LABEL = { s: 1.125, m: 1.375, l: 1.625, xl: 2 }
const TEXT = { s: 1.125, m: 1.5, l: 2.25, xl: 2.75 }
const alignOf = (a) => (a ? String(a).replace('-legacy', '') : undefined)
/** Bold if every bit of text in it is. */
const boldOf = (rt) => {
	const texts = []
	const walk = (n) => (n?.type === 'text' ? texts.push(n) : (n?.content ?? []).forEach(walk))
	walk(rt)
	return texts.length > 0 && texts.every((t) => t.marks?.some((m) => m.type === 'bold'))
}

export function bakeTools(editor, toucan) {
	function shapesOf({ keys, ids } = {}) {
		if (keys?.length) return keys.map((k) => toucan.get(k)).filter(Boolean)
		if (ids?.length) return ids.map((id) => editor.getShape(id)).filter(Boolean)
		return editor.getSelectedShapes()
	}
	function read(opts = {}) {
		const chosen = shapesOf(opts)
		// Inside a group or frame: what's in it counts, and the frame itself is a box.
		const all = []
		const add = (s) => {
			all.push(s)
			for (const id of editor.getSortedChildIdsForParent(s.id)) add(editor.getShape(id))
		}
		chosen.forEach(add)
		// Back to front, as they're drawn.
		const order = new Map(editor.getCurrentPageShapesSorted().map((s, i) => [s.id, i]))
		all.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
		const drawn = all.filter((s) => ['geo', 'text', 'note', 'frame'].includes(s.type))
		const skipped = all.filter((s) => !drawn.includes(s) && s.type !== 'group').map((s) => `${toucan.keyOf?.(s) ?? s.id} (${s.type})`)
		if (!drawn.length) return { items: [], box: null, ids: [], skipped }
		const bounds = drawn.map((s) => editor.getShapePageBounds(s))
		const B = bounds.reduce((a, b) => a.clone().union(b))
		const theme = editor.getCurrentTheme()
		const items = drawn.map((s, i) => {
			const b = bounds[i]
			const box = { x: b.x - B.x, y: b.y - B.y, w: b.w, h: b.h }
			const look = s.meta?.look ?? {}
			const text = s.props.richText ? renderPlaintextFromRichText(editor, s.props.richText) : s.type === 'frame' ? s.props.name : ''
			if (s.type === 'text') return { type: 'text', box, color: s.props.color, size: look.text ?? theme.fontSize * (TEXT[s.props.size] ?? 1.125), align: alignOf(s.props.textAlign), bold: boldOf(s.props.richText), text }
			if (s.type === 'note') return { type: 'box', box, shape: 'rectangle', color: s.props.color, fill: 'solid', dash: 'none', text, label: 'black', size: theme.fontSize * (LABEL[s.props.size] ?? 1.125), align: alignOf(s.props.align), valign: s.props.verticalAlign, bold: boldOf(s.props.richText) }
			if (s.type === 'frame') return { type: 'box', box, shape: 'rectangle', color: s.props.color ?? 'grey', fill: 'semi', dash: 'solid', text: '' }
			return {
				type: 'box', box, shape: s.props.geo === 'ellipse' || s.props.geo === 'oval' ? 'ellipse' : s.props.geo === 'rounded' ? 'rounded' : 'rectangle',
				...(look.radius !== undefined && { radius: look.radius }),
				color: s.props.color, fill: s.props.fill, dash: s.props.dash, text, label: s.props.labelColor,
				size: look.text ?? theme.fontSize * (LABEL[s.props.size] ?? 1.125), align: alignOf(s.props.align), valign: s.props.verticalAlign, bold: boldOf(s.props.richText),
			}
		})
		return { items, box: { x: Math.round(B.x), y: Math.round(B.y), w: Math.round(B.w), h: Math.round(B.h) }, ids: chosen.map((s) => s.id), keys: chosen.map((s) => toucan.keyOf?.(s)).filter(Boolean), skipped }
	}
	function bake({ id, title, description, ...which } = {}) {
		const r = read(which)
		if (!r.items.length) return { error: `nothing to bake${r.skipped.length ? `: ${r.skipped.join(', ')} can't be part of a kit` : ': select the boxes and text that make the design'}` }
		const out = bakeKit(r.items, { id, title, description, w: r.box.w, h: r.box.h })
		if (out instanceof Error) return { error: out.message }
		return { ...out, box: r.box, ids: r.ids, keys: r.keys, skipped: r.skipped }
	}
	return { read, bake, load: loadKits }
}
