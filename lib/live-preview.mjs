// Opt-in live interactive preview frame logic: strict cooperating local dev origin validation,
// single-active-frame state controller, and X-Frame-Options / CSP frame-ancestors preflight.
// Pure, deterministic, zero Node-only dependencies (safe for browser and Node tests).

/** Sandbox permissions for cooperating local dev preview iframes. */
export const LIVE_PREVIEW_SANDBOX = 'allow-scripts allow-same-origin allow-forms'

/** Preset viewport widths for responsive live previewing. */
export const LIVE_PREVIEW_VIEWPORTS = Object.freeze({
	mobile: Object.freeze({ id: 'mobile', label: 'Mobile', width: 390, height: 844 }),
	desktop: Object.freeze({ id: 'desktop', label: 'Desktop', width: 1440, height: 900 }),
})

export const DEFAULT_VIEWPORT = 'desktop'

const LOCAL_DEV_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const ALLOWED_SCHEMES = new Set(['http:', 'https:'])
const OPEN_IN_NEW_TAB = 'open-in-new-tab'

function parseHttpOrigin(raw) {
	if (typeof raw !== 'string' && !(raw instanceof URL)) return null
	const text = typeof raw === 'string' ? raw.trim() : raw.href
	if (!text) return null
	try {
		const parsed = new URL(text)
		if (!ALLOWED_SCHEMES.has(parsed.protocol)) return null
		if (parsed.username || parsed.password) return null
		return parsed
	} catch {
		return null
	}
}

function buildAllowlistSet(extraAllowlist) {
	const allowed = new Set()
	if (!extraAllowlist) return allowed
	for (const entry of extraAllowlist) {
		const parsed = parseHttpOrigin(entry)
		if (parsed) allowed.add(parsed.origin)
	}
	return allowed
}

/**
 * Strict cooperating local dev origin validator.
 * Allows ONLY explicit local dev origins (`http://localhost:*`, `http://127.0.0.1:*`, `http://[::1]:*`)
 * or explicitly allowlisted `http:`/`https:` origins.
 * Rejects `file:`, `javascript:`, `data:`, embedded credentials, and arbitrary external origins by default.
 */
export function validatePreviewOrigin(url, extraAllowlist = []) {
	if (typeof url !== 'string' && !(url instanceof URL)) {
		return {
			ok: false,
			code: 'invalid_url',
			origin: null,
			url: null,
			allowlisted: false,
			reason: 'Preview URL must be a non-empty URL string.',
			fallbackAction: null,
		}
	}

	const raw = typeof url === 'string' ? url.trim() : url.href
	if (!raw) {
		return {
			ok: false,
			code: 'invalid_url',
			origin: null,
			url: null,
			allowlisted: false,
			reason: 'Preview URL must be a non-empty URL string.',
			fallbackAction: null,
		}
	}

	let parsed
	try {
		parsed = new URL(raw)
	} catch {
		return {
			ok: false,
			code: 'invalid_url',
			origin: null,
			url: null,
			allowlisted: false,
			reason: 'Preview URL could not be parsed.',
			fallbackAction: null,
		}
	}

	if (!ALLOWED_SCHEMES.has(parsed.protocol)) {
		return {
			ok: false,
			code: 'disallowed_protocol',
			origin: null,
			url: null,
			allowlisted: false,
			reason: `Protocol "${parsed.protocol}" is not allowed for live preview.`,
			fallbackAction: null,
		}
	}

	if (parsed.username || parsed.password) {
		return {
			ok: false,
			code: 'credentials_not_allowed',
			origin: parsed.origin,
			url: null,
			allowlisted: false,
			reason: 'URLs with embedded credentials are not allowed in live preview.',
			fallbackAction: null,
		}
	}

	const host = parsed.hostname.toLowerCase()
	if (parsed.protocol === 'http:' && LOCAL_DEV_HOSTS.has(host)) {
		return {
			ok: true,
			code: 'ok',
			origin: parsed.origin,
			url: parsed.href,
			allowlisted: false,
			reason: null,
			fallbackAction: null,
		}
	}

	const allowlist = buildAllowlistSet(extraAllowlist)
	if (allowlist.has(parsed.origin)) {
		return {
			ok: true,
			code: 'ok',
			origin: parsed.origin,
			url: parsed.href,
			allowlisted: true,
			reason: null,
			fallbackAction: null,
		}
	}

	return {
		ok: false,
		code: 'disallowed_origin',
		origin: parsed.origin,
		url: parsed.href,
		allowlisted: false,
		reason: `Origin "${parsed.origin}" is not a cooperating local dev origin. Open in new tab instead.`,
		fallbackAction: OPEN_IN_NEW_TAB,
	}
}

