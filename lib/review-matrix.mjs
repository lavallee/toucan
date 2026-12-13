// Pure, deterministic whole-app review matrix manifest validation, diffing,
// route × viewport layout computation, and Toucan Graph (TG) generation.

export const MATRIX_PROTOCOL = 'toucan.review-matrix/1'
export const DEFAULT_VIEWPORTS = Object.freeze([390, 1440])
export const MAX_VIEWPORTS = 16
export const MAX_ROUTES = 200

const KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:@/-]{0,159}$/
const PATH_TRAVERSAL_PATTERN = /(?:^|\/)\.\.(?:\/|$)/
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/
const LOCAL_CAPTURE_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const MIN_VIEWPORT = 100
const MAX_VIEWPORT = 8192

export class MatrixValidationError extends Error {
	constructor(message) {
		super(message)
		this.name = 'MatrixValidationError'
		this.status = 400
	}
}

const fail = (message) => {
	throw new MatrixValidationError(message)
}

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function requireString(value, label, limit) {
	if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) {
		fail(`${label} must be a non-empty string up to ${limit} characters`)
	}
	return value.trim()
}

function optionalString(value, label, limit) {
	if (value === undefined || value === null || value === '') return null
	return requireString(value, label, limit)
}

function requireKey(value, label) {
	if (typeof value !== 'string' || !KEY_PATTERN.test(value) || PATH_TRAVERSAL_PATTERN.test(value)) {
		fail(`invalid ${label}: expected key matching ${KEY_PATTERN} without path traversal`)
	}
	return value
}

function hasPathTraversal(pathValue) {
	if (pathValue.includes('\\') || PATH_TRAVERSAL_PATTERN.test(pathValue)) return true
	let decoded
	try {
		decoded = decodeURIComponent(pathValue)
	} catch {
		return true
	}
	return decoded.includes('\\') || PATH_TRAVERSAL_PATTERN.test(decoded)
}

function validateHttpUrl(value, label) {
	if (CONTROL_CHAR_PATTERN.test(value)) {
		fail(`${label} must not contain control characters`)
	}
	let parsed
	try {
		parsed = new URL(value)
	} catch {
		fail(`${label} must be a valid http or https URL`)
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		fail(`${label} must use http or https scheme`)
	}
	if (parsed.username || parsed.password) {
		fail(`${label} must not contain embedded credentials`)
	}
	return parsed.href
}

function buildAllowedOriginSet(allowedOrigins) {
	const set = new Set()
	if (!Array.isArray(allowedOrigins)) return set
	for (const entry of allowedOrigins) {
		if (typeof entry !== 'string') continue
		try {
			const parsed = new URL(entry.trim())
			if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password) {
				set.add(parsed.origin)
			}
		} catch {}
	}
	return set
}

