// Pure, deterministic, browser-safe Make Real frame sandboxing, annotation capture,
// and next-turn agent iteration packet builder.
// Zero Node-only dependencies (safe for browser bundles and Node regression tests).

/**
 * Strict iframe sandbox attribute for generated HTML/CSS/JS components.
 * Runs in an opaque origin: strictly NO `allow-same-origin` and NO `allow-top-navigation`.
 */
export const MAKE_REAL_SANDBOX = 'allow-scripts'

/** Maximum allowed UTF-8 byte length for a Make Real srcDoc payload (256 KB). */
export const MAKE_REAL_MAX_PAYLOAD_BYTES = 256 * 1024

/** Default strict CSP blocking external network requests and data exfiltration. */
export const MAKE_REAL_DEFAULT_CSP =
	"default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:;"

/** Opt-in CSP when `allowNetwork: true` is explicitly requested. */
export const MAKE_REAL_NETWORK_CSP =
	"default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline' https:; script-src 'unsafe-inline'; img-src data: blob: https:; font-src data: https:; connect-src https:;"

const CLOSING_SCRIPT_RE = /<\/script(?:\s|>|\/|$)/i
const CLOSING_STYLE_RE = /<\/style(?:\s|>|\/|$)/i
const OPENING_META_RE = /<meta(?:\s|>|\/|$)/i
const OPENING_BASE_RE = /<base(?:\s|>|\/|$)/i
const OPENING_SCRIPT_RE = /<script(?:\s|>|\/|$)/i
const ANNOTATION_SHAPE_KINDS = Object.freeze({
	note: 'sticky',
	sticky: 'sticky',
	draw: 'sketch',
	freedraw: 'sketch',
	sketch: 'sketch',
	highlight: 'sketch',
	arrow: 'arrow',
	line: 'arrow',
	text: 'text',
})

const textEncoder = new TextEncoder()

function utf8ByteLength(str) {
	return textEncoder.encode(str).byteLength
}

function escapeHtml(str) {
	return str
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;')
}

function clamp01(value) {
	if (!Number.isFinite(value)) return 0.5
	if (value <= 0) return 0
	if (value >= 1) return 1
	return Math.round(value * 10000) / 10000
}