function collectHeaderValues(headers, targetName) {
	if (!headers) return []
	const lower = targetName.toLowerCase()
	const values = []

	const pushValue = (val) => {
		if (val == null) return
		if (Array.isArray(val)) {
			for (const item of val) pushValue(item)
			return
		}
		const str = String(val).trim()
		if (str) values.push(str)
	}

	if (typeof headers.forEach === 'function' && !(headers instanceof Array)) {
		headers.forEach((value, key) => {
			if (String(key).toLowerCase() === lower) pushValue(value)
		})
		return values
	}

	if (Array.isArray(headers)) {
		for (const entry of headers) {
			if (!Array.isArray(entry) || entry.length < 2) continue
			if (String(entry[0]).toLowerCase() === lower) pushValue(entry[1])
		}
		return values
	}

	if (typeof headers === 'object') {
		for (const [key, value] of Object.entries(headers)) {
			if (key.toLowerCase() === lower) pushValue(value)
		}
	}

	return values
}

function parseCspFrameAncestors(cspHeaderValues) {
	const directives = []
	for (const header of cspHeaderValues) {
		// Multiple CSP policies may be comma-separated in a single header value.
		const policies = header.split(',')
		for (const policy of policies) {
			const parts = policy.split(';')
			for (const part of parts) {
				const trimmed = part.trim()
				if (!trimmed) continue
				const tokens = trimmed.split(/\s+/)
				if (tokens[0].toLowerCase() === 'frame-ancestors') {
					directives.push({
						raw: trimmed,
						sources: tokens.slice(1).map((t) => t.trim()).filter(Boolean),
					})
				}
			}
		}
	}
	return directives
}

function normalizeOrigin(origin) {
	if (!origin) return null
	const parsed = parseHttpOrigin(origin)
	return parsed ? parsed.origin : null
}

function sourceMatchesHost(source, hostUrl, targetOrigin) {
	const lower = source.toLowerCase()
	if (lower === '*') return true
	if (lower === "'none'") return false
	if (lower === "'self'") {
		return Boolean(hostUrl && targetOrigin && hostUrl.origin === targetOrigin)
	}
	if (lower.endsWith(':') && !lower.includes('//')) {
		return Boolean(hostUrl && hostUrl.protocol === lower)
	}
	if (!hostUrl) return false

	// Wildcard port support (e.g., http://localhost:*)
	if (lower.endsWith(':*')) {
		const prefix = lower.slice(0, -2)
		const parsedPrefix = parseHttpOrigin(prefix)
		if (parsedPrefix) {
			return hostUrl.protocol === parsedPrefix.protocol && hostUrl.hostname === parsedPrefix.hostname
		}
	}

	// Wildcard subdomain support (e.g., https://*.example.com)
	const wildcardMatch = lower.match(/^(https?:\/\/)?\*\.([^/:]+)(?::(\d+|\*))?$/)
	if (wildcardMatch) {
		const [, proto, domain, port] = wildcardMatch
		if (proto && `${hostUrl.protocol}//` !== proto) return false
		const hostMatches = hostUrl.hostname.endsWith(`.${domain}`)
		if (!hostMatches) return false
		if (!port || port === '*') return true
		const effectivePort = hostUrl.port || (hostUrl.protocol === 'https:' ? '443' : '80')
		return effectivePort === port
	}

	const parsedSource = parseHttpOrigin(lower.includes('://') ? lower : `${hostUrl.protocol}//${lower}`)
	if (parsedSource) {
		return hostUrl.origin === parsedSource.origin
	}

	return false
}

/**
 * Inspects `X-Frame-Options` and `Content-Security-Policy` (`frame-ancestors`) headers
 * to detect framing blockers before or during live preview activation.
 * Returns a deterministic preflight result with an actionable fallback reason ("Open in new tab").
 */
