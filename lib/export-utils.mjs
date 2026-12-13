// Pure helpers for PNG/SVG export key resolution and PNG scaling, shared by tldraw and Excalidraw.

/**
 * Normalize a `--keys` argument (array or comma-separated string) into a deduplicated list of trimmed keys.
 * Returns null when no keys were requested (meaning "export the whole canvas").
 */
export function normalizeKeys(keys) {
	if (keys === null || keys === undefined) return null
	const list = Array.isArray(keys) ? keys : String(keys).split(',')
	return [...new Set(list.map((k) => String(k ?? '').trim()).filter(Boolean))]
}

/**
 * Compute the effective PNG output scale for a scene whose longest padded side is `side` px.
 * - Neither `scale` nor `max`: 1x capped at `defaultMax` (1800px) on the long side.
 * - `max` only: up to 1x, capped at `max` px on the long side (lets large canvases export above 1800px).
 * - `scale` only: exact `scale`x multiplier with no 1800px cap (for print-quality PNGs, e.g. `--scale 2`).
 * - Both `scale` and `max`: `scale`x, capped so the long side does not exceed `max` px.
 */
export function computePngScale(side, { scale, max, defaultMax = 1800 } = {}) {
	if (!Number.isFinite(side) || side <= 0) return 1
	const hasScale = Number.isFinite(scale) && scale > 0
	const hasMax = Number.isFinite(max) && max > 0
	const effectiveMax = hasMax ? max : hasScale ? Infinity : defaultMax
	const baseScale = hasScale ? scale : 1
	return Math.min(baseScale, effectiveMax / side)
}

/**
 * Resolve export keys to tldraw shape IDs on the current page.
 * Matches full `shape:...` IDs, canonical `idFor(key)` IDs, `meta.key` (even when `id !== idFor(meta.key)`),
 * and `keyOf(s)`. Expands frames/groups via descendants and brings along page-level arrows whose both bound
 * endpoints lie within the resolved selection.
 */
export function resolveTldrawExportIds(editor, { idFor, keyOf }, keys) {
	const wanted = normalizeKeys(keys)
	if (wanted === null) return [...editor.getCurrentPageShapeIds()]
	if (!wanted.length) return []

	const pageIds = new Set(editor.getCurrentPageShapeIds())
	const pageShapes = editor.getCurrentPageShapes()
	const resolve = (k) => {
		if (k.startsWith('shape:')) {
			const direct = editor.getShape(k)
			if (direct && pageIds.has(direct.id)) return direct
		}
		const canonical = editor.getShape(idFor(k))
		if (canonical && pageIds.has(canonical.id)) return canonical
		return pageShapes.find((s) => s.meta?.key === k) ?? pageShapes.find((s) => keyOf(s) === k || s.id === k) ?? null
	}

	const roots = [...new Set(wanted.map(resolve).filter(Boolean).map((s) => s.id))]
	if (!roots.length) return []

	const descendants = new Set(editor.getShapeAndDescendantIds(roots))
	const extras = []
	for (const s of pageShapes) {
		if (s.type !== 'arrow' || descendants.has(s.id)) continue
		const bindings = editor.getBindingsFromShape(s, 'arrow')
		const start = bindings.find((b) => b.props?.terminal === 'start')
		const end = bindings.find((b) => b.props?.terminal === 'end')
		if (start && end && descendants.has(start.toId) && descendants.has(end.toId)) extras.push(s.id)
	}
	return [...roots, ...extras]
}

/**
 * Resolve export keys to Excalidraw elements from the live scene.
 * Frames bring their children, boxes/arrows bring their bound text labels, and arrows whose both bound
 * endpoints lie within the resolved selection come along too.
 */
export function resolveExcalidrawExportElements(liveElements, { keyOf }, keys) {
	const wanted = normalizeKeys(keys)
	if (wanted === null) return liveElements
	if (!wanted.length) return []

	const shapes = liveElements.filter((e) => !(e.type === 'text' && e.containerId))
	const resolve = (k) => shapes.find((e) => keyOf(e) === k) ?? shapes.find((e) => e.customData?.key === k || e.id === k) ?? null
	const rootIds = new Set(wanted.map(resolve).filter(Boolean).map((e) => e.id))
	if (!rootIds.size) return []

	const picked = new Set(rootIds)
	let grew = true
	while (grew) {
		grew = false
		for (const e of liveElements) {
			if (picked.has(e.id)) continue
			if ((e.frameId && picked.has(e.frameId)) || (e.containerId && picked.has(e.containerId))) {
				picked.add(e.id)
				grew = true
			}
		}
	}
	for (const e of liveElements) {
		if (e.type !== 'arrow' || picked.has(e.id)) continue
		const a = e.startBinding?.elementId
		const b = e.endBinding?.elementId
		if (a && b && picked.has(a) && picked.has(b)) picked.add(e.id)
	}
	return liveElements.filter((e) => picked.has(e.id) || (e.containerId && picked.has(e.containerId)))
}