function normalizeBox(box) {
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

function boxesIntersectInclusive(a, b) {
	return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h
}

function extractRichText(node) {
	if (!node) return ''
	if (typeof node === 'string') return node
	if (Array.isArray(node)) return node.map(extractRichText).filter(Boolean).join('\n')
	if (typeof node === 'object') {
		if (typeof node.text === 'string') return node.text
		if (Array.isArray(node.content)) return node.content.map(extractRichText).filter(Boolean).join('')
	}
	return ''
}

function extractShapeText(shape) {
	if (!shape || typeof shape !== 'object') return ''
	const candidates = [
		shape.text,
		shape.label,
		shape.props?.text,
		extractRichText(shape.props?.richText),
		shape.meta?.text,
		shape.meta?.label,
	]
	for (const candidate of candidates) {
		if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
	}
	return ''
}

function shapeBoxOf(shape) {
	if (!shape || typeof shape !== 'object') return null
	const direct = normalizeBox(shape)
	if (direct) return direct
	const nested = normalizeBox(shape.bounds) ?? normalizeBox(shape.box)
	if (nested) return nested
	if (typeof shape.x === 'number' && Number.isFinite(shape.x) && typeof shape.y === 'number' && Number.isFinite(shape.y)) {
		const pw = typeof shape.props?.w === 'number' && Number.isFinite(shape.props.w) ? shape.props.w : 0
		const ph = typeof shape.props?.h === 'number' && Number.isFinite(shape.props.h) ? shape.props.h : 0
		return normalizeBox({ x: shape.x, y: shape.y, w: pw, h: ph })
	}
	return null
}

function threadBoxOf(thread) {
	if (!thread || typeof thread !== 'object') return null
	return (
		normalizeBox(thread.anchor?.box) ??
		normalizeBox(thread.anchor?.region) ??
		normalizeBox(thread.box) ??
		normalizeBox(thread) ??
		(typeof thread.x === 'number' && Number.isFinite(thread.x) && typeof thread.y === 'number' && Number.isFinite(thread.y)
			? { x: thread.x, y: thread.y, w: 0, h: 0 }
			: null)
	)
}

function extractThreadText(thread) {
	if (!thread || typeof thread !== 'object') return ''
	if (Array.isArray(thread.messages) && thread.messages.length > 0) {
		const parts = []
		for (const msg of thread.messages) {
			if (!msg || typeof msg.text !== 'string' || !msg.text.trim()) continue
			const who = msg.author?.name ? `${msg.author.name}: ` : ''
			parts.push(`${who}${msg.text.trim()}`)
		}
		if (parts.length > 0) return parts.join(' | ')
	}
	if (typeof thread.text === 'string' && thread.text.trim()) return thread.text.trim()
	return ''
}

function spatialRegionLabel(rx, ry) {
	const v = ry < 0.33 ? 'top' : ry > 0.67 ? 'bottom' : 'middle'
	const h = rx < 0.33 ? 'left' : rx > 0.67 ? 'right' : 'center'
	if (v === 'middle' && h === 'center') return 'center'
	return `${v}-${h}`
}

/**
 * Wrap generated HTML/CSS/JS into a safe sandboxed `srcDoc` document with a strict
 * Content-Security-Policy `<meta>` tag.
 * Rejects `</script>` / `</style>` breakouts and payloads exceeding 256 KB.
 *
 * @param {string} html
 * @param {{ css?: string; js?: string; title?: string; allowNetwork?: boolean }} [options]
 * @returns {string}
 */
export function buildSandboxedSrcDoc(html, { css = '', js = '', title = 'Make Real Frame', allowNetwork = false } = {}) {
	if (typeof html !== 'string') {
		throw new TypeError('buildSandboxedSrcDoc: html must be a string')
	}
	if (css !== undefined && css !== null && typeof css !== 'string') {
		throw new TypeError('buildSandboxedSrcDoc: css must be a string')
	}
	if (js !== undefined && js !== null && typeof js !== 'string') {
		throw new TypeError('buildSandboxedSrcDoc: js must be a string')
	}
	if (title !== undefined && title !== null && typeof title !== 'string') {
		throw new TypeError('buildSandboxedSrcDoc: title must be a string')
	}

	const safeCss = css ?? ''
	const safeJs = js ?? ''
	const safeTitle = title ?? 'Make Real Frame'

	// Reject </script> breakout in js and html, </style> breakout in css,
	// and disallowed <meta>, <base>, and <script> tags in html.
	if (CLOSING_SCRIPT_RE.test(safeJs)) {
		throw new Error('buildSandboxedSrcDoc: js contains disallowed </script> breakout sequence')
	}
	if (CLOSING_SCRIPT_RE.test(html)) {
		throw new Error('buildSandboxedSrcDoc: html contains disallowed </script> breakout sequence; pass script code via the js option')
	}
	if (OPENING_SCRIPT_RE.test(html)) {
		throw new Error('buildSandboxedSrcDoc: html contains disallowed <script> tag; pass script code via the js option')
	}
	if (OPENING_META_RE.test(html)) {
		throw new Error('buildSandboxedSrcDoc: html contains disallowed <meta> tag')
	}
	if (OPENING_BASE_RE.test(html)) {
		throw new Error('buildSandboxedSrcDoc: html contains disallowed <base> tag')
	}
	if (CLOSING_STYLE_RE.test(safeCss)) {
		throw new Error('buildSandboxedSrcDoc: css contains disallowed </style> breakout sequence')
	}

	// Early size check on raw inputs before assembling the document.
	const rawBytes =
		utf8ByteLength(html) + utf8ByteLength(safeCss) + utf8ByteLength(safeJs) + utf8ByteLength(safeTitle)
	if (rawBytes > MAKE_REAL_MAX_PAYLOAD_BYTES) {
		throw new RangeError(
			`buildSandboxedSrcDoc: payload exceeds maximum size of ${MAKE_REAL_MAX_PAYLOAD_BYTES} bytes (${rawBytes} bytes)`,
		)
	}

	const csp = allowNetwork ? MAKE_REAL_NETWORK_CSP : MAKE_REAL_DEFAULT_CSP
	const headParts = [
		'<meta charset="utf-8" />',
		'<meta name="viewport" content="width=device-width, initial-scale=1" />',
		`<meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}" />`,
		`<title>${escapeHtml(safeTitle)}</title>`,
	]
	if (safeCss) {
		headParts.push(`<style>\n${safeCss}\n</style>`)
	}

	const bodyParts = [html]
	if (safeJs) {
		bodyParts.push(`<script>\n${safeJs}\n</script>`)
	}

	const srcDoc = [
		'<!DOCTYPE html>',
		'<html lang="en">',
		'<head>',
		...headParts,
		'</head>',
		'<body>',
		...bodyParts,
		'</body>',
		'</html>',
	].join('\n')

	const totalBytes = utf8ByteLength(srcDoc)
	if (totalBytes > MAKE_REAL_MAX_PAYLOAD_BYTES) {
		throw new RangeError(
			`buildSandboxedSrcDoc: assembled srcDoc exceeds maximum size of ${MAKE_REAL_MAX_PAYLOAD_BYTES} bytes (${totalBytes} bytes)`,
		)
	}

	return srcDoc
}

/**
 * Find sticky notes, sketches/draw shapes, and open comment threads overlapping or pinned
 * on top of `frameBox`, and normalize their coordinates relative to the frame (`{ rx, ry }` in `[0..1]`).
 *
 * @param {{ x: number; y: number; w?: number; h?: number; width?: number; height?: number; id?: string; key?: string }} frameBox
 * @param {Array<Record<string, any>>} [shapes]
 * @param {Array<Record<string, any>>} [threads]
 * @returns {Array<{
 *   id: string;
 *   kind: 'sticky' | 'sketch' | 'arrow' | 'text' | 'thread';
 *   rx: number;
 *   ry: number;
 *   rw: number;
 *   rh: number;
 *   region: string;
 *   text: string;
 *   color?: string;
 *   sourceType?: string;
 * }>}
 */
export function collectFrameAnnotations(frameBox, shapes = [], threads = []) {
	const frame = normalizeBox(frameBox)
	if (!frame || frame.w <= 0 || frame.h <= 0) {
		throw new TypeError('collectFrameAnnotations: frameBox must have finite x, y and positive w/width, h/height')
	}

	const frameIds = new Set(
		[frameBox.id, frameBox.key].filter((v) => typeof v === 'string' && v.trim().length > 0),
	)
	const annotations = []

	if (Array.isArray(shapes)) {
		for (let i = 0; i < shapes.length; i++) {
			const shape = shapes[i]
			if (!shape || typeof shape !== 'object') continue
			if (frameIds.has(shape.id) || frameIds.has(shape.key)) continue

			const rawType = typeof shape.type === 'string' ? shape.type.toLowerCase() : ''
			const kind = ANNOTATION_SHAPE_KINDS[rawType]
			if (!kind) continue

			const box = shapeBoxOf(shape)
			if (!box || !boxesIntersectInclusive(frame, box)) continue

			const cx = box.x + box.w / 2
			const cy = box.y + box.h / 2
			const rx = clamp01((cx - frame.x) / frame.w)
			const ry = clamp01((cy - frame.y) / frame.h)
			const rw = clamp01(box.w / frame.w)
			const rh = clamp01(box.h / frame.h)

			const entry = {
				id: String(shape.key ?? shape.id ?? `shape-${i}`),
				kind,
				rx,
				ry,
				rw,
				rh,
				region: spatialRegionLabel(rx, ry),
				text: extractShapeText(shape),
				sourceType: rawType,
			}
			const color = shape.color ?? shape.props?.color
			if (typeof color === 'string' && color.trim()) entry.color = color.trim()
			annotations.push(entry)
		}
	}

	if (Array.isArray(threads)) {
		for (let i = 0; i < threads.length; i++) {
			const thread = threads[i]
			if (!thread || typeof thread !== 'object') continue
			if (thread.status === 'closed') continue

			const pinnedToFrame =
				Array.isArray(thread.anchor?.shapes) &&
				thread.anchor.shapes.some((ref) => frameIds.has(ref))
			const box = threadBoxOf(thread)
			const overlaps = box ? boxesIntersectInclusive(frame, box) : false
			if (!pinnedToFrame && !overlaps) continue

			const cx = box ? box.x + box.w / 2 : frame.x + frame.w / 2
			const cy = box ? box.y + box.h / 2 : frame.y + frame.h / 2
			const rx = clamp01((cx - frame.x) / frame.w)
			const ry = clamp01((cy - frame.y) / frame.h)
			const rw = box ? clamp01(box.w / frame.w) : 0
			const rh = box ? clamp01(box.h / frame.h) : 0

			annotations.push({
				id: `thread:${thread.id ?? i}`,
				kind: 'thread',
				rx,
				ry,
				rw,
				rh,
				region: spatialRegionLabel(rx, ry),
				text: extractThreadText(thread),
				sourceType: 'thread',
			})
		}
	}

	annotations.sort((a, b) => {
		if (a.ry !== b.ry) return a.ry - b.ry
		if (a.rx !== b.rx) return a.rx - b.rx
		if (a.kind !== b.kind) return a.kind.localeCompare(b.kind)
		return a.id.localeCompare(b.id)
	})

	return annotations
}

/**
 * Produce a structured next-turn agent iteration packet combining the current component code
 * and every overlaid human annotation with its normalized relative position.
 *
 * @param {{
 *   frameKey: string;
 *   title?: string;
 *   currentHtml: string;
 *   annotations?: Array<{ id?: string; kind?: string; rx: number; ry: number; rw?: number; rh?: number; region?: string; text?: string; color?: string }>;
 * }} params
 */
export function buildIterationPrompt({ frameKey, title = 'Make Real Frame', currentHtml, annotations = [] }) {
	if (typeof frameKey !== 'string' || !frameKey.trim()) {
		throw new TypeError('buildIterationPrompt: frameKey must be a non-empty string')
	}
	if (typeof currentHtml !== 'string') {
		throw new TypeError('buildIterationPrompt: currentHtml must be a string')
	}

	const cleanKey = frameKey.trim()
	const cleanTitle = typeof title === 'string' && title.trim() ? title.trim() : 'Make Real Frame'
	const normalized = (Array.isArray(annotations) ? annotations : []).map((ann, idx) => {
		const rx = clamp01(ann?.rx)
		const ry = clamp01(ann?.ry)
		return {
			id: String(ann?.id ?? `annotation-${idx + 1}`),
			kind: typeof ann?.kind === 'string' && ann.kind.trim() ? ann.kind.trim() : 'note',
			rx,
			ry,
			rw: typeof ann?.rw === 'number' ? clamp01(ann.rw) : 0,
			rh: typeof ann?.rh === 'number' ? clamp01(ann.rh) : 0,
			region: typeof ann?.region === 'string' && ann.region.trim() ? ann.region.trim() : spatialRegionLabel(rx, ry),
			text: typeof ann?.text === 'string' ? ann.text.trim() : '',
			...(typeof ann?.color === 'string' && ann.color.trim() ? { color: ann.color.trim() } : {}),
		}
	})

	const annotationLines =
		normalized.length === 0
			? ['- (No overlaid annotations captured yet.)']
			: normalized.map((ann, idx) => {
					const pctX = Math.round(ann.rx * 100)
					const pctY = Math.round(ann.ry * 100)
					const colorTag = ann.color ? ` [${ann.color}]` : ''
					const body = ann.text ? `: ${ann.text}` : ' (visual mark without text)'
					return `${idx + 1}. [${ann.kind}${colorTag}] at (${ann.rx}, ${ann.ry}) [${pctX}%, ${pctY}% — ${ann.region}]${body}`
				})

	const prompt = [
		`# Make Real Iteration Request`,
		'',
		`- **Frame:** \`${cleanKey}\``,
		`- **Title:** ${cleanTitle}`,
		`- **Overlaid annotations:** ${normalized.length}`,
		'',
		'## Human Annotations on Top of Frame',
		...annotationLines,
		'',
		'## Current Component HTML',
		'```html',
		currentHtml,
		'```',
		'',
		'## Instructions',
		'Update the component HTML/CSS/JS to address every annotation at its indicated relative position while keeping the component self-contained and compatible with the strict sandbox (`allow-scripts`, no external network by default).',
	].join('\n')

	return {
		kind: 'make-real-iteration',
		frameKey: cleanKey,
		title: cleanTitle,
		annotationCount: normalized.length,
		annotations: normalized,
		currentHtml,
		prompt,
	}
}