export function checkFrameability(headers, options = {}) {
	const opts = typeof options === 'string' ? { hostOrigin: options } : options ?? {}
	const hostUrl = parseHttpOrigin(opts.hostOrigin)
	const targetOrigin = normalizeOrigin(opts.targetOrigin)

	const cspValues = collectHeaderValues(headers, 'content-security-policy')
	const frameAncestorsList = parseCspFrameAncestors(cspValues)

	// Per W3C CSP spec, `frame-ancestors` obsoletes `X-Frame-Options` when present.
	if (frameAncestorsList.length > 0) {
		for (const directive of frameAncestorsList) {
			const sources = directive.sources
			if (sources.length === 0 || sources.some((s) => s.toLowerCase() === "'none'")) {
				return {
					frameable: false,
					blocker: 'content-security-policy',
					directive: directive.raw,
					code: 'csp_frame_ancestors_none',
					reason: `Blocked by Content-Security-Policy (${directive.raw}). Open in new tab instead.`,
					fallbackAction: OPEN_IN_NEW_TAB,
				}
			}

			const allowed = sources.some((s) => sourceMatchesHost(s, hostUrl, targetOrigin))
			if (!allowed) {
				return {
					frameable: false,
					blocker: 'content-security-policy',
					directive: directive.raw,
					code: 'csp_frame_ancestors_blocked',
					reason: `Blocked by Content-Security-Policy (${directive.raw}). Open in new tab instead.`,
					fallbackAction: OPEN_IN_NEW_TAB,
				}
			}
		}

		return {
			frameable: true,
			blocker: null,
			directive: frameAncestorsList.map((d) => d.raw).join('; '),
			code: 'ok',
			reason: null,
			fallbackAction: null,
		}
	}

	const xfoValues = collectHeaderValues(headers, 'x-frame-options')
	for (const raw of xfoValues) {
		const tokens = raw.split(',').map((t) => t.trim()).filter(Boolean)
		for (const token of tokens) {
			const upper = token.toUpperCase()
			if (upper === 'DENY') {
				return {
					frameable: false,
					blocker: 'x-frame-options',
					directive: token,
					code: 'x_frame_options_deny',
					reason: 'Blocked by X-Frame-Options: DENY. Open in new tab instead.',
					fallbackAction: OPEN_IN_NEW_TAB,
				}
			}
			if (upper === 'SAMEORIGIN') {
				if (hostUrl && targetOrigin && hostUrl.origin === targetOrigin) continue
				return {
					frameable: false,
					blocker: 'x-frame-options',
					directive: token,
					code: 'x_frame_options_sameorigin',
					reason: 'Blocked by X-Frame-Options: SAMEORIGIN. Open in new tab instead.',
					fallbackAction: OPEN_IN_NEW_TAB,
				}
			}
			if (upper.startsWith('ALLOW-FROM')) {
				const allowedUri = token.slice('ALLOW-FROM'.length).trim()
				const allowedOrigin = normalizeOrigin(allowedUri)
				if (hostUrl && allowedOrigin && hostUrl.origin === allowedOrigin) continue
				return {
					frameable: false,
					blocker: 'x-frame-options',
					directive: token,
					code: 'x_frame_options_allow_from',
					reason: `Blocked by X-Frame-Options: ${token}. Open in new tab instead.`,
					fallbackAction: OPEN_IN_NEW_TAB,
				}
			}
		}
	}

	return {
		frameable: true,
		blocker: null,
		directive: null,
		code: 'ok',
		reason: null,
		fallbackAction: null,
	}
}

function resolveViewport(viewport) {
	if (viewport && typeof viewport === 'string' && viewport in LIVE_PREVIEW_VIEWPORTS) {
		return LIVE_PREVIEW_VIEWPORTS[viewport]
	}
	return LIVE_PREVIEW_VIEWPORTS[DEFAULT_VIEWPORT]
}

/**
 * Single-active-frame controller for opt-in live previews.
 * Enforces at most ONE active live preview frame at a time: activating a new route/viewport
 * automatically deactivates the previous one so heavy iframes never multiply beside static cards.
 */