function validateCaptureUrl(value, label, opts = {}) {
	if (CONTROL_CHAR_PATTERN.test(value)) {
		fail(`${label} must not contain control characters`)
	}
	if (value.startsWith('/')) {
		if (value.startsWith('//') || !value.startsWith('/api/')) {
			fail(`${label} must be an authenticated /api/... review path`)
		}
		const pathOnly = value.split(/[?#]/, 1)[0]
		if (hasPathTraversal(pathOnly)) {
			fail(`${label} must not contain path traversal segments`)
		}
		let parsed
		try {
			parsed = new URL(value, 'http://toucan.invalid')
		} catch {
			fail(`${label} must be a valid /api/... review path`)
		}
		if (parsed.origin !== 'http://toucan.invalid' || !parsed.pathname.startsWith('/api/')) {
			fail(`${label} must be an authenticated /api/... review path`)
		}
		return value
	}

	let parsed
	try {
		parsed = new URL(value)
	} catch {
		fail(`${label} must be an authenticated /api/... path or valid http/https review URL`)
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		fail(`${label} must reference an authenticated review URL (scheme "${parsed.protocol}" is not allowed)`)
	}
	if (parsed.username || parsed.password) {
		fail(`${label} must not contain embedded credentials`)
	}
	const rawPath = value.slice(parsed.origin.length).split(/[?#]/, 1)[0]
	if (hasPathTraversal(rawPath) || hasPathTraversal(parsed.pathname)) {
		fail(`${label} must not contain path traversal segments`)
	}
	const host = parsed.hostname.toLowerCase()
	const allowedOrigins = buildAllowedOriginSet(opts.allowedOrigins)
	const isLocalOrigin = parsed.protocol === 'http:' && LOCAL_CAPTURE_HOSTS.has(host)
	if (!isLocalOrigin && !allowedOrigins.has(parsed.origin)) {
		fail(`${label} origin "${parsed.origin}" is not allowed; use a relative /api/... review path`)
	}
	if (!parsed.pathname.startsWith('/api/')) {
		fail(`${label} must reference an authenticated /api/... review path`)
	}
	return parsed.href
}

function requirePositiveNumber(value, label) {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		fail(`${label} must be a positive finite number`)
	}
	return value
}

function clamp(value, min, max) {
	return Math.min(max, Math.max(min, value))
}

function shortId(value, len = 8) {
	return value.length <= len ? value : value.slice(0, len)
}

function reviewImageUrlFor(canvas, revisionId) {
	return `/api/canvases/${encodeURIComponent(canvas)}/review/${encodeURIComponent(revisionId)}/image`
}

/**
 * Parse and validate a build-linked capture manifest.
 * Returns a normalized, deterministic plain-object manifest.
 */
export function parseMatrixManifest(input, opts = {}) {
	if (!isPlainObject(input)) fail('matrix manifest must be a JSON object')
	if (input.protocol !== undefined && input.protocol !== MATRIX_PROTOCOL) {
		fail(`expected protocol ${MATRIX_PROTOCOL}`)
	}

	if (!isPlainObject(input.build)) fail('manifest.build must be an object')
	const commit = requireString(input.build.commit, 'build.commit', 128)
	const branch = optionalString(input.build.branch, 'build.branch', 200)
	const rawBuildUrl = optionalString(input.build.url, 'build.url', 2000)
	const buildUrl = rawBuildUrl ? validateHttpUrl(rawBuildUrl, 'build.url') : null
	let timestamp = null
	if (input.build.timestamp !== undefined && input.build.timestamp !== null && input.build.timestamp !== '') {
		const rawTs = requireString(input.build.timestamp, 'build.timestamp', 64)
		const parsed = Date.parse(rawTs)
		if (Number.isNaN(parsed)) fail('build.timestamp must be a valid ISO-8601 timestamp')
		timestamp = new Date(parsed).toISOString()
	}

	if (!Array.isArray(input.viewports) || input.viewports.length === 0) {
		fail('manifest.viewports must be a non-empty array of integer widths')
	}
	if (input.viewports.length > MAX_VIEWPORTS) {
		fail(`manifest.viewports cannot exceed ${MAX_VIEWPORTS} entries`)
	}
	const viewports = []
	const seenViewports = new Set()
	for (const vp of input.viewports) {
		if (!Number.isInteger(vp) || vp < MIN_VIEWPORT || vp > MAX_VIEWPORT) {
			fail(`viewport width must be an integer between ${MIN_VIEWPORT} and ${MAX_VIEWPORT}`)
		}
		if (seenViewports.has(vp)) fail(`duplicate viewport width: ${vp}`)
		seenViewports.add(vp)
		viewports.push(vp)
	}

	if (!Array.isArray(input.routes) || input.routes.length === 0) {
		fail('manifest.routes must be a non-empty array')
	}
	if (input.routes.length > MAX_ROUTES) {
		fail(`manifest.routes cannot exceed ${MAX_ROUTES} entries`)
	}
	const seenRoutes = new Set()
	const routes = input.routes.map((rawRoute, idx) => {
		if (!isPlainObject(rawRoute)) fail(`routes[${idx}] must be an object`)
		const id = requireKey(rawRoute.id, `routes[${idx}].id`)
		if (seenRoutes.has(id)) fail(`duplicate route id: ${id}`)
		seenRoutes.add(id)
		const path = requireString(rawRoute.path, `routes[${idx}].path`, 500)
		const label = optionalString(rawRoute.label, `routes[${idx}].label`, 160) ?? path

		if (!isPlainObject(rawRoute.captures)) fail(`routes[${idx}].captures must be an object`)
		const captureEntries = Object.entries(rawRoute.captures)
		if (captureEntries.length === 0) fail(`routes[${idx}].captures must include at least one viewport capture`)

		const captures = {}
		for (const [vpKey, rawCap] of captureEntries) {
			const vpNum = Number(vpKey)
			if (!Number.isInteger(vpNum) || String(vpNum) !== vpKey || !seenViewports.has(vpNum)) {
				fail(`routes[${idx}].captures["${vpKey}"] is not in manifest.viewports`)
			}
			if (!isPlainObject(rawCap)) fail(`routes[${idx}].captures["${vpKey}"] must be an object`)
			const revisionId = requireKey(rawCap.revisionId, `routes[${idx}].captures["${vpKey}"].revisionId`)
			let url = optionalString(rawCap.url, `routes[${idx}].captures["${vpKey}"].url`, 2000)
			if (!url && typeof opts.canvas === 'string' && opts.canvas) {
				url = reviewImageUrlFor(opts.canvas, revisionId)
			}
			if (!url) fail(`routes[${idx}].captures["${vpKey}"].url is required`)
			url = validateCaptureUrl(url, `routes[${idx}].captures["${vpKey}"].url`, opts)
			const w = requirePositiveNumber(rawCap.w, `routes[${idx}].captures["${vpKey}"].w`)
			const h = requirePositiveNumber(rawCap.h, `routes[${idx}].captures["${vpKey}"].h`)
			const digest = optionalString(rawCap.digest, `routes[${idx}].captures["${vpKey}"].digest`, 128)
			let capturedAt = null
			if (rawCap.capturedAt !== undefined && rawCap.capturedAt !== null && rawCap.capturedAt !== '') {
				const rawAt = requireString(rawCap.capturedAt, `routes[${idx}].captures["${vpKey}"].capturedAt`, 64)
				const parsed = Date.parse(rawAt)
				if (Number.isNaN(parsed)) fail(`routes[${idx}].captures["${vpKey}"].capturedAt must be a valid timestamp`)
				capturedAt = new Date(parsed).toISOString()
			}
			captures[vpKey] = {
				revisionId,
				url,
				w,
				h,
				...(digest ? { digest } : {}),
				...(capturedAt ? { capturedAt } : {}),
			}
		}

		if (opts.requireAllViewports) {
			for (const vp of viewports) {
				if (!captures[String(vp)]) fail(`routes[${idx}] (${id}) is missing capture for viewport ${vp}`)
			}
		}

		return { id, path, label, captures }
	})

	return {
		protocol: MATRIX_PROTOCOL,
		build: {
			commit,
			...(branch ? { branch } : {}),
			...(buildUrl ? { url: buildUrl } : {}),
			...(timestamp ? { timestamp } : {}),
		},
		viewports,
		routes,
	}
}

export const validateMatrixManifest = parseMatrixManifest

/**
 * Compare two build-linked manifests and return deterministic diff metadata
 * across routes and viewport cells.
 */
export function diffMatrixManifests(beforeInput, afterInput, opts = {}) {
	const before = parseMatrixManifest(beforeInput, opts)
	const after = parseMatrixManifest(afterInput, opts)

	const viewports = [...new Set([...before.viewports, ...after.viewports])].sort((a, b) => a - b)
	const beforeRoutes = new Map(before.routes.map((r) => [r.id, r]))
	const afterRoutes = new Map(after.routes.map((r) => [r.id, r]))
	const orderedIds = [
		...after.routes.map((r) => r.id),
		...before.routes.filter((r) => !afterRoutes.has(r.id)).map((r) => r.id),
	]

	const summary = {
		totalCells: 0,
		changed: 0,
		unchanged: 0,
		added: 0,
		removed: 0,
		routesAdded: 0,
		routesRemoved: 0,
		routesChanged: 0,
		routesUnchanged: 0,
	}

	const routes = orderedIds.map((id) => {
		const bRoute = beforeRoutes.get(id) ?? null
		const aRoute = afterRoutes.get(id) ?? null
		const vpDiffs = {}
		let anyCellChanged = false

		for (const vp of viewports) {
			const vpKey = String(vp)
			const bCap = bRoute?.captures[vpKey] ?? null
			const aCap = aRoute?.captures[vpKey] ?? null
			let status = 'missing'
			let sizeDelta = null

			if (!bCap && aCap) {
				status = 'added'
				summary.added++
				summary.totalCells++
				anyCellChanged = true
			} else if (bCap && !aCap) {
				status = 'removed'
				summary.removed++
				summary.totalCells++
				anyCellChanged = true
			} else if (bCap && aCap) {
				summary.totalCells++
				sizeDelta = { dw: aCap.w - bCap.w, dh: aCap.h - bCap.h }
				const changed = bCap.revisionId !== aCap.revisionId
					|| bCap.url !== aCap.url
					|| bCap.w !== aCap.w
					|| bCap.h !== aCap.h
					|| (bCap.digest && aCap.digest && bCap.digest !== aCap.digest)
				if (changed) {
					status = 'changed'
					summary.changed++
					anyCellChanged = true
				} else {
					status = 'unchanged'
					summary.unchanged++
				}
			}

			vpDiffs[vpKey] = {
				viewport: vp,
				status,
				before: bCap,
				after: aCap,
				sizeDelta,
			}
		}

		let routeStatus
		if (!bRoute && aRoute) {
			routeStatus = 'added'
			summary.routesAdded++
		} else if (bRoute && !aRoute) {
			routeStatus = 'removed'
			summary.routesRemoved++
		} else if (anyCellChanged || bRoute.path !== aRoute.path) {
			routeStatus = 'changed'
			summary.routesChanged++
		} else {
			routeStatus = 'unchanged'
			summary.routesUnchanged++
		}

		return {
			id,
			path: aRoute?.path ?? bRoute.path,
			label: aRoute?.label ?? bRoute.label,
			status: routeStatus,
			viewports: vpDiffs,
		}
	})

	return {
		protocol: MATRIX_PROTOCOL,
		sameBuild: before.build.commit === after.build.commit,
		before: before.build,
		after: after.build,
		viewports,
		summary,
		routes,
	}
}

function columnWidthFor(viewport) {
	if (viewport <= 480) return 240
	if (viewport <= 960) return 340
	return 440
}

function cardHeightFor(capture, colWidth) {
	if (!capture) return 200
	return Math.round(clamp((capture.h / capture.w) * colWidth, 160, 360))
}

function cardStyleFor(status) {
	switch (status) {
		case 'changed':
			return { geo: 'rectangle', color: 'orange', fill: 'semi', dash: 'solid', size: 's', align: 'start', valign: 'start' }
		case 'added':
			return { geo: 'rectangle', color: 'green', fill: 'semi', dash: 'solid', size: 's', align: 'start', valign: 'start' }
		case 'removed':
		case 'missing':
			return { geo: 'rectangle', color: 'grey', fill: 'none', dash: 'dashed', size: 's', align: 'start', valign: 'start' }
		default:
			return { geo: 'rectangle', color: 'black', fill: 'semi', dash: 'solid', size: 's', align: 'start', valign: 'start' }
	}
}

/**
 * Compute a deterministic keyed route × viewport matrix layout.
 */
export function computeMatrixLayout(input, opts = {}) {
	const manifest = parseMatrixManifest(input, opts)
	const diff = opts.previous ? diffMatrixManifests(opts.previous, manifest, opts) : null
	const diffByRoute = diff ? new Map(diff.routes.map((r) => [r.id, r])) : null

	const prefix = typeof opts.prefix === 'string' && opts.prefix ? opts.prefix : 'matrix:'
	const originX = Number.isFinite(opts.originX) ? Math.round(opts.originX) : 0
	const originY = Number.isFinite(opts.originY) ? Math.round(opts.originY) : 0
	const headerHeight = 96
	const headerGap = 40
	const routePadding = 28
	const routeGapY = 56
	const cardGapX = 32

	const columns = []
	let colOffsetX = routePadding
	for (const vp of manifest.viewports) {
		const w = columnWidthFor(vp)
		columns.push({ viewport: vp, key: String(vp), offsetX: colOffsetX, w })
		colOffsetX += w + cardGapX
	}
	const matrixWidth = Math.max(480, colOffsetX - cardGapX + routePadding)

	const build = manifest.build
	const headerLines = [
		`Review Matrix · ${shortId(build.commit, 10)}${build.branch ? ` (${build.branch})` : ''}`,
		`${manifest.routes.length} routes × ${manifest.viewports.length} viewports (${manifest.viewports.map((v) => `${v}px`).join(' / ')})`,
	]
	if (build.url) headerLines.push(build.url)
	if (build.timestamp) headerLines.push(build.timestamp)
	if (diff) {
		const s = diff.summary
		headerLines.push(`vs ${shortId(diff.before.commit, 10)}: ${s.changed} changed, ${s.added} added, ${s.removed} removed, ${s.unchanged} unchanged`)
	}

	const header = {
		key: `${prefix}header`,
		text: headerLines.join('\n'),
		box: { x: originX, y: originY, w: matrixWidth, h: headerHeight },
		style: { geo: 'rectangle', color: 'blue', fill: 'semi', dash: 'solid', size: 's', align: 'start', valign: 'start' },
		meta: {
			kind: 'review-matrix-header',
			protocol: MATRIX_PROTOCOL,
			build,
			viewports: manifest.viewports,
			routeCount: manifest.routes.length,
			...(diff ? { diff: { before: diff.before, after: diff.after, sameBuild: diff.sameBuild, summary: diff.summary } } : {}),
		},
	}

	const groups = []
	const cards = []
	let cursorY = originY + headerHeight + headerGap

	for (const route of manifest.routes) {
		const routeKey = `${prefix}route:${route.id}`
		const routeDiff = diffByRoute?.get(route.id) ?? null
		const heights = columns.map((col) => cardHeightFor(route.captures[col.key], col.w))
		const rowCardHeight = Math.max(...heights, 160)
		const frameHeight = rowCardHeight + routePadding * 2
		const frameLabel = route.label === route.path ? route.label : `${route.label} (${route.path})`

		groups.push({
			key: routeKey,
			label: frameLabel,
			box: { x: originX, y: cursorY, w: matrixWidth, h: frameHeight },
			meta: {
				kind: 'review-matrix-route',
				routeId: route.id,
				path: route.path,
				label: route.label,
				buildCommit: build.commit,
				...(routeDiff ? { diffStatus: routeDiff.status } : {}),
			},
		})

		for (let i = 0; i < columns.length; i++) {
			const col = columns[i]
			const cap = route.captures[col.key] ?? null
			const cellDiff = routeDiff?.viewports[col.key] ?? null
			const status = cap ? (cellDiff?.status ?? 'present') : 'missing'
			const cardKey = `${prefix}cell:${route.id}:${col.viewport}`
			const cardH = heights[i]

			const lines = [
				`${route.label} · ${col.viewport}px`,
				route.path,
			]
			if (cap) {
				lines.push(`${cap.w}×${cap.h} · rev ${shortId(cap.revisionId, 12)}`)
				if (cellDiff && cellDiff.status !== 'unchanged') {
					lines.push(`[${cellDiff.status.toUpperCase()}${cellDiff.before ? ` from ${shortId(cellDiff.before.revisionId, 8)}` : ''}]`)
				}
			} else {
				lines.push('missing capture')
			}

			cards.push({
				key: cardKey,
				group: routeKey,
				text: lines.join('\n'),
				box: {
					x: originX + col.offsetX,
					y: cursorY + routePadding,
					w: col.w,
					h: cardH,
				},
				style: cardStyleFor(status),
				meta: {
					kind: 'review-matrix-capture',
					routeId: route.id,
					routePath: route.path,
					viewport: col.viewport,
					buildCommit: build.commit,
					revisionId: cap?.revisionId ?? null,
					reviewImageUrl: cap?.url ?? null,
					w: cap?.w ?? null,
					h: cap?.h ?? null,
					...(cap?.digest ? { digest: cap.digest } : {}),
					...(cap?.capturedAt ? { capturedAt: cap.capturedAt } : {}),
					...(cellDiff ? { diff: cellDiff } : {}),
				},
			})
		}

		cursorY += frameHeight + routeGapY
	}

	return {
		protocol: MATRIX_PROTOCOL,
		manifest,
		diff,
		bounds: {
			x: originX,
			y: originY,
			w: matrixWidth,
			h: cursorY - originY - routeGapY,
		},
		columns,
		header,
		groups,
		cards,
	}
}

/**
 * Build a valid Toucan Graph (TG) for a build-linked review matrix,
 * ready for `toucan import` / `draw` / `applyGraph`.
 */
export function buildMatrixGraph(manifest, opts = {}) {
	const layout = computeMatrixLayout(manifest, opts)
	return {
		tg: 1,
		groups: layout.groups,
		nodes: [layout.header, ...layout.cards],
		edges: [],
	}
}
