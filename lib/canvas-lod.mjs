// Zoom-level LOD and viewport culling helpers for the canvas (Kit shapes, Overview, Plan/Thread overlays).
// Pure, deterministic JS with zero DOM/tldraw dependencies so both browser components and Node tests share it.

/** Zoom level below which dense Kit shapes switch to a lightweight simplified card. */
export const LOD_ZOOM_THRESHOLD = 0.35

/** Default page-unit margin around the viewport when culling overlays so items don't pop in at the edge. */
export const DEFAULT_CULL_MARGIN = 120

/** Whether the camera zoom is below the LOD threshold (low-detail tier). */
export function isLowDetailZoom(zoom, threshold = LOD_ZOOM_THRESHOLD) {
	return typeof zoom === 'number' && Number.isFinite(zoom) && zoom < threshold
}

/** Semantic LOD tier for a given zoom level: 'low' below threshold, 'full' at or above. */
export function lodTier(zoom, threshold = LOD_ZOOM_THRESHOLD) {
	return isLowDetailZoom(zoom, threshold) ? 'low' : 'full'
}

/** Normalize { minX, minY, maxX, maxY } or { x, y, w, h } (or width/height) into { minX, minY, maxX, maxY }. */
export function normalizeBounds(box) {
	if (!box || typeof box !== 'object') return null
	let minX, minY, maxX, maxY
	if (typeof box.minX === 'number' && typeof box.minY === 'number' && typeof box.maxX === 'number' && typeof box.maxY === 'number') {
		minX = box.minX
		minY = box.minY
		maxX = box.maxX
		maxY = box.maxY
	} else if (typeof box.x === 'number' && typeof box.y === 'number') {
		const w = typeof box.w === 'number' ? box.w : typeof box.width === 'number' ? box.width : 0
		const h = typeof box.h === 'number' ? box.h : typeof box.height === 'number' ? box.height : 0
		minX = box.x
		minY = box.y
		maxX = box.x + w
		maxY = box.y + h
	} else {
		return null
	}
	if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) return null
	return {
		minX: Math.min(minX, maxX),
		minY: Math.min(minY, maxY),
		maxX: Math.max(minX, maxX),
		maxY: Math.max(minY, maxY),
	}
}

/** Expand bounds on all four sides by a non-negative margin. */
export function expandBounds(bounds, margin = DEFAULT_CULL_MARGIN) {
	const b = normalizeBounds(bounds)
	if (!b) return null
	const m = typeof margin === 'number' && Number.isFinite(margin) && margin > 0 ? margin : 0
	return {
		minX: b.minX - m,
		minY: b.minY - m,
		maxX: b.maxX + m,
		maxY: b.maxY + m,
	}
}

/** Inclusive AABB intersection test on normalized bounds. */
export function intersectsBounds(a, b) {
	const na = normalizeBounds(a)
	const nb = normalizeBounds(b)
	if (!na || !nb) return false
	return na.minX <= nb.maxX && na.maxX >= nb.minX && na.minY <= nb.maxY && na.maxY >= nb.minY
}

/** Whether an item's page bounds intersect the viewport page bounds (expanded by margin). */
export function intersectsViewport(itemBounds, viewportBounds, margin = DEFAULT_CULL_MARGIN) {
	if (!viewportBounds) return true
	const expanded = expandBounds(viewportBounds, margin)
	if (!expanded) return true
	return intersectsBounds(itemBounds, expanded)
}

/** Filter items to those whose page bounds intersect the viewport (expanded by margin). */
export function cullToViewport(items, viewportBounds, getBounds = (x) => x, margin = DEFAULT_CULL_MARGIN) {
	if (!Array.isArray(items) || !items.length) return []
	const expanded = expandBounds(viewportBounds, margin)
	if (!expanded) return items.slice()
	const out = []
	for (let i = 0; i < items.length; i++) {
		const item = items[i]
		const b = normalizeBounds(getBounds(item))
		if (!b) continue
		if (b.minX <= expanded.maxX && b.maxX >= expanded.minX && b.minY <= expanded.maxY && b.maxY >= expanded.minY) {
			out.push(item)
		}
	}
	return out
}

/** Filter segments/links whose bounding box between two endpoints/boxes intersects the viewport (expanded by margin). */
export function cullSegmentsToViewport(segments, viewportBounds, getEndpoints, margin = DEFAULT_CULL_MARGIN) {
	if (!Array.isArray(segments) || !segments.length) return []
	const expanded = expandBounds(viewportBounds, margin)
	if (!expanded) return segments.slice()
	const out = []
	for (let i = 0; i < segments.length; i++) {
		const seg = segments[i]
		const ends = getEndpoints(seg)
		if (!ends) continue
		const a = normalizeBounds(ends.a)
		const b = normalizeBounds(ends.b)
		if (!a || !b) continue
		const minX = Math.min(a.minX, b.minX)
		const minY = Math.min(a.minY, b.minY)
		const maxX = Math.max(a.maxX, b.maxX)
		const maxY = Math.max(a.maxY, b.maxY)
		if (minX <= expanded.maxX && maxX >= expanded.minX && minY <= expanded.maxY && maxY >= expanded.minY) {
			out.push(seg)
		}
	}
	return out
}

const SUMMARY_FIELDS = ['title', 'kicker', 'label', 'value', 'step', 'name', 'heading', 'sub', 'body']

function firstLine(value) {
	if (typeof value === 'string') {
		for (const line of value.split('\n')) {
			const trimmed = line.trim()
			if (trimmed) return trimmed
		}
		return ''
	}
	if (Array.isArray(value)) {
		for (const entry of value) {
			const hit = firstLine(entry)
			if (hit) return hit
		}
	}
	return ''
}

/** Concise single-line label for a Kit shape in low-detail LOD mode. */
export function kitSummaryLabel(fields, fallback = '', maxChars = 40) {
	let text = ''
	if (fields && typeof fields === 'object') {
		for (const key of SUMMARY_FIELDS) {
			const hit = firstLine(fields[key])
			if (hit) {
				text = hit
				break
			}
		}
		if (!text) {
			for (const value of Object.values(fields)) {
				const hit = firstLine(value)
				if (hit) {
					text = hit
					break
				}
			}
		}
	}
	if (!text) text = firstLine(fallback)
	if (maxChars > 1 && text.length > maxChars) return `${text.slice(0, maxChars - 1).trimEnd()}…`
	return text
}
