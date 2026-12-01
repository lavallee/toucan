// A shape's look: finer control over tldraw's own shapes than their style props give, kept in `meta.look` so the shape
// stays an ordinary geo, arrow, text or note shape (app/looks.ts draws it; a tldraw without toucan just ignores it).
//
//   { "radius": 8, "title": "bold", "stroke": 1, "text": 13, "padding": 10 }
//
//   radius   corner rounding of a `rounded` box, in px (0 to 40)    text     label size in px (8 to 72)
//   stroke   line width in px (0.5 to 8)                             padding  space between a box's edge and its label (0 to 48)
//   title    "bold": the label's first line is bold, as a title over the rest
//   weight   "bold": the whole label is bold
//
// title and weight are written into the label itself as bold text when a graph is imported, so they last however the
// shape is edited or copied; the rest is drawn by app/looks.ts.
//
// Toucan also adds a geo type, `rounded`: a rectangle with round corners (radius from the look, 8 by default). Its value
// has to be known wherever shapes are checked, so the server adds it to tldraw's schema at startup (server/index.mjs) and
// the app draws it (app/looks.ts). Excalidraw draws it as its own rounded rectangle.
//
// Plain JS, shared by the app, the server and the CLI.

export const EXTRA_GEO = ['rounded']
export const DEFAULT_RADIUS = 8

export const LOOK = {
	radius: { min: 0, max: 40 },
	stroke: { min: 0.5, max: 8 },
	text: { min: 8, max: 72 },
	padding: { min: 0, max: 48 },
	weight: { values: ['normal', 'bold'] },
	title: { values: ['normal', 'bold'] },
}

/**
 * A label as tldraw rich text, with the look's bold: { type: 'doc', content: [paragraphs] }. One paragraph per line, as
 * tldraw's own toRichText makes it, so a plain label comes out the same.
 */
export function lookRichText(text, look = {}) {
	const lines = String(text ?? '').split('\n')
	return {
		type: 'doc',
		content: lines.map((line, i) => {
			const bold = look.weight === 'bold' || (look.title === 'bold' && i === 0)
			return line ? { type: 'paragraph', content: [{ type: 'text', text: line, ...(bold && { marks: [{ type: 'bold' }] }) }] } : { type: 'paragraph' }
		}),
	}
}

/** A look with what's out of range or unknown dropped, and the problems found: { look, problems }. */
export function checkLook(look) {
	const out = {}, problems = []
	if (look == null) return { look: out, problems }
	if (typeof look !== 'object' || Array.isArray(look)) return { look: out, problems: ['a look is an object: { radius, weight, stroke, text, padding }'] }
	for (const [k, v] of Object.entries(look)) {
		const rule = LOOK[k]
		if (!rule) problems.push(`${k}: a look sets ${Object.keys(LOOK).join(', ')}`)
		else if (rule.values) rule.values.includes(v) ? (out[k] = v) : problems.push(`${k}: one of ${rule.values.join(', ')}`)
		else if (typeof v === 'number' && v >= rule.min && v <= rule.max) out[k] = v
		else problems.push(`${k}: a number from ${rule.min} to ${rule.max}`)
	}
	return { look: out, problems }
}
