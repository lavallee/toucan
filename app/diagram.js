// Diagrams laid out by a diagram engine, in the tab (lib/diagram.mjs has the shared rules; server/diagrams.mjs the record).
//
//   toucan.diagram.place(place)   put a layout on the canvas: pictures (exact) or a graph (native), and remove what has gone
//   toucan.diagram.read(name)     what the drawing looks like now: each piece's box and text, and arrows a person drew
//                                 between two of its panels
//   toucan.diagram.sync(name)     read, have the server turn it into edits to the spec, and place the new layout
//
// A person's gesture on a diagram's shapes ends in a sync by itself (watch): drop a panel in another column and the
// engine lays the diagram out again around it; retitle a box and the spec says so; draw an arrow between two panels and
// it becomes a link. Placing never counts as a gesture, so a sync doesn't set off another.

import { pieceOf } from '../lib/diagram.mjs'

const svgSrc = (svg) => {
	const bytes = new TextEncoder().encode(svg)
	let bin = ''
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
	return `data:image/svg+xml;base64,${btoa(bin)}`
}
const round = (b) => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) })

/** The diagram helpers for a tldraw tab. `call(path, init)` reaches the server as this tab. */
export function tldrawDiagrams(editor, toucan, { call, canvas }) {
	const { idFor, get, keyOf, text } = toucan
	let placing = 0
	const quietly = async (f) => {
		placing++
		try {
			return await f()
		} finally {
			// The store tells listeners after the change; wait for that before listening again.
			setTimeout(() => placing--, 0)
		}
	}
	const assetIdFor = (key) => `asset:${key.replace(/[^\w.:-]/g, '_')}`

	function placePictures(pictures) {
		const pageId = editor.getCurrentPageId()
		const out = { created: [], updated: 0 }
		for (const p of pictures) {
			const assetId = assetIdFor(p.key)
			const src = svgSrc(p.svg)
			const asset = { id: assetId, typeName: 'asset', type: 'image', props: { name: `${p.key}.svg`, src, w: p.box.w, h: p.box.h, mimeType: 'image/svg+xml', isAnimated: false }, meta: {} }
			editor.getAsset(assetId) ? editor.updateAssets([asset]) : editor.createAssets([asset])
			const shape = get(p.key)
			const props = { assetId, w: p.box.w, h: p.box.h }
			const meta = { ...p.meta, key: p.key }
			if (shape && shape.type === 'image') {
				editor.updateShape({ id: shape.id, type: 'image', x: p.box.x, y: p.box.y, props, meta })
				out.updated++
			} else {
				if (shape) editor.deleteShapes([shape.id]) // was drawn native before
				editor.createShape({ id: idFor(p.key), type: 'image', parentId: pageId, x: p.box.x, y: p.box.y, props, meta })
				out.created.push(p.key)
			}
		}
		// The engine's own order: groups behind (the largest furthest back), then lines, then panels.
		const ids = (kind) => pictures.filter((p) => p.kind === kind).map((p) => idFor(p.key)).filter((id) => editor.getShape(id))
		const groups = pictures.filter((p) => p.kind === 'group').sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h).map((p) => idFor(p.key))
		if (ids('panel').length) editor.bringToFront(ids('panel'))
		if (ids('link').length) editor.sendToBack(ids('link'))
		for (const id of groups) if (editor.getShape(id)) editor.sendToBack([id])
		return out
	}

	/** Put a layout from the server (`place` in its answers) on the canvas. `absorb`: arrows a sync made links of. */
	async function place(p, { absorb = [] } = {}) {
		if (!p?.name) throw new Error('place: give the `place` from a diagram answer')
		return quietly(async () => {
			editor.markHistoryStoppingPoint(`diagram ${p.name}`)
			let out
			if (p.mode === 'exact') {
				const drawn = editor.getCurrentPageShapes().filter((s) => s.meta?.diagram?.name === p.name && s.type !== 'image' && s.type !== 'arrow' && s.type !== 'frame')
				if (drawn.length) {
					editor.deleteShapes(drawn.map((s) => s.id))
					await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
				}
				out = placePictures(p.pictures ?? [])
				// Native shapes left from before, and arrows between pictures, are the old drawing's.
				const stale = editor.getCurrentPageShapes().filter((s) => s.meta?.diagram?.name === p.name && s.type !== 'image')
				if (stale.length) editor.deleteShapes(stale.map((s) => s.id))
			} else {
				const pictures = editor.getCurrentPageShapes().filter((s) => s.meta?.diagram?.name === p.name && s.type === 'image')
				if (pictures.length) {
					editor.deleteShapes(pictures.map((s) => s.id))
					// Their ids are the new shapes' (both come from the piece's key): let the page drop them first.
					await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
				}
				out = await toucan.applyGraph(p.tg, { move: true })
				// A link that went from the layout: its arrow, which applyGraph keys by its ends.
				const live = new Set((p.tg?.edges ?? []).map((e) => e.meta?.diagram?.piece))
				const gone = editor.getCurrentPageShapes().filter((s) => s.type === 'arrow' && s.meta?.diagram?.name === p.name && !live.has(s.meta.diagram.piece))
				if (gone.length) editor.deleteShapes(gone.map((s) => s.id))
			}
			// A person's arrow that became a link is gone, unless the link's arrow is that very shape (same ends, same key).
			const drawnBy = absorb.map((id) => editor.getShape(id)).filter((s) => s && !s.meta?.diagram)
			const remove = [...(p.remove ?? []).map((k) => get(k)), ...drawnBy].filter(Boolean)
			if (remove.length) editor.deleteShapes(remove.map((s) => s.id))
			const assets = editor.getAssets().filter((a) => a.id.startsWith(`asset:diagram:${p.name}:`))
			const used = new Set(editor.getCurrentPageShapes().map((s) => s.props?.assetId).filter(Boolean))
			const unused = assets.filter((a) => !used.has(a.id))
			if (unused.length) editor.deleteAssets(unused.map((a) => a.id))
			return { name: p.name, mode: p.mode, ...out, removed: remove.length }
		})
	}

	/** What the drawing of `name` is now, in the form the server reads edits from. */
	function read(name) {
		const pieces = {}
		const shapes = editor.getCurrentPageShapes()
		const ofThis = (s) => s?.meta?.diagram?.name === name
		for (const s of shapes) {
			if (!ofThis(s)) continue
			const piece = s.meta.diagram.piece
			const row = {}
			if (s.type !== 'arrow') row.box = round(editor.getShapePageBounds(s))
			if (s.type === 'kit') row.fields = { title: s.props.fields?.title ?? '', sub: s.props.fields?.sub ?? '' }
			else if (s.type !== 'image' && s.type !== 'frame') row.text = text(s)
			pieces[piece] = row
		}
		// Arrows a person drew from one of the diagram's panels to another.
		const links = [], arrows = []
		for (const s of shapes) {
			if (s.type !== 'arrow' || ofThis(s)) continue
			const ends = Object.fromEntries(editor.getBindingsFromShape(s, 'arrow').map((b) => [b.props.terminal, editor.getShape(b.toId)]))
			if (ofThis(ends.start) && ofThis(ends.end) && ends.start.meta.diagram.kind === 'panel' && ends.end.meta.diagram.kind === 'panel') {
				links.push({ from: ends.start.meta.diagram.piece, to: ends.end.meta.diagram.piece, ...(text(s) && { text: text(s) }) })
				arrows.push(s.id)
			}
		}
		return { pieces, links, arrows }
	}

	async function sync(name) {
		const { arrows, ...now } = read(name)
		const out = await call(`/api/canvases/${encodeURIComponent(canvas)}/diagrams/${encodeURIComponent(name)}/sync`, { method: 'POST', body: JSON.stringify({ now }) })
		if (!out.place) return { name, edits: [] }
		const linked = out.applied.some((e) => e.op === 'link')
		const placed = await place(out.place, { absorb: linked ? arrows : [] })
		return { name, edits: out.edits, applied: out.applied, skipped: out.skipped, problems: out.problems, placed }
	}

	// ---- a person's gesture ends in a sync --------------------------------------------------------------------------------
	const touched = new Set()
	let timer = null
	const nameOf = (rec) => rec?.meta?.diagram?.name ?? (rec?.typeName === 'binding' ? editor.getShape(rec.toId)?.meta?.diagram?.name : undefined)
	const settled = () => editor.isIn('select.idle') && !editor.getEditingShapeId() && !editor.inputs.getIsPointing()
	const soon = () => {
		clearTimeout(timer)
		timer = setTimeout(async () => {
			if (!settled()) return soon()
			const names = [...touched]
			touched.clear()
			for (const name of names) {
				try {
					const r = await sync(name)
					if (r.skipped?.length) console.warn(`[diagram] ${name}: not applied`, r.skipped)
				} catch (e) {
					console.warn(`[diagram] ${name}: ${e.message}`)
				}
			}
		}, 700)
	}
	function watch() {
		return editor.store.listen(({ changes }) => {
			if (placing) return
			for (const rec of [...Object.values(changes.added), ...Object.values(changes.removed), ...Object.values(changes.updated).flatMap(([a, b]) => [a, b])]) {
				const n = nameOf(rec)
				if (n) touched.add(n)
			}
			if (touched.size) soon()
		}, { source: 'user', scope: 'document' })
	}

	return { place, read, sync, watch, pieceOf }
}

