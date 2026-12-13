// Pure, deterministic spatial layout verbs for bulk-arranging axis-aligned boxes.
// Browser-safe (zero Node dependencies) so both canvas engines and the CLI share one implementation.

export const SPATIAL_VERBS = Object.freeze(['align', 'distribute', 'stack', 'pack'])
export const ALIGN_EDGES = Object.freeze(['left', 'center', 'right', 'top', 'middle', 'bottom'])
export const AXES = Object.freeze(['x', 'y'])
export const STACK_ALIGNS = Object.freeze(['start', 'center', 'end'])

const DEFAULT_GAP = 24
const clean = (n) => (Object.is(n, -0) || Math.abs(n) < 1e-12 ? 0 : n)

function validateItems(items) {
	if (!Array.isArray(items)) throw new Error('arrange: items must be an array')
	for (let i = 0; i < items.length; i++) {
		const item = items[i]
		if (!item || typeof item !== 'object') throw new Error(`arrange: items[${i}] must be an object`)
		if (typeof item.key !== 'string' || !item.key.trim()) throw new Error(`arrange: items[${i}].key must be a non-empty string`)
		for (const field of ['x', 'y', 'w', 'h']) {
			if (typeof item[field] !== 'number' || !Number.isFinite(item[field])) {
				throw new Error(`arrange: items[${i}].${field} must be a finite number`)
			}
		}
		if (item.w < 0 || item.h < 0) throw new Error(`arrange: items[${i}] width and height must be non-negative`)
	}
}

/** Validate and normalize verb + options. Throws a clear error on invalid input. */
export function validateArrangeOptions(verb, options = {}) {
	if (typeof verb !== 'string' || !SPATIAL_VERBS.includes(verb)) {
		throw new Error(`arrange: unknown verb "${verb}" (expected one of: ${SPATIAL_VERBS.join(', ')})`)
	}
	if (options === null || typeof options !== 'object' || Array.isArray(options)) {
		throw new Error('arrange: options must be an object')
	}

	if (verb === 'align') {
		const edge = options.edge ?? 'left'
		if (typeof edge !== 'string' || !ALIGN_EDGES.includes(edge)) {
			throw new Error(`arrange align: invalid edge "${edge}" (expected one of: ${ALIGN_EDGES.join(', ')})`)
		}
		return { edge }
	}

	if (verb === 'distribute') {
		const axis = options.axis ?? 'x'
		if (typeof axis !== 'string' || !AXES.includes(axis)) {
			throw new Error(`arrange distribute: invalid axis "${axis}" (expected one of: ${AXES.join(', ')})`)
		}
		return { axis }
	}

	if (verb === 'stack') {
		const axis = options.axis ?? 'y'
		if (typeof axis !== 'string' || !AXES.includes(axis)) {
			throw new Error(`arrange stack: invalid axis "${axis}" (expected one of: ${AXES.join(', ')})`)
		}
		const gap = options.gap ?? DEFAULT_GAP
		if (typeof gap !== 'number' || !Number.isFinite(gap) || gap < 0) {
			throw new Error('arrange stack: gap must be a finite number >= 0')
		}
		const align = options.align ?? 'start'
		if (typeof align !== 'string' || !STACK_ALIGNS.includes(align)) {
			throw new Error(`arrange stack: invalid align "${align}" (expected one of: ${STACK_ALIGNS.join(', ')})`)
		}
		return { axis, gap, align }
	}

	// verb === 'pack'
	const gap = options.gap ?? DEFAULT_GAP
	if (typeof gap !== 'number' || !Number.isFinite(gap) || gap < 0) {
		throw new Error('arrange pack: gap must be a finite number >= 0')
	}
	const out = { gap }
	if (options.columns !== undefined) {
		if (typeof options.columns !== 'number' || !Number.isInteger(options.columns) || options.columns < 1) {
			throw new Error('arrange pack: columns must be an integer >= 1')
		}
		out.columns = options.columns
	}
	if (options.maxWidth !== undefined) {
		if (typeof options.maxWidth !== 'number' || !Number.isFinite(options.maxWidth) || options.maxWidth <= 0) {
			throw new Error('arrange pack: maxWidth must be a finite number > 0')
		}
		out.maxWidth = options.maxWidth
	}
	return out
}

const moveFor = (item, nx, ny) => {
	const x = clean(nx)
	const y = clean(ny)
	return { key: item.key, x, y, dx: clean(x - item.x), dy: clean(y - item.y) }
}

