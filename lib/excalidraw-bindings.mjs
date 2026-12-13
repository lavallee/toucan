// Excalidraw keyed-graph reconciliation & arrow-binding integrity.
// Keeps arrows cleanly bound (startBinding/endBinding, host boundElements, and endpoints/labels)
// when keyed nodes or frames are moved, resized, updated, or redrawn as another shape type.

import { routePath } from './route.mjs'
import { toExcalidrawElements, wrap } from './tg.mjs'

const EX_FONT = 16
const EPS = 0.01

const defaultNewElementWith = (el, updates) => ({
	...el,
	...updates,
	version: (el.version ?? 1) + 1,
	versionNonce: ((el.versionNonce ?? 1) * 48271) % 2147483647 || 1,
	updated: Date.now(),
})

const nudge = (v) => (Math.abs(v - 0.5) < 0.0001 ? 0.5001 : v)
const pointsOf = (a) => (a.points ?? []).map(([x, y]) => ({ x: a.x + x, y: a.y + y }))
const middleOf = (pts) => {
	if (!pts.length) return { x: 0, y: 0 }
	if (pts.length % 2) return pts[(pts.length - 1) / 2]
	const a = pts[pts.length / 2 - 1]
	const b = pts[pts.length / 2]
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

const shapeOf = (e) => ({ x: e.x, y: e.y, w: e.width, h: e.height, geo: e.type })

function labelGeometry(container, text) {
	const width = Math.max(10, (container.width ?? 0) - 20)
	const wrapped = wrap(text, width)
	const height = wrapped.split('\n').length * EX_FONT * 1.25
	return {
		text: wrapped,
		originalText: text,
		width,
		height,
		x: container.x + 10,
		y: container.y + Math.max(0, ((container.height ?? 0) - height) / 2),
	}
}

/**
 * Infer an arrow's route from its current Excalidraw geometry and customData.route so
 * reprojecting it after an endpoint moves, resizes, or changes shape preserves its style.
 */
function inferArrowRoute(arrow) {
	const saved = arrow.customData?.route
	const kind = arrow.elbowed ? 'elbow' : 'arc'
	const anchors = {
		from: saved?.anchors?.from ?? (arrow.elbowed && arrow.startBinding?.fixedPoint ? { x: arrow.startBinding.fixedPoint[0], y: arrow.startBinding.fixedPoint[1] } : null),
		to: saved?.anchors?.to ?? (arrow.elbowed && arrow.endBinding?.fixedPoint ? { x: arrow.endBinding.fixedPoint[0], y: arrow.endBinding.fixedPoint[1] } : null),
	}
	let bend = 0
	let free
	const pts = pointsOf(arrow)
	if (!arrow.elbowed) {
		if (pts.length > 3 || (pts.length === 3 && arrow.roundness === null)) {
			free = pts.slice(1, -1)
		} else if (pts.length === 3) {
			const [p0, m, p1] = pts
			const dx = p1.x - p0.x
			const dy = p1.y - p0.y
			const len = Math.hypot(dx, dy) || 1
			bend = ((m.x - (p0.x + p1.x) / 2) * -dy + (m.y - (p0.y + p1.y) / 2) * dx) / len
		}
	}
	return { kind, anchors, elbowMid: saved?.elbowMid ?? 0.5, bend, ...(free ? { free } : {}) }
}

/**
 * Recompute an Excalidraw arrow's coordinates, points, and bindings against the current
 * geometry of its start and end elements, and recenter its bound label if present.
 */
export function reprojectExcalidrawArrow(arrow, fromEl, toEl, { route, label, newElementWith = defaultNewElementWith } = {}) {
	if (!arrow || !fromEl || !toEl) return { arrow, label }
	const r = route ?? inferArrowRoute(arrow)
	const drawn = routePath(shapeOf(fromEl), shapeOf(toEl), r)
	const pts = drawn.points
	const o = pts[0]
	const rel = pts.map((p) => [p.x - o.x, p.y - o.y])
	const xs = rel.map((p) => p[0])
	const ys = rel.map((p) => p[1])
	const elbow = r.kind === 'elbow'
	const makeBinding = (prev, targetId, fixedAt) => {
		const base = { focus: 0, gap: 4, ...(prev ?? {}), elementId: targetId }
		if (elbow && fixedAt) return { ...base, focus: 0, fixedPoint: [nudge(fixedAt.x), nudge(fixedAt.y)] }
		const { fixedPoint, ...rest } = base
		return rest
	}
	const startBinding = makeBinding(arrow.startBinding, fromEl.id, elbow ? drawn.at?.[0] : null)
	const endBinding = makeBinding(arrow.endBinding, toEl.id, elbow ? drawn.at?.[1] : null)
	const patch = {
		x: o.x,
		y: o.y,
		width: Math.max(...xs) - Math.min(...xs),
		height: Math.max(...ys) - Math.min(...ys),
		points: rel,
		elbowed: elbow,
		roundness: elbow ? null : r.bend ? { type: 2 } : arrow.roundness === undefined ? { type: 2 } : arrow.roundness,
		startBinding,
		endBinding,
		...(elbow ? { fixedSegments: null, startIsSpecial: null, endIsSpecial: null } : {}),
	}
	const nextArrow = newElementWith(arrow, patch)
	let nextLabel = label
	if (label && !label.isDeleted) {
		const m = middleOf(pts)
		nextLabel = newElementWith(label, { x: m.x - (label.width ?? 0) / 2, y: m.y - (label.height ?? 0) / 2 })
	}
	return { arrow: nextArrow, label: nextLabel }
}

/**
 * Enforce bidirectional binding integrity across an Excalidraw element map:
 * - Every live arrow bound to a live host appears once in host.boundElements.
 * - Stale or duplicate arrow entries in host.boundElements are removed.
 * - Bound text entries for live labels are preserved.
 */
export function syncBoundElements(next, newElementWith = defaultNewElementWith) {
	const wantedArrows = new Map()
	const live = (id) => {
		const e = next.get(id)
		return e && !e.isDeleted ? e : null
	}
	for (const e of next.values()) {
		if (e.isDeleted || e.type !== 'arrow') continue
		for (const end of ['startBinding', 'endBinding']) {
			const targetId = e[end]?.elementId
			if (!targetId || !live(targetId)) continue
			let set = wantedArrows.get(targetId)
			if (!set) wantedArrows.set(targetId, (set = new Set()))
			set.add(e.id)
		}
	}
	for (const [id, e] of next) {
		if (e.isDeleted || e.type === 'arrow' || (e.type === 'text' && e.containerId)) continue
		const current = e.boundElements ?? []
		const wanted = wantedArrows.get(id) ?? new Set()
		const rebuilt = []
		const seen = new Set()
		for (const b of current) {
			if (!b?.id || seen.has(`${b.type}:${b.id}`)) continue
			if (b.type === 'arrow') {
				if (!wanted.has(b.id)) continue
			} else if (b.type === 'text') {
				if (!live(b.id)) continue
			}
			seen.add(`${b.type}:${b.id}`)
			rebuilt.push(b)
		}
		for (const arrowId of wanted) {
			if (!seen.has(`arrow:${arrowId}`)) {
				seen.add(`arrow:${arrowId}`)
				rebuilt.push({ type: 'arrow', id: arrowId })
			}
		}
		const same = rebuilt.length === current.length && rebuilt.every((b, i) => b.id === current[i].id && b.type === current[i].type)
		if (!same) next.set(id, newElementWith(e, { boundElements: rebuilt }))
	}
	return next
}

/**
 * Reconcile a toucan graph into an Excalidraw element list, preserving arrow bindings and
 * reprojecting arrows whenever a keyed node/frame is moved, resized, or redrawn as another type.
 */
export function reconcileExcalidrawGraph({
	current,
	tg,
	move = false,
	prune = false,
	asProposal = false,
	plan = false,
	isPlan = () => false,
	onSkipPlan = () => {},
	newElementWith = defaultNewElementWith,
}) {
	tg = { ...tg, groups: tg?.groups ?? [], nodes: tg?.nodes ?? [], edges: tg?.edges ?? [] }
	const live = current.filter((e) => !e.isDeleted)
	const shapes = live.filter((e) => !(e.type === 'text' && e.containerId))
	const owner = new Map()
	for (const e of shapes) if (e.customData?.key && !owner.has(e.customData.key)) owner.set(e.customData.key, e.id)
	const keyOf = (e) => (e?.customData?.key && owner.get(e.customData.key) === e.id ? e.customData.key : e?.id)
	const byKey = new Map(shapes.map((e) => [keyOf(e), e]))
	const labelOf = (e, els = current) => {
		const fromBound = (e.boundElements ?? []).map((b) => els.find((t) => t.id === b.id && !t.isDeleted)).find((t) => t?.type === 'text')
		return fromBound ?? els.find((t) => !t.isDeleted && t.type === 'text' && t.containerId === e.id)
	}
	const textOf = (e) => (e.type === 'text' ? e.originalText : e.type === 'frame' ? e.name ?? '' : labelOf(e, live)?.originalText ?? '')
	const edgeKey = (e) => `edge:${e.from}->${e.to}`
	const boxOf = (e) => ({ x: e.x, y: e.y, w: e.width, h: e.height })

	const kept = new Set()
	const ofPlan = (e) => !plan && !!e && isPlan(e.id)
	const keeps = (e) => ofPlan(e) && (onSkipPlan(e.id), kept.add(e.id), true)

	const GEO = { ellipse: 'ellipse', diamond: 'diamond' }
	const keep = (item) => {
		const existing = byKey.get(item.key)
		if (!existing) return item
		const out = !move || !item.box || ofPlan(existing) ? { ...item, box: boxOf(existing) } : { ...item }
		// Keep an existing ellipse/diamond shape when the graph doesn't specify a different geo.
		if (!item.style?.geo && GEO[existing.type] && !tg.groups.some((g) => g.key === item.key)) {
			out.style = { ...item.style, geo: GEO[existing.type] }
		}
		return out
	}

	const listed = new Set([...tg.groups, ...tg.nodes].map((i) => i.key))
	const asIs = new Set(tg.edges.flatMap((e) => [e.from, e.to]).filter((k) => !listed.has(k) && byKey.has(k)))
	const skippedEdges = tg.edges.filter((e) => ![e.from, e.to].every((k) => listed.has(k) || asIs.has(k))).map((e) => `${e.from}->${e.to}`)
	const endpoints = [...asIs].map((key) => ({ key, text: textOf(byKey.get(key)), box: boxOf(byKey.get(key)), style: { geo: GEO[byKey.get(key).type] ?? 'rectangle' } }))
	const drawable = tg.edges.filter((e) => !skippedEdges.includes(`${e.from}->${e.to}`))
	const placed = {
		...tg,
		groups: tg.groups.map(keep),
		nodes: [...tg.nodes.map(keep), ...endpoints],
		edges: drawable.map((e) => ({ ...e, key: edgeKey(e) })),
	}
	const target = toExcalidrawElements(placed)
	const tgItem = new Map([...tg.groups, ...tg.nodes].map((i) => [i.key, i]))
	const tgEdge = new Map(tg.edges.map((e) => [edgeKey(e), e]))

	const next = new Map(current.map((e) => [e.id, e]))
	const idOf = (key) => byKey.get(key)?.id ?? key
	const changedGeometryIds = new Set()
	const updatedArrowIds = new Set()
	const out = { created: 0, updated: 0, pruned: 0, skippedEdges }

	const targetLabelsByContainer = new Map()
	for (const l of target) if (l.type === 'text' && l.containerId) targetLabelsByContainer.set(l.containerId, l)

	for (const t of target) {
		if (t.type === 'text' && t.containerId) continue
		const key = t.customData?.key ?? t.id
		if (asIs.has(key) && t.type !== 'arrow') continue
		const existing = byKey.get(key)
		if (keeps(existing)) continue
		const label = targetLabelsByContainer.get(t.id)

		if (existing) {
			const src = tgItem.get(key) ?? tgEdge.get(key) ?? {}
			const st = src.style ?? {}

			if (existing.type === 'arrow') {
				const fromId = idOf(src.from)
				const toId = idOf(src.to)
				const bindingBroken = existing.startBinding?.elementId !== fromId || existing.endBinding?.elementId !== toId
				const endpointChanged = changedGeometryIds.has(fromId) || changedGeometryIds.has(toId)
				const routeChanged = st.route !== undefined || st.anchors !== undefined || st.bend !== undefined || st.elbowMid !== undefined
				const mergedCustomData = {
					...existing.customData,
					...t.customData,
					meta: { ...existing.customData?.meta, ...t.customData?.meta },
				}
				if (!routeChanged) {
					if (existing.customData?.route !== undefined) mergedCustomData.route = existing.customData.route
					else delete mergedCustomData.route
				} else if (!t.elbowed && st.route !== undefined) {
					delete mergedCustomData.route
				}
				const upd = { customData: mergedCustomData }
				if (st.color) upd.strokeColor = t.strokeColor
				if (st.dash) upd.strokeStyle = t.strokeStyle
				if (st.head) upd.endArrowhead = t.endArrowhead
				let updatedArrow
				if (bindingBroken || endpointChanged || routeChanged) {
					const fromEl = next.get(fromId)
					const toEl = next.get(toId)
					const canReproject = fromEl && toEl && !fromEl.isDeleted && !toEl.isDeleted
					if (!routeChanged && canReproject) {
						const { arrow: reprojected } = reprojectExcalidrawArrow(existing, fromEl, toEl, {
							newElementWith: (el, patch) => ({ ...el, ...patch }),
						})
						updatedArrow = newElementWith(reprojected, upd)
					} else if (existing.elbowed && st.route === undefined && st.bend === undefined && canReproject) {
						const baseRoute = inferArrowRoute(existing)
						const nextRoute = {
							...baseRoute,
							...(st.anchors !== undefined ? { anchors: st.anchors } : {}),
							...(st.elbowMid !== undefined ? { elbowMid: st.elbowMid } : {}),
						}
						const { arrow: reprojected } = reprojectExcalidrawArrow(existing, fromEl, toEl, {
							route: nextRoute,
							newElementWith: (el, patch) => ({ ...el, ...patch }),
						})
						upd.customData = {
							...upd.customData,
							route: {
								anchors: {
									from: reprojected.startBinding?.fixedPoint ? { x: reprojected.startBinding.fixedPoint[0], y: reprojected.startBinding.fixedPoint[1] } : nextRoute.anchors?.from ?? null,
									to: reprojected.endBinding?.fixedPoint ? { x: reprojected.endBinding.fixedPoint[0], y: reprojected.endBinding.fixedPoint[1] } : nextRoute.anchors?.to ?? null,
								},
								elbowMid: nextRoute.elbowMid,
							},
						}
						updatedArrow = newElementWith(reprojected, upd)
					} else {
						Object.assign(upd, {
							x: t.x,
							y: t.y,
							width: t.width,
							height: t.height,
							points: t.points,
							elbowed: t.elbowed,
							roundness: t.roundness,
							startBinding: { ...t.startBinding, elementId: fromId },
							endBinding: { ...t.endBinding, elementId: toId },
							...(t.elbowed ? { fixedSegments: null, startIsSpecial: null, endIsSpecial: null } : {}),
						})
						updatedArrow = newElementWith(existing, upd)
					}
					updatedArrowIds.add(existing.id)
				} else {
					updatedArrow = newElementWith(existing, upd)
				}
				next.set(existing.id, updatedArrow)

				const oldLabel = labelOf(existing, current)
				const newText = src.label
				if (oldLabel) {
					const labelPatch = {}
					if (newText !== undefined && oldLabel.originalText !== newText) {
						Object.assign(labelPatch, { text: wrap(newText, oldLabel.width), originalText: newText })
					}
					if (bindingBroken || endpointChanged || routeChanged) {
						const m = middleOf(pointsOf(updatedArrow))
						Object.assign(labelPatch, { x: m.x - (oldLabel.width ?? 0) / 2, y: m.y - (oldLabel.height ?? 0) / 2 })
					}
					if (Object.keys(labelPatch).length) next.set(oldLabel.id, newElementWith(oldLabel, labelPatch))
				} else if (label && newText) {
					const newLabel = { ...label, id: `${existing.id}:label`, containerId: existing.id, frameId: null }
					const prevDead = next.get(newLabel.id)
					if (prevDead?.isDeleted) newLabel.version = Math.max(newLabel.version ?? 1, (prevDead.version ?? 1) + 1)
					next.set(newLabel.id, newLabel)
					next.set(existing.id, newElementWith(updatedArrow, { boundElements: [...(updatedArrow.boundElements ?? []), { type: 'text', id: newLabel.id }] }))
				}
				out.updated++
				continue
			}

			// Node or frame: check if its shape type changed (e.g. rectangle <-> diamond/ellipse/frame).
			const wantsTypeChange =
				existing.type !== t.type &&
				(existing.type === 'frame' || t.type === 'frame' || existing.type === 'text' || st.geo !== undefined)

			if (wantsTypeChange) {
				const oldLabel = labelOf(existing, current)
				const keptArrows = (existing.boundElements ?? []).filter((b) => b.type === 'arrow')
				const nextFrameId = t.type === 'frame' ? null : src.group !== undefined ? (src.group ? idOf(src.group) : null) : existing.frameId ?? null
				const nextBox = move && src.box ? { x: t.x, y: t.y, width: t.width, height: t.height } : { x: existing.x, y: existing.y, width: existing.width, height: existing.height }
				const boundElements = [...keptArrows]

				let nextLabel = null
				if (t.type === 'frame') {
					if (oldLabel) next.set(oldLabel.id, newElementWith(oldLabel, { isDeleted: true }))
				} else if (oldLabel) {
					const newText = src.text ?? src.label ?? oldLabel.originalText
					const geom = labelGeometry({ ...nextBox }, newText)
					nextLabel = newElementWith(oldLabel, { ...geom, containerId: existing.id, frameId: nextFrameId })
					boundElements.push({ type: 'text', id: oldLabel.id })
				} else if (label) {
					const newText = src.text ?? src.label ?? textOf(existing) ?? key
					const geom = labelGeometry({ ...nextBox }, newText)
					nextLabel = { ...label, ...geom, id: `${existing.id}:label`, containerId: existing.id, frameId: nextFrameId }
					const prevDead = next.get(nextLabel.id)
					if (prevDead?.isDeleted) nextLabel.version = Math.max(nextLabel.version ?? 1, (prevDead.version ?? 1) + 1)
					boundElements.push({ type: 'text', id: nextLabel.id })
				}

				const replaced = newElementWith(
					{
						...t,
						id: existing.id,
						...nextBox,
						frameId: nextFrameId,
						boundElements,
						strokeColor: st.color ? t.strokeColor : existing.strokeColor,
						backgroundColor: st.color || st.fill ? t.backgroundColor : existing.backgroundColor,
						fillStyle: st.fill ? t.fillStyle : existing.fillStyle,
						strokeStyle: st.dash ? t.strokeStyle : existing.strokeStyle,
						...(t.type === 'frame' && { name: src.label ?? src.text ?? textOf(existing) ?? t.name }),
						customData: { ...existing.customData, ...t.customData, meta: { ...existing.customData?.meta, ...t.customData?.meta } },
						version: existing.version ?? 1,
						versionNonce: existing.versionNonce ?? 1,
					},
					{},
				)
				next.set(existing.id, replaced)
				if (nextLabel) next.set(nextLabel.id, nextLabel)
				changedGeometryIds.add(existing.id)
				out.updated++
				continue
			}

			// Same-type node or frame update.
			const upd = { customData: { ...existing.customData, ...t.customData, meta: { ...existing.customData?.meta, ...t.customData?.meta } } }
			if (st.color) Object.assign(upd, { strokeColor: t.strokeColor, backgroundColor: t.backgroundColor })
			if (st.fill) Object.assign(upd, { backgroundColor: t.backgroundColor, fillStyle: t.fillStyle })
			if (st.dash) upd.strokeStyle = t.strokeStyle
			if (t.type === 'frame' && src.label) upd.name = t.name
			if (t.type !== 'frame' && src.group !== undefined) upd.frameId = src.group ? idOf(src.group) : null
			let geomChanged = false
			if (move && src.box) {
				geomChanged =
					Math.abs(existing.x - t.x) > EPS ||
					Math.abs(existing.y - t.y) > EPS ||
					Math.abs(existing.width - t.width) > EPS ||
					Math.abs(existing.height - t.height) > EPS
				Object.assign(upd, { x: t.x, y: t.y, width: t.width, height: t.height })
			}
			const updatedEl = newElementWith(existing, upd)
			next.set(existing.id, updatedEl)
			if (geomChanged) changedGeometryIds.add(existing.id)

			const oldLabel = labelOf(existing, current)
			const newText = src.text ?? src.label
			if (oldLabel && existing.type !== 'frame') {
				const textChanged = newText !== undefined && oldLabel.originalText !== newText
				if (textChanged || geomChanged || upd.frameId !== undefined) {
					const geom = labelGeometry(updatedEl, textChanged ? newText : oldLabel.originalText)
					next.set(oldLabel.id, newElementWith(oldLabel, { ...geom, ...(upd.frameId !== undefined && { frameId: upd.frameId }) }))
				}
			} else if (!oldLabel && label && existing.type !== 'frame' && newText !== undefined) {
				const geom = labelGeometry(updatedEl, newText)
				const newLabel = { ...label, ...geom, id: `${existing.id}:label`, containerId: existing.id, frameId: updatedEl.frameId ?? null }
				const prevDead = next.get(newLabel.id)
				if (prevDead?.isDeleted) newLabel.version = Math.max(newLabel.version ?? 1, (prevDead.version ?? 1) + 1)
				next.set(newLabel.id, newLabel)
				next.set(existing.id, newElementWith(updatedEl, { boundElements: [...(updatedEl.boundElements ?? []), { type: 'text', id: newLabel.id }] }))
			}
			out.updated++
			continue
		}

		// New element: point its frame and bindings at the real ids of existing elements.
		const el = { ...t, frameId: t.frameId ? idOf(t.frameId) : null }
		const prevDead = next.get(el.id)
		if (prevDead?.isDeleted) el.version = Math.max(el.version ?? 1, (prevDead.version ?? 1) + 1)
		if (asProposal && el.type !== 'frame') Object.assign(el, { strokeStyle: 'dashed', customData: { ...el.customData, proposed: { dash: t.strokeStyle } } })
		if (el.type === 'arrow') {
			for (const end of ['startBinding', 'endBinding']) {
				const targetId = idOf(el[end].elementId)
				el[end] = { ...el[end], elementId: targetId }
			}
		}
		next.set(el.id, el)
		if (label) {
			const nextLabel = { ...label, frameId: el.frameId }
			const deadLabel = next.get(nextLabel.id)
			if (deadLabel?.isDeleted) nextLabel.version = Math.max(nextLabel.version ?? 1, (deadLabel.version ?? 1) + 1)
			next.set(nextLabel.id, nextLabel)
		}
		out.created++
	}

	if (prune) {
		const keepKeys = new Set([...tg.groups.map((g) => g.key), ...tg.nodes.map((n) => n.key), ...tg.edges.map(edgeKey)])
		for (const e of shapes) {
			if (!e.customData?.key || keepKeys.has(e.customData.key) || keeps(e)) continue
			next.set(e.id, newElementWith(e, { isDeleted: true }))
			const l = labelOf(e, current)
			if (l) next.set(l.id, newElementWith(l, { isDeleted: true }))
			out.pruned++
		}
	}

	// Build live key -> element index after upsert/prune so arrows whose endpoints were recreated
	// under the same key (even with a new id) can rebind cleanly.
	const liveByKey = new Map()
	for (const e of next.values()) {
		if (e.isDeleted || (e.type === 'text' && e.containerId)) continue
		if (e.customData?.key && !liveByKey.has(e.customData.key)) liveByKey.set(e.customData.key, e)
	}

	// Rebind & reproject any live arrow whose endpoint moved, resized, changed type, or was recreated.
	const nextValues = [...next.values()]
	for (const a of nextValues) {
		if (a.isDeleted || a.type !== 'arrow' || updatedArrowIds.has(a.id)) continue
		let startId = a.startBinding?.elementId ?? null
		let endId = a.endBinding?.elementId ?? null
		let rebound = false

		const startLive = startId && next.get(startId) && !next.get(startId).isDeleted ? next.get(startId) : null
		const endLive = endId && next.get(endId) && !next.get(endId).isDeleted ? next.get(endId) : null

		let fromEl = startLive
		let toEl = endLive
		if (!fromEl && a.customData?.from) {
			const candidate = liveByKey.get(a.customData.from)
			if (candidate) {
				fromEl = candidate
				startId = candidate.id
				rebound = true
			}
		}
		if (!toEl && a.customData?.to) {
			const candidate = liveByKey.get(a.customData.to)
			if (candidate) {
				toEl = candidate
				endId = candidate.id
				rebound = true
			}
		}

		if (fromEl && toEl && (rebound || changedGeometryIds.has(startId) || changedGeometryIds.has(endId))) {
			const arrowLabel = labelOf(a, [...next.values()])
			const { arrow: updatedArrow, label: updatedLabel } = reprojectExcalidrawArrow(a, fromEl, toEl, {
				label: arrowLabel,
				newElementWith,
			})
			next.set(a.id, updatedArrow)
			if (updatedLabel && arrowLabel) next.set(arrowLabel.id, updatedLabel)
		}
	}

	syncBoundElements(next, newElementWith)
	if (kept.size) out.planKept = kept.size
	return { elements: [...next.values()], out }
}