/** Excalidraw: native drawings only (its pictures are files, not drawn per piece), and no watching yet. */
export function excalidrawDiagrams(toucan, { call, canvas }) {
	async function place(p, { absorb = [] } = {}) {
		if (p.mode === 'exact') throw new Error(`diagram ${p.name}: exact drawings need a tldraw canvas; draw it with --mode native`)
		const out = await toucan.applyGraph(p.tg, { move: true })
		const owned = new Set(toucan.graph().edges.filter((e) => e.meta?.diagram).map((e) => e.key))
		const remove = [...(p.remove ?? []), ...absorb.filter((k) => !owned.has(k))]
		if (remove.length) toucan.remove(...remove)
		return { name: p.name, mode: p.mode, ...out, removed: remove.length }
	}
	function read(name) {
		const g = toucan.graph()
		const pieces = {}
		const ofThis = (m) => m?.diagram?.name === name
		for (const n of [...g.nodes, ...g.groups]) if (ofThis(n.meta)) pieces[n.meta.diagram.piece] = { box: n.box, ...(n.text !== undefined && { text: n.text }) }
		const panel = new Map(g.nodes.filter((n) => ofThis(n.meta) && n.meta.diagram.kind === 'panel').map((n) => [n.key, n.meta.diagram.piece]))
		const links = [], arrows = []
		for (const e of g.edges) {
			if (ofThis(e.meta)) {
				pieces[e.meta.diagram.piece] = { ...(e.label !== undefined && { text: e.label }) }
				continue
			}
			if (panel.has(e.from) && panel.has(e.to)) links.push({ from: panel.get(e.from), to: panel.get(e.to), ...(e.label && { text: e.label }) }), arrows.push(e.key)
		}
		return { pieces, links, arrows }
	}
	async function sync(name) {
		const { arrows, ...now } = read(name)
		const out = await call(`/api/canvases/${encodeURIComponent(canvas)}/diagrams/${encodeURIComponent(name)}/sync`, { method: 'POST', body: JSON.stringify({ now }) })
		if (!out.place) return { name, edits: [] }
		const placed = await place(out.place, { absorb: out.applied.some((e) => e.op === 'link') ? arrows : [] })
		return { name, edits: out.edits, applied: out.applied, skipped: out.skipped, problems: out.problems, placed }
	}
	return { place, read, sync, watch: () => () => {}, pieceOf }
}