/**
 * Compute deterministic target positions and deltas for a list of boxes `[{ key, x, y, w, h }]`.
 * Preserves input order. Handles `< 2` items as a no-op (after validating verb and options).
 */
export function arrangeBoxes(items, verb, options = {}) {
	validateItems(items)
	const opts = validateArrangeOptions(verb, options)

	if (items.length === 0) return []
	if (items.length === 1) return [moveFor(items[0], items[0].x, items[0].y)]

	const minX = Math.min(...items.map((b) => b.x))
	const maxX = Math.max(...items.map((b) => b.x + b.w))
	const minY = Math.min(...items.map((b) => b.y))
	const maxY = Math.max(...items.map((b) => b.y + b.h))

	if (verb === 'align') {
		const midX = (minX + maxX) / 2
		const midY = (minY + maxY) / 2
		return items.map((b) => {
			switch (opts.edge) {
				case 'left': return moveFor(b, minX, b.y)
				case 'center': return moveFor(b, midX - b.w / 2, b.y)
				case 'right': return moveFor(b, maxX - b.w, b.y)
				case 'top': return moveFor(b, b.x, minY)
				case 'middle': return moveFor(b, b.x, midY - b.h / 2)
				case 'bottom': return moveFor(b, b.x, maxY - b.h)
			}
		})
	}

	if (verb === 'distribute') {
		if (items.length <= 2) return items.map((b) => moveFor(b, b.x, b.y))
		const xAxis = opts.axis === 'x'
		const ordered = items
			.map((b, index) => ({ b, index }))
			.sort((p, q) => (xAxis ? p.b.x - q.b.x || p.b.y - q.b.y : p.b.y - q.b.y || p.b.x - q.b.x) || p.index - q.index)
		const first = ordered[0].b
		const last = ordered[ordered.length - 1].b
		const span = xAxis ? last.x + last.w - first.x : last.y + last.h - first.y
		const totalSize = ordered.reduce((sum, { b }) => sum + (xAxis ? b.w : b.h), 0)
		const gap = (span - totalSize) / (ordered.length - 1)
		const placed = new Array(items.length)
		let cursor = xAxis ? first.x : first.y
		for (let i = 0; i < ordered.length; i++) {
			const { b, index } = ordered[i]
			const pos = i === 0 ? (xAxis ? first.x : first.y) : i === ordered.length - 1 ? (xAxis ? last.x : last.y) : cursor
			placed[index] = xAxis ? moveFor(b, pos, b.y) : moveFor(b, b.x, pos)
			cursor = pos + (xAxis ? b.w : b.h) + gap
		}
		return placed
	}

	if (verb === 'stack') {
		const xAxis = opts.axis === 'x'
		const maxCross = Math.max(...items.map((b) => (xAxis ? b.h : b.w)))
		let cursor = xAxis ? minX : minY
		return items.map((b) => {
			const cross = xAxis ? b.h : b.w
			const crossOrigin = xAxis ? minY : minX
			const crossPos = opts.align === 'start' ? crossOrigin : opts.align === 'center' ? crossOrigin + (maxCross - cross) / 2 : crossOrigin + (maxCross - cross)
			const move = xAxis ? moveFor(b, cursor, crossPos) : moveFor(b, crossPos, cursor)
			cursor += (xAxis ? b.w : b.h) + opts.gap
			return move
		})
	}

	// verb === 'pack' (row/shelf bin-packing with zero overlaps)
	const limitCols = opts.columns
	let limitWidth = opts.maxWidth
	if (limitCols === undefined && limitWidth === undefined) {
		const maxItemW = Math.max(...items.map((b) => b.w))
		const totalArea = items.reduce((sum, b) => sum + (b.w + opts.gap) * (b.h + opts.gap), 0)
		limitWidth = Math.max(maxItemW, Math.ceil(Math.sqrt(totalArea) * 1.25))
	}
	let rowX = minX
	let rowY = minY
	let rowH = 0
	let rowCount = 0
	return items.map((b) => {
		const usedW = rowX - minX
		const exceedsCols = limitCols !== undefined && rowCount >= limitCols
		const exceedsWidth = limitWidth !== undefined && rowCount > 0 && usedW + b.w > limitWidth
		if (exceedsCols || exceedsWidth) {
			rowY += rowH + opts.gap
			rowX = minX
			rowH = 0
			rowCount = 0
		}
		const move = moveFor(b, rowX, rowY)
		rowX += b.w + opts.gap
		rowH = Math.max(rowH, b.h)
		rowCount++
		return move
	})
}
