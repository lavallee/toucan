// The `toucan` helper object on Excalidraw canvases, next to `editor` (the ExcalidrawImperativeAPI)
// and `tl` (the @excalidraw/excalidraw module). Same core as the tldraw helpers — summary, graph,
// applyGraph, screenshot, zoomTo, get, remove — so agents can work engine-neutrally through graphs.
//
// An element's key is customData.key, falling back to its id; toucan-made elements use the key as id.
// Edits go through newElementWith (which bumps version/versionNonce), so they sync to other tabs.

import { getElk } from '../lib/elk.mjs'
import { fromExcalidraw, layoutMissing } from '../lib/tg.mjs'
import { reconcileExcalidrawGraph } from '../lib/excalidraw-bindings.mjs'
import { computePngScale, resolveExcalidrawExportElements } from '../lib/export-utils.mjs'
import { arrangeBoxes, validateArrangeOptions } from '../lib/spatial-verbs.mjs'
import { pulse as glow } from './pulses'
import { refsOfShape } from './reference-links'
import { excalidrawScene } from './scene'
import { planBusy, planRender } from './plan-render-excalidraw'
import { FIXES, measureCanvas } from './measure'
import { scopedTidy } from './tidy'
import { buildOrder, makeGif } from './animate'

export function makeExcalidrawHelpers(api, ex) {
	// The scene the tidying and the diagram check work on (app/scene.js). Its changes wait in a working copy until the run ends, so
	// anything else that reads or writes the elements first makes them land: nobody sees, or overwrites, a scene that's out of date.
	const scene = excalidrawScene(api, ex)
	for (const name of ['getSceneElements', 'getSceneElementsIncludingDeleted', 'updateScene']) {
		const own = api[name]
		api[name] = (...a) => (scene.flush(), own(...a))
	}
	const all = () => api.getSceneElementsIncludingDeleted()
	const live = () => api.getSceneElements()
	// A duplicated element keeps its original's customData.key, and the key belongs to the first.
	const keyOf = (e) => {
		const key = e.customData?.key
		return key && shapes().find((o) => o.customData?.key === key)?.id === e.id ? key : e.id
	}
	const shapes = () => live().filter((e) => !(e.type === 'text' && e.containerId))
	const get = (key) => shapes().find((e) => keyOf(e) === key)
	const labelOf = (e, els = live()) => (e.boundElements ?? []).map((b) => els.find((t) => t.id === b.id)).find((t) => t?.type === 'text')
	const text = (e) => (e.type === 'text' ? e.originalText : e.type === 'frame' ? e.name ?? '' : labelOf(e)?.originalText ?? '')
	const commit = (elements) => api.updateScene({ elements, captureUpdate: ex.CaptureUpdateAction.IMMEDIATELY })

	/** Compact, model-friendly view of the scene (or of one frame). */
	function summary({ within, limit = 400 } = {}) {
		let els = shapes()
		if (within) {
			const f = get(within)
			els = els.filter((e) => f && e.frameId === f.id)
		}
		const byId = new Map(live().map((e) => [e.id, e]))
		const selected = selection().here.map((r) => r.key)
		return {
			engine: 'excalidraw',
			count: els.length,
			...(selected.length && { selected }),
			shapes: els.slice(0, limit).map((e) => {
				const row = { id: e.id, key: keyOf(e), type: e.type, x: Math.round(e.x), y: Math.round(e.y), w: Math.round(e.width), h: Math.round(e.height) }
				const t = text(e)
				if (t) row.text = t.slice(0, 120)
				if (e.frameId) row.parent = keyOf(byId.get(e.frameId) ?? { id: e.frameId })
				row.color = e.strokeColor
				if (e.type === 'arrow') {
					if (e.startBinding) row.from = keyOf(byId.get(e.startBinding.elementId) ?? { id: e.startBinding.elementId })
					if (e.endBinding) row.to = keyOf(byId.get(e.endBinding.elementId) ?? { id: e.endBinding.elementId })
				}
				if (e.customData?.meta) row.meta = e.customData.meta
				return row
			}),
		}
	}

	// ---- proposals: dashed = proposed (customData.proposed = { dash }); see the tldraw helpers ----
	const isProposal = (e) => !!e?.customData?.proposed
	const rowOf = (e) => ({ key: keyOf(e), type: e.type, ...(text(e) && { text: text(e).slice(0, 120) }) })

	function propose(...keys) {
		const want = new Set(keys.flat())
		const els = shapes().filter((e) => want.has(keyOf(e)) && e.type !== 'frame' && !isProposal(e))
		const changed = new Map(els.map((e) => [e.id, ex.newElementWith(e, { strokeStyle: 'dashed', customData: { ...e.customData, proposed: { dash: e.strokeStyle } } })]))
		commit(all().map((e) => changed.get(e.id) ?? e))
		return els.map(keyOf)
	}

	const proposals = () => shapes().filter(isProposal).map(rowOf)
	const proposalsFor = (keys) => {
		const want = new Set(keys.flat())
		return shapes().filter((e) => isProposal(e) && (!want.size || want.has(keyOf(e))))
	}

	function accept(...keys) {
		const els = proposalsFor(keys)
		const changed = new Map(els.map((e) => {
			const { proposed, ...customData } = e.customData
			return [e.id, ex.newElementWith(e, { strokeStyle: proposed.dash ?? 'solid', customData })]
		}))
		commit(all().map((e) => changed.get(e.id) ?? e))
		return { accepted: els.map(keyOf) }
	}

	function reject(...keys) {
		const gone = new Set(proposalsFor(keys).map((e) => e.id))
		for (const e of shapes()) if (isProposal(e) && e.type === 'arrow' && (gone.has(e.startBinding?.elementId) || gone.has(e.endBinding?.elementId))) gone.add(e.id)
		const keysGone = shapes().filter((e) => gone.has(e.id)).map(keyOf)
		commit(all().map((e) => (gone.has(e.id) || gone.has(e.containerId) ? ex.newElementWith(e, { isDeleted: true }) : e)))
		return { rejected: keysGone }
	}

	const selectedProposals = () => {
		const ids = api.getAppState().selectedElementIds ?? {}
		return shapes().filter((e) => ids[e.id] && isProposal(e)).map(keyOf)
	}

	/**
	 * What the person selected in the tab running this code (`here`), to resolve "this" and "these".
	 * Excalidraw tabs here share no presence, so other tabs' selections aren't visible (`others` is empty).
	 */
	function selection(keys) {
		const ids = api.getAppState().selectedElementIds ?? {}
		const here = shapes()
			.filter((e) => keys ? keys.includes(keyOf(e)) : ids[e.id])
			.map((e) => ({ key: keyOf(e), type: e.type, ...(text(e) && { text: text(e).slice(0, 120) }), x: Math.round(e.x), y: Math.round(e.y), w: Math.round(e.width), h: Math.round(e.height) }))
		return { here, others: [] }
	}

	const graph = () => fromExcalidraw(all())

	/**
	 * Keyed upsert of a toucan graph. Existing elements get only what the graph carries (text, the
	 * style keys present, meta) and keep their geometry unless `move`; new ones take the graph's box,
	 * or a grid spot below the scene for formats without positions. Arrows match by endpoints.
	 * `prune` deletes keyed elements the graph doesn't mention.
	 * A plan's elements (customData.meta.plan, or in a frame with it) are the plan's to change: a graph that names one, or a
	 * prune, leaves it exactly as it is, and the result says how many (`planKept`). Only the plan's own drawing passes `plan: true`.
	 */
	async function applyGraph(tg, { move = false, prune = false, propose: asProposal = false, direction, history, plan = false } = {}) {
		// A graph may leave out what it has none of.
		tg = { ...tg, groups: tg?.groups ?? [], nodes: tg?.nodes ?? [], edges: tg?.edges ?? [] }
		tg = await layoutMissing(tg, { existing: graph(), elk: getElk, direction })
		const { elements, out } = reconcileExcalidrawGraph({
			current: all(),
			tg,
			move,
			prune,
			asProposal,
			plan,
			isPlan: (id) => scene.isPlan(id),
			onSkipPlan: (id) => scene.skipPlan(id),
			newElementWith: (el, upd) => ex.newElementWith(el, upd),
		})
		// `history: 'ignore'` (a plan's sync): not a step in this tab's undo.
		const restored = ex.restoreElements(elements, null, { refreshDimensions: true, repairBindings: true })
		if (history === 'ignore') api.updateScene({ elements: restored, captureUpdate: ex.CaptureUpdateAction.NEVER })
		else commit(restored)
		return out
	}

	/** Internal (a plan's sync, server/plan.mjs): draws a plan's views. All of it is in app/plan-render-excalidraw.js. */
	const _planRender = (payload) => planRender({ api, ex, all, get, keyOf, applyGraph }, payload)
	/** Internal: the keys of the elements this tab's person is dragging, resizing or typing in right now. */
	const _busyKeys = () => planBusy({ api, all, keyOf })

	function remove(...keys) {
		const gone = new Set(keys.flat())
		const els = all()
		commit(els.map((e) => (gone.has(keyOf(e)) || (e.containerId && gone.has(keyOf(els.find((c) => c.id === e.containerId) ?? {}))) ? ex.newElementWith(e, { isDeleted: true }) : e)))
	}

	function zoomTo(keys) {
		const els = keys ? [keys].flat().map(get).filter(Boolean) : live()
		if (els.length) api.scrollToContent(els, { fitToContent: true, animate: true })
	}

	/** PNG of the scene (or of some keys) as base64, scaled by `scale` and/or capped at `max` px on its long side (default 1800). */
	async function screenshot({ keys, max, scale } = {}) {
		const els = resolveExcalidrawExportElements(live(), { keyOf }, keys)
		if (!els.length) return null
		const blob = await ex.exportToBlob({
			elements: els,
			appState: { ...api.getAppState(), exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false },
			files: api.getFiles(),
			getDimensions: (width, height) => {
				const s = computePngScale(Math.max(width, height), { scale, max })
				return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)), scale: s }
			},
			mimeType: 'image/png',
		})
		const buf = new Uint8Array(await blob.arrayBuffer())
		let s = ''
		for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
		return btoa(s)
	}


	/** An SVG's opening tag, then a <title> and <desc>, so the picture carries what it says in words (for a screen reader, or a search). */
	const withWords = (svg, { title, desc } = {}) => {
		const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		const words = (title ? `<title>${esc(title)}</title>` : '') + (desc ? `<desc>${esc(desc)}</desc>` : '')
		return words ? svg.replace(/<svg\b[^>]*>/, (open) => open + words) : svg
	}

	/** The scene (or some keys) as an SVG, with its fonts inside it. `title` and `desc` go in as the SVG's own. */
	async function svg({ keys, title, desc, padding = 32 } = {}) {
		const els = resolveExcalidrawExportElements(live(), { keyOf }, keys)
		if (!els.length) return null
		const node = await ex.exportToSvg({ elements: els, appState: { ...api.getAppState(), exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false }, files: api.getFiles(), exportPadding: padding })
		return { svg: withWords(new XMLSerializer().serializeToString(node), { title, desc }), width: Math.round(parseFloat(node.getAttribute('width'))), height: Math.round(parseFloat(node.getAttribute('height'))) }
	}

	/**
	 * An animated build of the scene as a GIF (app/animate.js): boxes appear in the order the arrows go, each with its arrows and
	 * labels. Every frame of the GIF carries a transparent box the size of the whole scene, so they all export at one scale.
	 */
	async function animate({ max = 1200, step = 700, hold = 2500 } = {}) {
		const all = live()
		if (!all.length) return null
		const steps = buildOrder(scene)
		const [x0, y0, x1, y1] = ex.getCommonBounds(all)
		const [spacer] = ex.convertToExcalidrawElements([{ type: 'rectangle', x: x0, y: y0, width: x1 - x0, height: y1 - y0, strokeColor: 'transparent', backgroundColor: 'transparent', strokeWidth: 1 }])
		const appState = { ...api.getAppState(), exportBackground: false, exportWithDarkMode: false, frameRendering: { enabled: true, name: true, outline: true, clip: true } }
		const pad = 32
		const scale = Math.min(1, max / Math.max(x1 - x0 + pad * 2, y1 - y0 + pad * 2))
		const width = Math.round((x1 - x0 + pad * 2) * scale), height = Math.round((y1 - y0 + pad * 2) * scale)
		const render = async (ids, ctx) => {
			const on = new Set(ids)
			// A box brings its label, an arrow its label.
			const els = all.filter((e) => on.has(e.id) || (e.containerId && on.has(e.containerId)))
			const canvas = await ex.exportToCanvas({ elements: [spacer, ...els], appState, files: api.getFiles(), exportPadding: pad, getDimensions: () => ({ width, height, scale }) })
			ctx.drawImage(canvas, 0, 0, width, height)
		}
		return makeGif(steps, render, { width, height, step, hold, background: '#ffffff' })
	}

	/** Make elements (ids or keys) glow for a moment in this tab, as agent edits do in every tab; the agent's cursor moves there. */
	function pulse(idsOrKeys, via) {
		// In the order given (what a run added comes first), so the agent's cursor goes to the right one.
		const els = shapes(), byKey = new Map(els.map((e) => [keyOf(e), e.id])), ids = new Set(els.map((e) => e.id))
		glow([idsOrKeys].flat().map((k) => (ids.has(k) ? k : byKey.get(k))).filter(Boolean), via)
	}

	/**
	 * Internal (the exec relay): note every element's version now; the returned function lists the
	 * shapes (not bound labels) added, changed or deleted since, as { id, key, type, text }.
	 */
	// The run is also one undo step: what toucan.tidy changes is held until it ends, then lands in one updateScene.
	function _track() {
		const before = new Map(all().map((e) => [e.id, e.version]))
		scene.begin()
		return () => {
			scene.end()
			const out = { added: [], updated: [], removed: [] }
			const els = all()
			const byId = new Map(els.map((e) => [e.id, e]))
			const touched = new Set()
			for (const e of els) {
				if ((before.get(e.id) ?? -1) === e.version) continue
				// A changed label counts as a change to its box.
				touched.add(e.type === 'text' && e.containerId && byId.has(e.containerId) ? e.containerId : e.id)
			}
			for (const id of touched) {
				const e = byId.get(id)
				const row = { id, key: keyOf(e), type: e.type, ...(text(e) && { text: text(e).slice(0, 80) }) }
				if (e.isDeleted) before.has(id) && out.removed.push(row)
				else (before.has(id) ? out.updated : out.added).push(row)
			}
			for (const k of ['added', 'updated', 'removed']) out[k] = out[k].slice(0, 200)
			return out
		}
	}

	// ---- the canvas as comment threads see it (app/Threads.tsx): page coordinates, and what's where ------
	const boxOf = (e) => ({ x: Math.min(e.x, e.x + e.width), y: Math.min(e.y, e.y + e.height), w: Math.abs(e.width), h: Math.abs(e.height) })
	const boundsOf = (keys) => {
		const found = keys.map(get).filter(Boolean).map(boxOf)
		if (!found.length) return null
		const x = Math.min(...found.map((b) => b.x)), y = Math.min(...found.map((b) => b.y))
		return { x, y, w: Math.max(...found.map((b) => b.x + b.w)) - x, h: Math.max(...found.map((b) => b.y + b.h)) - y }
	}
	const inside = (b, p) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h
	/** Internal (the exec relay): an edit nobody can see hasn't landed. See the tldraw helpers. */
	function reveal(addedIds) {
		const added = live().filter((e) => addedIds.includes(e.id))
		const state = api.getAppState()
		if (!added.length || state.newElement || state.resizingElement || state.selectedElementsAreBeingDragged || state.editingTextElement) return
		const corner = (x, y) => ex.sceneCoordsToViewportCoords({ sceneX: x, sceneY: y }, state)
		const out = added.some((e) => {
			const b = boxOf(e), a = corner(b.x, b.y), z = corner(b.x + b.w, b.y + b.h)
			return a.x < state.offsetLeft || a.y < state.offsetTop || z.x > state.offsetLeft + state.width || z.y > state.offsetTop + state.height
		})
		if (out) api.scrollToContent(undefined, { fitToContent: true, animate: true })
	}

	// ---- what's behind a box, and how to walk on from it (app/Details.tsx) ------------------------------
	const stepOf = (e) => ({ key: keyOf(e), text: text(e) || keyOf(e) })
	function viaEdges(key) {
		const me = get(key)
		const out = { next: [], prev: [] }
		if (!me) return out
		const byId = new Map(live().map((e) => [e.id, e]))
		for (const a of shapes()) {
			if (a.type !== 'arrow' || a.customData?.proposed || a.strokeStyle === 'dotted') continue
			const from = a.startBinding && byId.get(a.startBinding.elementId), to = a.endBinding && byId.get(a.endBinding.elementId)
			if (from?.id === me.id && to) out.next.push(stepOf(to))
			if (to?.id === me.id && from) out.prev.push(stepOf(from))
		}
		return out
	}
	function viaLanes(key) {
		const me = get(key)
		if (!me) return { next: [], prev: [] }
		const row = shapes().filter((e) => e.type !== 'arrow' && e.type !== 'frame' && e.frameId === me.frameId).sort((a, b) => a.x - b.x || a.y - b.y)
		const i = row.findIndex((e) => e.id === me.id)
		if (i < 0) return { next: [], prev: [] } // a frame or an arrow isn't on the lane
		return { next: row[i + 1] ? [stepOf(row[i + 1])] : [], prev: i > 0 ? [stepOf(row[i - 1])] : [] }
	}
	const walkView = {
		// Meta comes from synced documents and from agents, so its shape can't be taken on trust.
		detailOf: (key) => {
			const detail = get(key)?.customData?.meta?.detail
			return typeof detail === 'string' ? detail : ''
		},
		refsOf: (key) => {
			const e = get(key)
			return e ? refsOfShape({ meta: e.customData?.meta, text: text(e), link: e.link }) : []
		},
		referencesOnCanvas: () =>
			shapes().flatMap((e) => refsOfShape({ meta: e.customData?.meta, text: text(e), link: e.link }).map((r) => ({ ...r, key: keyOf(e), on: (text(e) || '').split('\n')[0].slice(0, 80) }))),
		seeAlsoOf: (key) => {
			const see = get(key)?.customData?.meta?.see
			return (Array.isArray(see) ? see : []).filter((s) => typeof s?.key === 'string' && get(s.key)).map((s) => ({ key: s.key, ...(typeof s.label === 'string' && { label: s.label }), text: text(get(s.key)) || s.key }))
		},
		selectedKey: () => {
			const ids = Object.keys(api.getAppState().selectedElementIds ?? {})
			if (ids.length !== 1) return null
			const e = shapes().find((x) => x.id === ids[0])
			return e ? keyOf(e) : null
		},
		neighbours: (key, walk) => (walk === 'lanes' ? viaLanes(key) : viaEdges(key)),
		isIdle: () => {
			const s = api.getAppState()
			return !s.newElement && !s.resizingElement && !s.selectedElementsAreBeingDragged && !s.editingTextElement
		},
		walkTo: (key) => {
			const e = get(key)
			if (!e) return
			api.updateScene({ appState: { selectedElementIds: { [e.id]: true } }, captureUpdate: ex.CaptureUpdateAction.NEVER })
			api.scrollToContent(e, { fitToContent: false, animate: true })
		},
	}

	const threadView = {
		...walkView,
		boundsOf,
		/** The topmost shape at a point; a frame only counts when nothing's on top of it. */
		shapeAt: (p) => {
			const at = shapes().filter((e) => inside(boxOf(e), p))
			const hit = [...at].reverse().find((e) => e.type !== 'frame') ?? at.at(-1)
			return hit ? keyOf(hit) : null
		},
		shapesIn: (box) => shapes().filter((e) => {
			if (e.type === 'frame' || e.type === 'arrow') return false
			const b = boxOf(e)
			return b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.h && box.y < b.y + b.h
		}).map(keyOf),
		toViewport: ({ x, y }) => {
			const state = api.getAppState()
			const p = ex.sceneCoordsToViewportCoords({ sceneX: x, sceneY: y }, state)
			return { x: p.x - state.offsetLeft, y: p.y - state.offsetTop }
		},
		fromClient: ({ x, y }) => {
			const p = ex.viewportCoordsToSceneCoords({ clientX: x, clientY: y }, api.getAppState())
			return { x: p.x, y: p.y }
		},
		viewportBounds: () => {
			const s = api.getAppState()
			const a = ex.viewportCoordsToSceneCoords({ clientX: s.offsetLeft, clientY: s.offsetTop }, s)
			const b = ex.viewportCoordsToSceneCoords({ clientX: s.offsetLeft + s.width, clientY: s.offsetTop + s.height }, s)
			return { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) }
		},
		onCamera: (f) => api.onScrollChange(f),
		showBox: (box) => {
			const state = api.getAppState()
			const a = ex.sceneCoordsToViewportCoords({ sceneX: box.x, sceneY: box.y }, state), z = ex.sceneCoordsToViewportCoords({ sceneX: box.x + box.w, sceneY: box.y + box.h }, state)
			if (a.x >= state.offsetLeft && a.y >= state.offsetTop && z.x <= state.offsetLeft + state.width && z.y <= state.offsetTop + state.height) return
			const near = shapes().filter((e) => {
				const b = boxOf(e)
				return b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.h && box.y < b.y + b.h
			})
			if (near.length) api.scrollToContent(near, { fitToContent: false, animate: true })
		},
	}

	/** A frame given as a key (or an id) for `within`: measure and tidy then look at that frame alone. */
	const scopeId = (frame) => {
		const id = scene.get(frame)?.id ? frame : get(frame)?.id
		if (!id || !scene.get(id)) throw new Error(`within: no frame "${frame}"`)
		return id
	}
	const measure = ({ within } = {}) => measureCanvas(scene, { within: within ? scopeId(within) : undefined })

	/** Is this element (or key, or id) a plan's: carrying customData.meta.plan, or in a frame that does? Then leave it to the plan. */
	const isPlanShape = (shapeOrKey) => scene.isPlan(typeof shapeOrKey === 'string' ? get(shapeOrKey)?.id ?? shapeOrKey : shapeOrKey?.id)

	/** Bulk spatial layout (align, distribute, stack, pack) on keyed shapes in a single history step. */
	function arrange(verb, keys, opts = {}) {
		validateArrangeOptions(verb, opts)
		const list = typeof keys === 'string'
			? keys.split(',').map((k) => k.trim()).filter(Boolean)
			: Array.isArray(keys)
				? keys.map((k) => String(k).trim()).filter(Boolean)
				: null
		if (!list) throw new Error('arrange: keys must be an array of shape keys (or comma-separated string)')
		const unique = [...new Set(list)]
		if (!unique.length) return { verb, moved: 0, moves: [] }
		const byKey = new Map()
		const missing = []
		for (const key of unique) {
			const el = get(key)
			if (!el) missing.push(key)
			else byKey.set(key, el)
		}
		if (missing.length) throw new Error(`arrange: unknown shape key(s): ${missing.join(', ')}`)
		const movable = []
		const skipped = []
		for (const key of unique) {
			const el = byKey.get(key)
			if (scene.isPlan(el.id) || scene.holdsPlan(el.id)) skipped.push(key)
			else movable.push(key)
		}
		if (!movable.length) return { verb, moved: 0, moves: [], ...(skipped.length ? { skipped } : {}) }
		const items = movable.map((key) => {
			const b = boxOf(byKey.get(key))
			return { key, x: b.x, y: b.y, w: b.w, h: b.h }
		})
		const moves = arrangeBoxes(items, verb, opts)
		const changed = moves.filter((m) => Math.abs(m.dx) > 1e-9 || Math.abs(m.dy) > 1e-9)
		if (changed.length) {
			scene.batch(() => {
				for (const m of changed) scene.place(byKey.get(m.key).id, { x: m.x, y: m.y }, { carry: true })
			})
		}
		return { verb, moved: changed.length, moves, ...(skipped.length ? { skipped } : {}) }
	}

	return { engine: 'excalidraw', isPlanShape, scene, measure, fixes: FIXES, tidy: scopedTidy(scene, scopeId), get, text, keyOf, summary, arrange, graph, applyGraph, _planRender, _busyKeys, remove, zoomTo, screenshot, svg, animate, pulse, selection, propose, proposals, accept, reject, selectedProposals, _track, reveal, ...threadView }
}