export function createLivePreviewState(initialOptions = {}) {
	const defaultAllowlist = Array.isArray(initialOptions.extraAllowlist) ? [...initialOptions.extraAllowlist] : []
	let active = null
	let blocked = null
	let activationCount = 0
	let snapshot = Object.freeze({ active: null, blocked: null, activationCount: 0 })
	const listeners = new Set()

	function emit() {
		snapshot = Object.freeze({
			active: active ? Object.freeze({ ...active }) : null,
			blocked: blocked ? Object.freeze({ ...blocked }) : null,
			activationCount,
		})
		for (const listener of listeners) listener(snapshot)
	}

	return {
		/** Returns the current immutable state snapshot (compatible with useSyncExternalStore). */
		getState: () => snapshot,

		/** Returns the currently active frame descriptor, or null when inactive. */
		getActive: () => snapshot.active,

		/** Returns true iff the given frame id or URL is currently active. */
		isActive: (idOrUrl) => Boolean(active && (active.id === idOrUrl || active.url === idOrUrl)),

		/**
		 * Explicitly activate a live preview frame.
		 * Automatically deactivates any previously active frame so at most one iframe exists.
		 */
		activate({ id, url, title, viewport, headers, hostOrigin, extraAllowlist } = {}) {
			const allowlist = extraAllowlist ?? defaultAllowlist
			const validation = validatePreviewOrigin(url, allowlist)
			const vp = resolveViewport(viewport)
			const frameId = id ?? validation.url ?? validation.origin ?? 'live-preview'

			if (!validation.ok) {
				const hadState = active !== null || blocked !== null
				active = null
				blocked = {
					id: frameId,
					url: validation.url,
					origin: validation.origin,
					title: title || validation.origin || 'Live preview',
					code: validation.code,
					reason: validation.reason,
					fallbackAction: validation.fallbackAction,
				}
				if (hadState || blocked) emit()
				return {
					ok: false,
					code: validation.code,
					reason: validation.reason,
					fallbackAction: validation.fallbackAction,
					active: null,
					blocked: snapshot.blocked,
				}
			}

			const normalizedHostOrigin = normalizeOrigin(hostOrigin)
			if (normalizedHostOrigin && validation.origin === normalizedHostOrigin) {
				active = null
				blocked = {
					id: frameId,
					url: validation.url,
					origin: validation.origin,
					title: title || validation.origin || 'Live preview',
					code: 'self_framing_not_allowed',
					reason: `Origin "${validation.origin}" matches the host origin; self-framing is not allowed. Open in new tab instead.`,
					fallbackAction: OPEN_IN_NEW_TAB,
				}
				emit()
				return {
					ok: false,
					code: blocked.code,
					reason: blocked.reason,
					fallbackAction: blocked.fallbackAction,
					active: null,
					blocked: snapshot.blocked,
				}
			}

			const frameability = headers
				? checkFrameability(headers, { hostOrigin, targetOrigin: validation.origin })
				: null

			activationCount += 1
			blocked = null
			active = {
				id: frameId,
				url: validation.url,
				origin: validation.origin,
				title: title || validation.origin,
				viewport: vp.id,
				width: vp.width,
				height: vp.height,
				activationSeq: activationCount,
				frameability,
			}
			emit()

			return {
				ok: true,
				code: frameability && !frameability.frameable ? frameability.code : 'ok',
				reason: frameability && !frameability.frameable ? frameability.reason : null,
				fallbackAction: frameability && !frameability.frameable ? frameability.fallbackAction : null,
				active: snapshot.active,
				blocked: null,
			}
		},

		/** Switch the active frame's viewport width (`mobile` 390px / `desktop` 1440px). */
		setViewport(viewport) {
			if (!active || !(viewport in LIVE_PREVIEW_VIEWPORTS)) return snapshot
			const vp = LIVE_PREVIEW_VIEWPORTS[viewport]
			if (active.viewport === vp.id) return snapshot
			active = { ...active, viewport: vp.id, width: vp.width, height: vp.height }
			emit()
			return snapshot
		},

		/** Attach or update a header preflight result on the active frame. */
		setFrameability(frameabilityOrHeaders, hostOrigin) {
			if (!active) return snapshot
			const result =
				frameabilityOrHeaders && typeof frameabilityOrHeaders === 'object' && 'frameable' in frameabilityOrHeaders
					? frameabilityOrHeaders
					: checkFrameability(frameabilityOrHeaders, { hostOrigin, targetOrigin: active.origin })
			active = { ...active, frameability: result }
			emit()
			return snapshot
		},

		/**
		 * Explicitly deactivate the live preview frame (or clear a blocked notice).
		 * If `id` is supplied, only deactivates when it matches the current frame id.
		 */
		deactivate(id) {
			const activeMatches = active !== null && (id === undefined || active.id === id)
			const blockedMatches = blocked !== null && (id === undefined || blocked.id === id)
			if (!activeMatches && !blockedMatches) return false
			if (activeMatches) active = null
			if (blockedMatches) blocked = null
			emit()
			return true
		},

		/** Subscribe to state changes. Returns an unsubscribe function. */
		subscribe(listener) {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
	}
}
