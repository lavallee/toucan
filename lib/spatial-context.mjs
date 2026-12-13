// Pure, deterministic spatial context builder for agent harnesses.
// Partitions a Toucan Graph into simplified in-viewport JSON and an 8-direction
// off-viewport cluster map so agents stay within tight token budgets on large canvases.

export const DEFAULT_MAX_IN_VIEWPORT = 60
export const DEFAULT_CLUSTER_RADIUS = 450
export const DEFAULT_VIEWPORT_MARGIN = 0
export const MAX_SAMPLE_KEYS = 5
export const MAX_TEXT_LENGTH = 160

const DIRECTION_ORDER = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const DIRECTION_RANK = new Map(DIRECTION_ORDER.map((d, i) => [d, i]))

function roundCoord(value) {
	return Math.round(value)
}

function compactText(raw, maxLen = MAX_TEXT_LENGTH) {
	const cleaned = String(raw ?? '').replace(/\s+/g, ' ').trim()
	if (!cleaned) return ''
	if (cleaned.length <= maxLen) return cleaned
	return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`
}

/**
 * Parse a viewport query parameter (`"x,y,w,h"`) or object (`{ x, y, w, h }` / `{ x, y, width, height }` / `{ minX, minY, maxX, maxY }`).
 * Returns `{ x, y, w, h }` with positive width/height, or `null` when empty/undefined.
 * Throws a `RangeError` when non-empty input is malformed or has non-positive width/height.
 */
export function parseViewportParam(raw) {
	if (raw === undefined || raw === null || raw === '') return null
	if (typeof raw === 'string') {
		const trimmed = raw.trim()
		if (!trimmed) return null
		const parts = trimmed.split(',').map((p) => p.trim())
		if (parts.length !== 4 || parts.some((p) => p === '')) {
			throw new RangeError('viewport must be four comma-separated numbers: x,y,w,h')
		}
		const nums = parts.map(Number)
		if (!nums.every((n) => Number.isFinite(n))) {
			throw new RangeError('viewport coordinates must be finite numbers')
		}
		const [x, y, w, h] = nums
		if (w <= 0 || h <= 0) {
			throw new RangeError('viewport width and height must be positive')
		}
		return { x, y, w, h }
	}
	if (typeof raw === 'object') {
		let x, y, w, h
		if (
			typeof raw.minX === 'number' &&
			typeof raw.minY === 'number' &&
			typeof raw.maxX === 'number' &&
			typeof raw.maxY === 'number'
		) {
			x = Math.min(raw.minX, raw.maxX)
			y = Math.min(raw.minY, raw.maxY)
			w = Math.abs(raw.maxX - raw.minX)
			h = Math.abs(raw.maxY - raw.minY)
		} else {
			x = raw.x
			y = raw.y
			w = typeof raw.w === 'number' ? raw.w : raw.width
			h = typeof raw.h === 'number' ? raw.h : raw.height
		}
		if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))) {
			throw new RangeError('viewport object must have finite x, y, w, h')
		}
		if (w <= 0 || h <= 0) {
			throw new RangeError('viewport width and height must be positive')
		}
		return { x, y, w, h }
	}
	throw new RangeError('viewport must be a "x,y,w,h" string or { x, y, w, h } object')
}

/**
 * Compute the 8-way compass direction from `viewport` center to `bounds` center in canvas coordinates
 * (`+x` East, `+y` South, `-y` North, `-x` West).
 */
export function directionFromViewport(bounds, viewport) {
	const vcx = viewport.x + viewport.w / 2
	const vcy = viewport.y + viewport.h / 2
	const cx = bounds.x + bounds.w / 2
	const cy = bounds.y + bounds.h / 2
	const dx = cx - vcx
	const dy = cy - vcy
	if (dx === 0 && dy === 0) return 'E'
	const deg = Math.atan2(dy, dx) * (180 / Math.PI)
	if (deg >= -22.5 && deg < 22.5) return 'E'
	if (deg >= 22.5 && deg < 67.5) return 'SE'
	if (deg >= 67.5 && deg < 112.5) return 'S'
	if (deg >= 112.5 && deg < 157.5) return 'SW'
	if (deg >= 157.5 || deg < -157.5) return 'W'
	if (deg >= -157.5 && deg < -112.5) return 'NW'
	if (deg >= -112.5 && deg < -67.5) return 'N'
	return 'NE'
}

function readingOrder(a, b) {
	return a.y - b.y || a.x - b.x || a.key.localeCompare(b.key)
}

function boxDistance(a, b) {
	const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w))
	const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h))
	return Math.hypot(dx, dy)
}

function boundsOf(shapes) {
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const s of shapes) {
		if (s.x < minX) minX = s.x
		if (s.y < minY) minY = s.y
		if (s.x + s.w > maxX) maxX = s.x + s.w
		if (s.y + s.h > maxY) maxY = s.y + s.h
	}
	return {
		x: minX,
		y: minY,
		w: Math.max(1, maxX - minX),
		h: Math.max(1, maxY - minY),
	}
}

function intersectsExpanded(shape, viewport, margin) {
	const minX = viewport.x - margin
	const minY = viewport.y - margin
	const maxX = viewport.x + viewport.w + margin
	const maxY = viewport.y + viewport.h + margin
	return shape.x <= maxX && shape.x + shape.w >= minX && shape.y <= maxY && shape.y + shape.h >= minY
}

function extractShapes(graph) {
	const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
	const shapes = []
	for (let i = 0; i < nodes.length; i++) {
		const n = nodes[i]
		if (!n || typeof n !== 'object') continue
		const rawBox = n.box && typeof n.box === 'object' ? n.box : n
		if (typeof rawBox.x !== 'number' || !Number.isFinite(rawBox.x)) continue
		if (typeof rawBox.y !== 'number' || !Number.isFinite(rawBox.y)) continue
		const rawW = typeof rawBox.w === 'number' ? rawBox.w : rawBox.width
		const rawH = typeof rawBox.h === 'number' ? rawBox.h : rawBox.height
		const w = roundCoord(Number.isFinite(rawW) && rawW > 0 ? rawW : 120)
		const h = roundCoord(Number.isFinite(rawH) && rawH > 0 ? rawH : 48)
		const key = typeof n.key === 'string' && n.key ? n.key : `shape-${i}`
		const type = typeof n.type === 'string' && n.type
			? n.type
			: typeof n.style?.geo === 'string' && n.style.geo
				? n.style.geo
				: 'rectangle'
		const group = typeof n.group === 'string' && n.group ? n.group : null
		shapes.push({
			key,
			type,
			text: compactText(n.text),
			x: roundCoord(rawBox.x),
			y: roundCoord(rawBox.y),
			w,
			h,
			group,
		})
	}
	return shapes
}

function clusterUngrouped(shapes, radius) {
	const sorted = shapes.slice().sort(readingOrder)
	const n = sorted.length
	const visited = new Uint8Array(n)
	const components = []

	for (let i = 0; i < n; i++) {
		if (visited[i]) continue
		visited[i] = 1
		const queue = [i]
		const members = []
		while (queue.length) {
			const cur = queue.shift()
			const shape = sorted[cur]
			members.push(shape)
			for (let j = 0; j < n; j++) {
				if (visited[j]) continue
				if (boxDistance(shape, sorted[j]) <= radius) {
					visited[j] = 1
					queue.push(j)
				}
			}
		}
		members.sort(readingOrder)
		components.push(members)
	}
	return components
}

/**
 * Build a compact, deterministic spatial context from a Toucan Graph.
 *
 * @param {{ groups?: any[]; nodes?: any[]; edges?: any[] }} graph
 * @param {{ viewport?: string | { x: number; y: number; w?: number; h?: number; width?: number; height?: number } | null; maxInViewport?: number; clusterRadius?: number; margin?: number }} [options]
 */
export function buildSpatialContext(
	graph,
	{
		viewport = null,
		maxInViewport = DEFAULT_MAX_IN_VIEWPORT,
		clusterRadius = DEFAULT_CLUSTER_RADIUS,
		margin = DEFAULT_VIEWPORT_MARGIN,
	} = {},
) {
	const safeMax = Number.isFinite(maxInViewport) && maxInViewport >= 0 ? Math.floor(maxInViewport) : DEFAULT_MAX_IN_VIEWPORT
	const safeRadius = Number.isFinite(clusterRadius) && clusterRadius > 0 ? clusterRadius : DEFAULT_CLUSTER_RADIUS
	const safeMargin = Number.isFinite(margin) && margin >= 0 ? margin : DEFAULT_VIEWPORT_MARGIN

	const groupLabels = new Map()
	for (const g of Array.isArray(graph?.groups) ? graph.groups : []) {
		if (g && typeof g.key === 'string' && g.key) {
			const label = compactText(g.label, 64)
			groupLabels.set(g.key, label || g.key)
		}
	}

	const shapes = extractShapes(graph)
	const parsedViewport = parseViewportParam(viewport)
	const effectiveViewport = parsedViewport
		? {
				x: roundCoord(parsedViewport.x),
				y: roundCoord(parsedViewport.y),
				w: roundCoord(parsedViewport.w),
				h: roundCoord(parsedViewport.h),
			}
		: shapes.length
			? boundsOf(shapes)
			: null

	const inViewportAll = []
	const offViewportShapes = []

	if (!effectiveViewport) {
		// Empty canvas
	} else {
		for (const s of shapes) {
			if (intersectsExpanded(s, effectiveViewport, safeMargin)) {
				inViewportAll.push(s)
			} else {
				offViewportShapes.push(s)
			}
		}
	}

	inViewportAll.sort(readingOrder)
	const inViewport = inViewportAll.slice(0, safeMax)
	const inViewportTruncated = Math.max(0, inViewportAll.length - inViewport.length)

	// Group off-viewport shapes by frame/group first, then by spatial proximity for ungrouped shapes.
	const groupedMap = new Map()
	const ungrouped = []
	for (const s of offViewportShapes) {
		if (s.group) {
			let list = groupedMap.get(s.group)
			if (!list) {
				list = []
				groupedMap.set(s.group, list)
			}
			list.push(s)
		} else {
			ungrouped.push(s)
		}
	}

	const rawClusters = []

	for (const [groupKey, members] of [...groupedMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
		members.sort(readingOrder)
		const bounds = boundsOf(members)
		const direction = directionFromViewport(bounds, effectiveViewport)
		rawClusters.push({
			kind: 'group',
			id: `group:${groupKey}`,
			label: groupLabels.get(groupKey) ?? groupKey,
			direction,
			count: members.length,
			bounds,
			sampleKeys: members.slice(0, MAX_SAMPLE_KEYS).map((s) => s.key),
		})
	}

	if (ungrouped.length) {
		const components = clusterUngrouped(ungrouped, safeRadius)
		for (const members of components) {
			const bounds = boundsOf(members)
			const direction = directionFromViewport(bounds, effectiveViewport)
			const firstLabeled = members.find((s) => s.text)
			const snippet = firstLabeled ? compactText(firstLabeled.text, 48) : ''
			const label = snippet
				? members.length > 1
					? `${snippet} (+${members.length - 1})`
					: snippet
				: `${direction} cluster (${members.length})`
			rawClusters.push({
				kind: 'proximity',
				id: null,
				label,
				direction,
				count: members.length,
				bounds,
				sampleKeys: members.slice(0, MAX_SAMPLE_KEYS).map((s) => s.key),
			})
		}
	}

	rawClusters.sort((a, b) => {
		return (
			(DIRECTION_RANK.get(a.direction) ?? 0) - (DIRECTION_RANK.get(b.direction) ?? 0) ||
			b.count - a.count ||
			a.bounds.y - b.bounds.y ||
			a.bounds.x - b.bounds.x ||
			a.label.localeCompare(b.label) ||
			(a.sampleKeys[0] ?? '').localeCompare(b.sampleKeys[0] ?? '')
		)
	})

	const dirCounters = new Map()
	const offViewportClusters = rawClusters.map((c) => {
		let id = c.id
		if (!id) {
			const n = (dirCounters.get(c.direction) ?? 0) + 1
			dirCounters.set(c.direction, n)
			id = `cluster:${c.direction.toLowerCase()}-${n}`
		}
		return {
			id,
			label: c.label,
			direction: c.direction,
			count: c.count,
			bounds: c.bounds,
			sampleKeys: c.sampleKeys,
		}
	})

	const inKeySet = new Set(inViewport.map((s) => s.key))
	const edges = []
	for (const e of Array.isArray(graph?.edges) ? graph.edges : []) {
		if (!e || typeof e !== 'object') continue
		if (inKeySet.has(e.from) && inKeySet.has(e.to)) {
			const label = compactText(e.label, 80)
			edges.push({ from: e.from, to: e.to, ...(label && { label }) })
		}
	}

	return {
		viewport: effectiveViewport,
		margin: safeMargin,
		inViewport,
		offViewportClusters,
		edges,
		metrics: {
			inViewportCount: inViewport.length,
			inViewportTotal: inViewportAll.length,
			inViewportTruncated,
			offViewportCount: offViewportShapes.length,
			clusterCount: offViewportClusters.length,
			totalShapes: shapes.length,
		},
	}
}
