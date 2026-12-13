// Pure, deterministic spatial browsing and Copycat/source handoff helpers.
// Shared between the browser Review UI (app/Review.tsx) and Node regression tests.

const DEFAULT_GAP = 64
const DEFAULT_WIDTH = 320
const DEFAULT_HEIGHT = 220
const CONTROL_CHARS = /[\x00-\x1f\x7f]/
const SCHEME_PREFIX = /^[a-zA-Z][a-zA-Z0-9+.-]*:/
const TRAVERSAL_SEGMENT = /(^|[\\/])\.\.([\\/]|$)/

/** Normalize { x, y, w, h } or { x, y, width, height } into { x, y, w, h }. */
export function normalizeBox(box) {
	if (!box || typeof box !== 'object') return null
	const x = box.x
	const y = box.y
	const w = typeof box.w === 'number' ? box.w : box.width
	const h = typeof box.h === 'number' ? box.h : box.height
	if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))) return null
	return {
		x: w < 0 ? x + w : x,
		y: h < 0 ? y + h : y,
		w: Math.abs(w),
		h: Math.abs(h),
	}
}

/** True when two axis-aligned boxes strictly overlap. */
export function boxesOverlap(a, b) {
	return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/**
 * Compute a deterministic, non-overlapping placement to the right of `sourceBox`,
 * shifting down when occupied by any box in `existingBoxes`.
 * @param {{ x: number; y: number; w?: number; h?: number; width?: number; height?: number }} sourceBox
 * @param {Array<{ x: number; y: number; w?: number; h?: number; width?: number; height?: number }>} [existingBoxes]
 * @param {{ gap?: number; width?: number; height?: number }} [options]
 */
export function placeBesideView(sourceBox, existingBoxes = [], { gap = DEFAULT_GAP, width = undefined, height = undefined } = {}) {
	const src = normalizeBox(sourceBox)
	if (!src) throw new TypeError('placeBesideView: sourceBox must have finite x, y, w/width, h/height')
	const safeGap = typeof gap === 'number' && Number.isFinite(gap) && gap >= 0 ? gap : DEFAULT_GAP
	const w = typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : (src.w || DEFAULT_WIDTH)
	const h = typeof height === 'number' && Number.isFinite(height) && height > 0 ? height : (src.h || DEFAULT_HEIGHT)
	const obstacles = Array.isArray(existingBoxes) ? existingBoxes.map(normalizeBox).filter(Boolean) : []

	const x = src.x + src.w + safeGap
	let y = src.y

	for (let step = 0; step <= obstacles.length + 1; step++) {
		const candidate = { x, y, w, h }
		const hits = obstacles.filter((box) => boxesOverlap(candidate, box))
		if (!hits.length) return candidate
		const maxBottom = Math.max(...hits.map((box) => box.y + box.h))
		y = maxBottom + safeGap
	}

	return { x, y, w, h }
}

/** Canonical pinned route key for a route or review artifact identifier. */
export function routeKeyFor(route) {
	if (typeof route !== 'string' || !route.trim()) {
		throw new TypeError('routeKeyFor: route must be a non-empty string')
	}
	const trimmed = route.trim()
	return trimmed.startsWith('route:') ? trimmed : `route:${trimmed}`
}

/**
 * Build a keyed Toucan flow arrow connecting a source route frame/card to an opened
 * destination route card while preserving pinned route identity.
 * @param {string} sourceRouteKey
 * @param {string} destRouteKey
 * @param {{ label?: string; trigger?: string }} [options]
 */
export function buildRouteFlowEdge(sourceRouteKey, destRouteKey, { label = undefined, trigger = undefined } = {}) {
	if (typeof sourceRouteKey !== 'string' || !sourceRouteKey.trim()) {
		throw new TypeError('buildRouteFlowEdge: sourceRouteKey must be a non-empty string')
	}
	if (typeof destRouteKey !== 'string' || !destRouteKey.trim()) {
		throw new TypeError('buildRouteFlowEdge: destRouteKey must be a non-empty string')
	}
	const from = sourceRouteKey.trim()
	const to = destRouteKey.trim()
	const resolvedTrigger = typeof trigger === 'string' && trigger.trim() ? trigger.trim() : 'open-beside'
	const resolvedLabel = typeof label === 'string'
		? label.trim()
		: resolvedTrigger === 'handoff'
			? 'handoff'
			: 'open beside'

	return {
		key: `edge:${from}->${to}`,
		from,
		to,
		label: resolvedLabel,
		trigger: resolvedTrigger,
		style: { color: 'blue', dash: 'solid', size: 's', route: 'elbow' },
		meta: {
			kind: 'spatial-browse-flow',
			sourceRouteKey: from,
			destRouteKey: to,
			trigger: resolvedTrigger,
			pinnedRouteIdentity: true,
		},
	}
}

/** Validate an external launch URL, allowing only http: and https: schemes. */
export function sanitizeHttpUrl(raw) {
	if (raw == null) return { ok: false, reason: 'empty', url: null }
	if (typeof raw !== 'string') return { ok: false, reason: 'invalid-type', url: null }
	const trimmed = raw.trim()
	if (!trimmed) return { ok: false, reason: 'empty', url: null }
	if (CONTROL_CHARS.test(trimmed)) return { ok: false, reason: 'control-chars', url: null }
	let parsed
	try {
		parsed = new URL(trimmed)
	} catch {
		return { ok: false, reason: 'malformed-url', url: null }
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		return { ok: false, reason: `unsupported-scheme:${parsed.protocol}`, url: null }
	}
	return { ok: true, reason: null, url: parsed.href }
}

/** Validate a source file reference for editor handoff (rejects URL schemes and traversal). */
export function sanitizeSourceFile(raw) {
	if (raw == null) return { ok: false, reason: 'empty', path: null }
	if (typeof raw !== 'string') return { ok: false, reason: 'invalid-type', path: null }
	const trimmed = raw.trim()
	if (!trimmed) return { ok: false, reason: 'empty', path: null }
	if (CONTROL_CHARS.test(trimmed)) return { ok: false, reason: 'control-chars', path: null }
	if (SCHEME_PREFIX.test(trimmed)) return { ok: false, reason: 'scheme-not-allowed', path: null }
	if (TRAVERSAL_SEGMENT.test(trimmed)) return { ok: false, reason: 'path-traversal', path: null }
	return { ok: true, reason: null, path: trimmed }
}

function normalizeViewport(viewport) {
	if (!viewport) return null
	if (typeof viewport === 'string') {
		const trimmed = viewport.trim()
		return trimmed ? { label: trimmed } : null
	}
	if (typeof viewport === 'object') {
		const width = typeof viewport.width === 'number' && Number.isFinite(viewport.width) && viewport.width > 0 ? Math.round(viewport.width) : null
		const height = typeof viewport.height === 'number' && Number.isFinite(viewport.height) && viewport.height > 0 ? Math.round(viewport.height) : null
		const label = typeof viewport.label === 'string' && viewport.label.trim()
			? viewport.label.trim()
			: width && height
				? `${width}x${height}`
				: null
		if (!label && !width && !height) return null
		return { ...(width != null && { width }), ...(height != null && { height }), ...(label && { label }) }
	}
	return null
}

function normalizeRevision(revision) {
	if (revision == null) return null
	if (typeof revision === 'number' && Number.isFinite(revision)) return { number: revision, label: `v${revision}` }
	if (typeof revision === 'string') {
		const trimmed = revision.trim()
		return trimmed ? { id: trimmed, label: trimmed } : null
	}
	if (typeof revision === 'object') {
		const id = typeof revision.id === 'string' && revision.id.trim() ? revision.id.trim() : null
		const number = typeof revision.number === 'number' && Number.isFinite(revision.number) ? revision.number : null
		const title = typeof revision.title === 'string' && revision.title.trim() ? revision.title.trim() : null
		const label = number != null ? `v${number}` : (id ?? title)
		if (!label) return null
		return { ...(id && { id }), ...(number != null && { number }), ...(title && { title }), label }
	}
	return null
}

function normalizeNotes(notes) {
	if (!Array.isArray(notes)) return []
	return notes
		.map((item) => {
			if (typeof item === 'string') {
				const text = item.trim()
				return text ? { text } : null
			}
			if (item && typeof item === 'object') {
				const text = typeof item.text === 'string' ? item.text.trim() : ''
				if (!text) return null
				const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : undefined
				const author = typeof item.author === 'string' && item.author.trim() ? item.author.trim() : undefined
				const closed = Boolean(item.closed ?? item.closedAt)
				return { ...(id && { id }), ...(author && { author }), text, ...(closed && { closed }) }
			}
			return null
		})
		.filter(Boolean)
}

/**
 * Generate a structured Copycat / live-app / editor handoff descriptor with
 * strictly validated http(s) launch URLs (rejecting javascript: and non-http(s) schemes).
 * @param {{ route?: string; viewport?: any; revision?: any; sourceFile?: string; copycatUrl?: string; appUrl?: string; notes?: any[] }} [input]
 */
export function buildHandoffCard({ route = undefined, viewport = undefined, revision = undefined, sourceFile = undefined, copycatUrl = undefined, appUrl = undefined, notes = undefined } = {}) {
	const cleanRoute = typeof route === 'string' && route.trim() ? route.trim() : 'untitled'
	const routeKey = routeKeyFor(cleanRoute)
	const key = `handoff:${routeKey}`
	const normalizedViewport = normalizeViewport(viewport)
	const normalizedRevision = normalizeRevision(revision)
	const normalizedNotes = normalizeNotes(notes)
	const rejected = []

	const copycatCheck = sanitizeHttpUrl(copycatUrl)
	if (!copycatCheck.ok && copycatCheck.reason !== 'empty') {
		rejected.push({ field: 'copycatUrl', reason: copycatCheck.reason, value: String(copycatUrl) })
	}

	const appCheck = sanitizeHttpUrl(appUrl)
	if (!appCheck.ok && appCheck.reason !== 'empty') {
		rejected.push({ field: 'appUrl', reason: appCheck.reason, value: String(appUrl) })
	}

	const sourceCheck = sanitizeSourceFile(sourceFile)
	if (!sourceCheck.ok && sourceCheck.reason !== 'empty') {
		rejected.push({ field: 'sourceFile', reason: sourceCheck.reason, value: String(sourceFile) })
	}

	const links = {
		copycat: copycatCheck.ok ? copycatCheck.url : null,
		app: appCheck.ok ? appCheck.url : null,
	}

	const actions = []
	if (links.copycat) actions.push({ kind: 'copycat', label: 'Open in Copycat', url: links.copycat })
	if (links.app) actions.push({ kind: 'app', label: 'Open live app', url: links.app })
	if (sourceCheck.ok) actions.push({ kind: 'editor', label: 'Open source file', sourceFile: sourceCheck.path })

	const headerParts = [cleanRoute]
	if (normalizedRevision?.label) headerParts.push(normalizedRevision.label)
	if (normalizedViewport?.label) headerParts.push(normalizedViewport.label)

	const lines = [`Handoff · ${headerParts.join(' · ')}`]
	if (sourceCheck.ok) lines.push(`Source: ${sourceCheck.path}`)
	if (links.copycat) lines.push(`Copycat: ${links.copycat}`)
	if (links.app) lines.push(`App: ${links.app}`)
	if (normalizedNotes.length) {
		lines.push(`Notes (${normalizedNotes.length}): ${normalizedNotes[0].text.slice(0, 100)}`)
	}

	return {
		kind: 'handoff-card',
		key,
		route: cleanRoute,
		routeKey,
		viewport: normalizedViewport,
		revision: normalizedRevision,
		sourceFile: sourceCheck.ok ? sourceCheck.path : null,
		notes: normalizedNotes,
		links,
		actions,
		rejected,
		text: lines.join('\n'),
		meta: {
			kind: 'handoff-card',
			route: cleanRoute,
			routeKey,
			pinnedRouteIdentity: true,
			...(normalizedRevision && { revision: normalizedRevision }),
			...(normalizedViewport && { viewport: normalizedViewport }),
			...(sourceCheck.ok && { sourceFile: sourceCheck.path }),
			...(links.copycat && { copycatUrl: links.copycat }),
			...(links.app && { appUrl: links.app }),
		},
	}
}
