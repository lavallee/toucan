// Paper-style HTML paste and DOM element snapshot import into Toucan Graph (TG).
// Pure, deterministic, browser-safe, zero external dependencies.

export const DEFAULT_MAX_NODES = 200
export const DEFAULT_MAX_BYTES = 256 * 1024

// Toucan / tldraw palette tokens (kept in sync with lib/tg.mjs COLORS).
const TOUCAN_COLORS = {
	black: '#1d1d1d',
	grey: '#9fa8b2',
	'light-violet': '#e085f4',
	violet: '#ae3ec9',
	blue: '#4465e9',
	'light-blue': '#4ba1f1',
	yellow: '#f1ac4b',
	orange: '#e16919',
	green: '#099268',
	'light-green': '#4cb05e',
	'light-red': '#f87777',
	red: '#e03131',
	white: '#ffffff',
}

const CSS_NAMED_COLORS = {
	black: [0, 0, 0],
	white: [255, 255, 255],
	gray: [128, 128, 128],
	grey: [128, 128, 128],
	silver: [192, 192, 192],
	lightgray: [211, 211, 211],
	lightgrey: [211, 211, 211],
	darkgray: [105, 105, 105],
	darkgrey: [105, 105, 105],
	slate: [100, 116, 139],
	slategray: [112, 128, 144],
	red: [224, 49, 49],
	crimson: [220, 20, 60],
	tomato: [255, 99, 71],
	coral: [255, 127, 80],
	salmon: [250, 128, 114],
	pink: [248, 119, 119],
	rose: [244, 63, 94],
	orange: [225, 105, 25],
	amber: [245, 158, 11],
	gold: [255, 215, 0],
	yellow: [241, 172, 75],
	green: [9, 146, 104],
	emerald: [16, 185, 129],
	lime: [76, 176, 94],
	lightgreen: [144, 238, 144],
	teal: [20, 184, 166],
	cyan: [6, 182, 212],
	skyblue: [75, 161, 241],
	lightblue: [75, 161, 241],
	blue: [68, 101, 233],
	royalblue: [65, 105, 225],
	indigo: [79, 70, 229],
	navy: [29, 29, 90],
	purple: [174, 62, 201],
	violet: [174, 62, 201],
	magenta: [217, 70, 239],
	lavender: [224, 133, 244],
	plum: [221, 160, 221],
}

const NAMED_ENTITIES = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	mdash: '\u2014',
	ndash: '\u2013',
	hellip: '\u2026',
	copy: '\u00a9',
	reg: '\u00ae',
	trade: '\u2122',
	bull: '\u2022',
	middot: '\u00b7',
	rarr: '\u2192',
	larr: '\u2190',
	times: '\u00d7',
	laquo: '\u00ab',
	raquo: '\u00bb',
	lsquo: '\u2018',
	rsquo: '\u2019',
	ldquo: '\u201c',
	rdquo: '\u201d',
}

// Dangerous tags whose entire subtree (including raw text) is strictly stripped.
const STRIP_CONTENT_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template'])
// Paired tags whose raw inner body (up to matching </tag> or EOF) is stripped in the tokenizer.
const RAW_STRIP_TAGS = new Set(['script', 'style', 'iframe', 'object', 'noscript', 'template', 'title'])
// Metadata/document tags stripped without emitting content.
const STRIP_META_TAGS = new Set(['meta', 'base', 'link', 'title', 'head'])
// Void HTML elements (no closing tag).
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
// Semantic containers that map to TG groups (or structured cards when text-only).
const SEMANTIC_CONTAINERS = new Set(['section', 'article', 'header', 'nav', 'main', 'aside', 'footer', 'form', 'fieldset', 'dialog'])
// Leaf text/interactive elements.
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const INTERACTIVE_TAGS = new Set(['button', 'a', 'input', 'textarea', 'select'])
const LEAF_TEXT_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'pre', 'figcaption', 'dt', 'dd', 'label'])
// Safe attributes retained during HTML parsing (all on* event handlers are strictly stripped).
const SAFE_ATTRS = new Set(['id', 'class', 'style', 'type', 'placeholder', 'value', 'name', 'href', 'alt', 'role', 'aria-label', 'data-label', 'data-title'])

// Layout constants (deterministic, non-overlapping).
const PAD_X = 24
const PAD_TOP = 48
const PAD_BOTTOM = 24
const GAP_X = 20
const GAP_Y = 16
const DEFAULT_CARD_W = 360
const MIN_NODE_W = 100
const MIN_NODE_H = 44

function utf8ByteLength(str) {
	if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length
	let bytes = 0
	for (let i = 0; i < str.length; i++) {
		const code = str.charCodeAt(i)
		if (code < 0x80) bytes += 1
		else if (code < 0x800) bytes += 2
		else if (code >= 0xd800 && code <= 0xdbff) {
			bytes += 4
			i++
		} else bytes += 3
	}
	return bytes
}

/** Decode HTML entities in a single pass (no double-decoding). */
export function decodeHtmlEntities(input) {
	if (typeof input !== 'string' || !input.includes('&')) return String(input ?? '')
	return input.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z][a-zA-Z0-9]{1,15}));/g, (match, hex, dec, named) => {
		if (hex) {
			const cp = parseInt(hex, 16)
			return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
		}
		if (dec) {
			const cp = parseInt(dec, 10)
			return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
		}
		const lower = named.toLowerCase()
		return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower) ? NAMED_ENTITIES[lower] : match
	})
}

function hexToRgb(hex) {
	const m = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim())
	if (!m) return null
	const raw = m[1]
	if (raw.length === 3 || raw.length === 4) {
		if (raw.length === 4 && parseInt(raw[3] + raw[3], 16) === 0) return null
		return [parseInt(raw[0] + raw[0], 16), parseInt(raw[1] + raw[1], 16), parseInt(raw[2] + raw[2], 16)]
	}
	if (raw.length === 8 && parseInt(raw.slice(6, 8), 16) === 0) return null
	return [parseInt(raw.slice(0, 2), 16), parseInt(raw.slice(2, 4), 16), parseInt(raw.slice(4, 6), 16)]
}

function parseCssColor(raw) {
	if (!raw || typeof raw !== 'string') return null
	const val = raw.trim().toLowerCase()
	if (!val || val === 'transparent' || val === 'none' || val === 'inherit' || val === 'initial' || val === 'unset' || val === 'currentcolor') return null
	if (val.startsWith('#')) return hexToRgb(val)
	const rgbMatch = /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/i.exec(val)
	if (rgbMatch) {
		if (rgbMatch[4] !== undefined) {
			const alpha = rgbMatch[4].endsWith('%') ? parseFloat(rgbMatch[4]) / 100 : parseFloat(rgbMatch[4])
			if (Number.isFinite(alpha) && alpha <= 0.01) return null
		}
		return [
			Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1])))),
			Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2])))),
			Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3])))),
		]
	}
	// Handle shorthand like `background: #4465e9 no-repeat` by scanning tokens.
	for (const token of val.split(/\s+/)) {
		if (token.startsWith('#')) {
			const rgb = hexToRgb(token)
			if (rgb) return rgb
		}
		if (Object.prototype.hasOwnProperty.call(CSS_NAMED_COLORS, token)) return CSS_NAMED_COLORS[token]
	}
	return null
}

const TOUCAN_PALETTE_RGB = Object.entries(TOUCAN_COLORS).map(([name, hex]) => [name, hexToRgb(hex)])

/** Map a CSS color string to the nearest Toucan palette token. */
export function cssColorToToucanToken(raw, { allowWhite = false } = {}) {
	if (!raw || typeof raw !== 'string') return undefined
	const direct = raw.trim().toLowerCase()
	if (Object.prototype.hasOwnProperty.call(TOUCAN_COLORS, direct)) {
		if (!allowWhite && direct === 'white') return undefined
		return direct
	}
	const rgb = parseCssColor(raw)
	if (!rgb) return undefined
	let best
	let bestDist = Infinity
	for (const [name, target] of TOUCAN_PALETTE_RGB) {
		if (!allowWhite && name === 'white') continue
		const d = (rgb[0] - target[0]) ** 2 + (rgb[1] - target[1]) ** 2 + (rgb[2] - target[2]) ** 2
		if (d < bestDist) {
			bestDist = d
			best = name
		}
	}
	return best
}

function isNearWhite(raw) {
	const rgb = parseCssColor(raw)
	if (!rgb) return false
	return rgb[0] >= 242 && rgb[1] >= 242 && rgb[2] >= 242
}

function isDarkColor(raw) {
	const rgb = parseCssColor(raw)
	if (!rgb) return false
	const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
	return lum < 140
}

function parseInlineStyle(styleStr) {
	const out = {}
	if (!styleStr || typeof styleStr !== 'string') return out
	for (const part of styleStr.split(';')) {
		const idx = part.indexOf(':')
		if (idx <= 0) continue
		const prop = part.slice(0, idx).trim().toLowerCase()
		const val = part.slice(idx + 1).trim()
		if (!prop || !val) continue
		// Reject unsafe CSS expressions/URLs.
		if (/(?:url\s*\(|expression\s*\(|javascript:|vbscript:|@import)/i.test(val)) continue
		out[prop] = val
	}
	return out
}

function normalizeStyleObject(styles) {
	const out = {}
	if (!styles || typeof styles !== 'object') return out
	for (const [k, v] of Object.entries(styles)) {
		if (v === undefined || v === null || typeof v === 'object') continue
		const val = String(v).trim()
		if (!val || /(?:url\s*\(|expression\s*\(|javascript:|vbscript:|@import)/i.test(val)) continue
		const kebab = k.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`).toLowerCase()
		out[kebab] = val
	}
	return out
}

function classColorHint(className) {
	if (!className || typeof className !== 'string') return {}
	const tokens = className.toLowerCase().split(/\s+/).filter(Boolean)
	const hint = {}
	const COLOR_MAP = {
		blue: 'blue',
		indigo: 'blue',
		sky: 'light-blue',
		cyan: 'light-blue',
		primary: 'blue',
		red: 'red',
		rose: 'light-red',
		danger: 'red',
		error: 'red',
		green: 'green',
		emerald: 'green',
		success: 'green',
		yellow: 'yellow',
		amber: 'yellow',
		warning: 'orange',
		orange: 'orange',
		purple: 'violet',
		violet: 'violet',
		pink: 'light-violet',
		gray: 'grey',
		grey: 'grey',
		slate: 'grey',
		zinc: 'grey',
		muted: 'grey',
		secondary: 'grey',
		dark: 'black',
		black: 'black',
	}
	for (const tok of tokens) {
		const bgMatch = /^bg-([a-z]+)(?:-\d+)?$/.exec(tok)
		if (bgMatch && COLOR_MAP[bgMatch[1]]) hint.bgColor = COLOR_MAP[bgMatch[1]]
		const textMatch = /^text-([a-z]+)(?:-\d+)?$/.exec(tok)
		if (textMatch && COLOR_MAP[textMatch[1]]) hint.textColor = COLOR_MAP[textMatch[1]]
		const btnMatch = /^(?:btn|badge|alert|tag)-([a-z]+)$/.exec(tok)
		if (btnMatch && COLOR_MAP[btnMatch[1]]) hint.accentColor = COLOR_MAP[btnMatch[1]]
		if (tok === 'flex' || tok === 'flex-row') hint.layout = 'row'
		if (tok === 'flex-col' || tok === 'flex-column') hint.layout = 'column'
		const gridCols = /^grid-cols-(\d+)$/.exec(tok)
		if (gridCols) {
			hint.layout = 'grid'
			hint.cols = Math.max(1, Math.min(6, parseInt(gridCols[1], 10)))
		}
		if (tok === 'rounded' || tok.startsWith('rounded-')) hint.rounded = true
	}
	return hint
}

function isSafeUrl(url) {
	const cleaned = String(url ?? '').replace(/[\u0000-\u0020]+/g, '').toLowerCase()
	if (!cleaned) return false
	if (cleaned.startsWith('https:') || cleaned.startsWith('http:') || cleaned.startsWith('mailto:')) return true
	if (cleaned.startsWith('#') || cleaned.startsWith('/')) return true
	// Relative URLs only: reject any other scheme (e.g. data:, javascript:, vbscript:, blob:, file:).
	const schemeEnd = cleaned.search(/[/?#]/)
	const prefix = schemeEnd === -1 ? cleaned : cleaned.slice(0, schemeEnd)
	return !prefix.includes(':')
}

function parseAttributes(attrStr) {
	const attrs = {}
	if (!attrStr || !attrStr.trim()) return attrs
	const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
	let m
	while ((m = re.exec(attrStr)) !== null) {
		const name = m[1].toLowerCase()
		// Strictly strip all on* event handler attributes.
		if (/^on[a-z]/.test(name)) continue
		if (!SAFE_ATTRS.has(name)) continue
		const rawVal = m[2] ?? m[3] ?? m[4] ?? ''
		const decoded = decodeHtmlEntities(rawVal).trim()
		if (name === 'href' && !isSafeUrl(decoded)) continue
		attrs[name] = decoded
	}
	return attrs
}

function isAsciiAlpha(code) {
	return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
}

function isTagNameChar(code) {
	return (
		(code >= 65 && code <= 90) ||
		(code >= 97 && code <= 122) ||
		(code >= 48 && code <= 57) ||
		code === 58 ||
		code === 45
	)
}

function isWhitespace(code) {
	return code === 32 || code === 9 || code === 10 || code === 13 || code === 12
}

/**
 * Skip the raw inner body of a dangerous/metadata paired tag up to its matching closing tag or EOF in O(n) time.
 */
function skipRawTagBody(html, startPos, tag) {
	const len = html.length
	const tagLen = tag.length
	let pos = startPos
	while (pos < len) {
		const closeIdx = html.indexOf('</', pos)
		if (closeIdx === -1) return len
		const nameStart = closeIdx + 2
		const nameEnd = nameStart + tagLen
		if (
			nameEnd <= len &&
			html.slice(nameStart, nameEnd).toLowerCase() === tag &&
			(nameEnd === len || isWhitespace(html.charCodeAt(nameEnd)) || html.charCodeAt(nameEnd) === 62 || html.charCodeAt(nameEnd) === 47)
		) {
			const gtIdx = html.indexOf('>', nameEnd)
			return gtIdx === -1 ? len : gtIdx + 1
		}
		pos = nameStart
	}
	return len
}

/** Single-pass linear-time quote-aware HTML fragment/document parser producing a sanitized lightweight AST. */
function parseHtmlToTree(html) {
	const root = { type: 'root', tag: 'root', attrs: {}, children: [] }
	const stack = [root]
	const len = html.length
	let i = 0
	let textStart = 0

	const flushText = (end) => {
		if (end > textStart) {
			const textChunk = decodeHtmlEntities(html.slice(textStart, end))
			if (textChunk) stack[stack.length - 1].children.push({ type: 'text', text: textChunk })
		}
	}

	while (i < len) {
		const lt = html.indexOf('<', i)
		if (lt === -1) {
			flushText(len)
			break
		}
		i = lt

		// Comments: <!-- ... --> (including unclosed comments).
		if (html.startsWith('<!--', i)) {
			flushText(i)
			const end = html.indexOf('-->', i + 4)
			i = end === -1 ? len : end + 3
			textStart = i
			continue
		}

		// Processing instructions: <? ... ?>
		if (html.startsWith('<?', i)) {
			flushText(i)
			const end = html.indexOf('?>', i + 2)
			i = end === -1 ? len : end + 2
			textStart = i
			continue
		}

		// Doctypes / declarations: <! ... >
		if (html.startsWith('<!', i)) {
			flushText(i)
			const end = html.indexOf('>', i + 2)
			i = end === -1 ? len : end + 1
			textStart = i
			continue
		}

		let j = i + 1
		const isClosing = j < len && html.charCodeAt(j) === 47 // '/'
		if (isClosing) j++

		if (j >= len || !isAsciiAlpha(html.charCodeAt(j))) {
			i++
			continue
		}

		const nameStart = j
		j++
		while (j < len && isTagNameChar(html.charCodeAt(j))) j++
		const nameEnd = j

		if (j < len) {
			const nextCode = html.charCodeAt(j)
			if (!isWhitespace(nextCode) && nextCode !== 62 && nextCode !== 47) {
				i++
				continue
			}
		}

		// Quote-aware scan to closing '>' (strictly single-pass).
		let k = nameEnd
		let quote = 0
		let lastNonWsBeforeGt = 0
		while (k < len) {
			const ch = html.charCodeAt(k)
			if (quote !== 0) {
				if (ch === quote) {
					quote = 0
					lastNonWsBeforeGt = ch
				}
			} else if (ch === 34 || ch === 39) {
				quote = ch
				lastNonWsBeforeGt = ch
			} else if (ch === 62) {
				break
			} else if (!isWhitespace(ch)) {
				lastNonWsBeforeGt = ch
			}
			k++
		}

		// Unclosed tag at EOF: discard trailing unclosed tag fragment and terminate in O(n).
		if (k >= len) {
			flushText(i)
			textStart = len
			break
		}

		flushText(i)
		const tag = html.slice(nameStart, nameEnd).toLowerCase()
		const selfClosing = !isClosing && (lastNonWsBeforeGt === 47 || VOID_TAGS.has(tag))
		const attrEnd = !isClosing && lastNonWsBeforeGt === 47 ? k - 1 : k
		const attrStr = !isClosing && attrEnd > nameEnd ? html.slice(nameEnd, attrEnd) : ''
		i = k + 1
		textStart = i

		// Dangerous/metadata raw-text tags: strip entire body up to matching closing tag.
		if (RAW_STRIP_TAGS.has(tag)) {
			if (!isClosing) {
				i = skipRawTagBody(html, i, tag)
				textStart = i
			}
			continue
		}

		if (STRIP_CONTENT_TAGS.has(tag) || STRIP_META_TAGS.has(tag)) continue

		if (isClosing) {
			for (let s = stack.length - 1; s >= 1; s--) {
				if (stack[s].tag === tag) {
					stack.length = s
					break
				}
			}
			continue
		}

		const node = {
			type: 'element',
			tag,
			attrs: parseAttributes(attrStr),
			children: [],
		}
		stack[stack.length - 1].children.push(node)
		if (!selfClosing) stack.push(node)
	}

	return root
}

function collapseText(raw) {
	return String(raw ?? '')
		.replace(/\r\n?/g, '\n')
		.split('\n')
		.map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
		.filter((line, idx, arr) => line || (idx > 0 && idx < arr.length - 1))
		.join('\n')
		.trim()
}

function extractText(el) {
	if (!el) return ''
	if (el.type === 'text') return el.text
	if (el.tag === 'br') return '\n'
	if (el.tag === 'input' || el.tag === 'textarea') {
		return collapseText(el.attrs?.value || el.attrs?.placeholder || el.attrs?.['aria-label'] || (el.children?.length ? el.children.map(extractText).join('') : ''))
	}
	const parts = []
	for (const child of el.children ?? []) {
		const chunk = extractText(child)
		if (!chunk) continue
		parts.push(chunk)
	}
	return collapseText(parts.join(' '))
}

function slugify(str, fallback = 'item') {
	const s = String(str ?? '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 32)
	return s || fallback
}

function humanizeLabel(raw, fallback) {
	const s = String(raw ?? '').trim()
	if (!s) return fallback
	return s
		.replace(/[-_]+/g, ' ')
		.replace(/\s+/g, ' ')
		.replace(/\b[a-z]/g, (c) => c.toUpperCase())
}

function createKeyMaker(prefix = 'html') {
	const used = new Set()
	return (tag, id, hint) => {
		const base = id ? `${prefix}:${slugify(id, tag)}` : `${prefix}:${tag}:${slugify(hint, 'item')}`
		let key = base
		let n = 2
		while (used.has(key)) key = `${base}-${n++}`
		used.add(key)
		return key
	}
}

function estimateNodeSize(tag, text, style, maxWidth = DEFAULT_CARD_W) {
	const size = style?.size ?? 's'
	const charW = size === 'xl' ? 14 : size === 'l' ? 12.5 : size === 'm' ? 11.5 : 10
	const lineH = size === 'xl' ? 36 : size === 'l' ? 30 : size === 'm' ? 26 : 22
	const padX = tag === 'button' || tag === 'a' ? 32 : 28
	const padY = tag === 'button' || tag === 'a' ? 18 : 22

	const clean = String(text ?? '')
	if (tag === 'button' || tag === 'a') {
		const w = Math.max(MIN_NODE_W, Math.min(maxWidth, Math.ceil((clean.length * charW + padX) / 10) * 10))
		return { w, h: Math.max(MIN_NODE_H, Math.ceil((lineH + padY) / 10) * 10) }
	}
	if (tag === 'input') {
		return { w: Math.max(220, Math.min(maxWidth, 280)), h: 48 }
	}
	if (tag === 'textarea') {
		return { w: Math.max(240, Math.min(maxWidth, 320)), h: 96 }
	}

	const w = Math.max(160, Math.min(maxWidth, DEFAULT_CARD_W))
	const perLine = Math.max(8, Math.floor((w - padX) / charW))
	let lineCount = 0
	for (const para of clean.split('\n')) {
		const words = para.split(/\s+/).filter(Boolean)
		if (!words.length) {
			lineCount += 1
			continue
		}
		let cur = 0
		lineCount += 1
		for (const word of words) {
			if (cur && cur + 1 + word.length > perLine) {
				lineCount += 1
				cur = word.length
			} else {
				cur += (cur ? 1 : 0) + word.length
			}
			while (cur > perLine) {
				lineCount += 1
				cur -= perLine
			}
		}
	}
	const h = Math.max(MIN_NODE_H, Math.ceil((Math.max(1, lineCount) * lineH + padY) / 10) * 10)
	return { w, h }
}

function buildNodeStyle(tag, css, className) {
	const classHint = classColorHint(className)
	const bgRaw = css['background-color'] ?? css.background
	const colorRaw = css.color
	const borderColorRaw = css['border-color']
	const borderStyle = (css['border-style'] ?? '').toLowerCase()
	const textAlignRaw = (css['text-align'] ?? '').toLowerCase()

	const bgToken = bgRaw && !isNearWhite(bgRaw) ? cssColorToToucanToken(bgRaw) : classHint.bgColor
	const textToken = colorRaw ? cssColorToToucanToken(colorRaw) : classHint.textColor
	const borderToken = borderColorRaw ? cssColorToToucanToken(borderColorRaw) : undefined
	const accent = bgToken ?? classHint.accentColor ?? borderToken ?? textToken

	const align = textAlignRaw === 'center' ? 'middle' : textAlignRaw === 'right' || textAlignRaw === 'end' ? 'end' : textAlignRaw === 'left' || textAlignRaw === 'start' ? 'start' : undefined
	const dashFromCss = borderStyle === 'dashed' ? 'dashed' : borderStyle === 'dotted' ? 'dotted' : borderStyle === 'none' ? 'none' : undefined
	const hasRadius = Boolean(css['border-radius'] && parseFloat(css['border-radius']) > 0) || classHint.rounded

	if (HEADING_TAGS.has(tag)) {
		const sizeMap = { h1: 'xl', h2: 'l', h3: 'm', h4: 's', h5: 's', h6: 's' }
		return {
			geo: hasRadius ? 'rounded' : 'rectangle',
			size: sizeMap[tag] ?? 'm',
			color: accent ?? 'black',
			fill: bgToken ? 'semi' : 'none',
			dash: dashFromCss ?? (bgToken || borderToken ? 'solid' : 'none'),
			align: align ?? 'start',
		}
	}

	if (tag === 'button') {
		const btnColor = accent ?? 'blue'
		const solid = Boolean(bgToken || classHint.accentColor || !bgRaw)
		return {
			geo: 'rounded',
			size: 's',
			color: btnColor,
			fill: solid ? 'solid' : 'semi',
			dash: dashFromCss ?? 'solid',
			align: align ?? 'middle',
			...(solid && (bgRaw ? isDarkColor(bgRaw) : btnColor !== 'yellow' && btnColor !== 'light-green' && btnColor !== 'light-blue') && { label: 'white' }),
		}
	}

	if (tag === 'a') {
		return {
			geo: 'rounded',
			size: 's',
			color: accent ?? 'blue',
			fill: bgToken ? 'semi' : 'none',
			dash: dashFromCss ?? (bgToken ? 'solid' : 'dashed'),
			align: align ?? 'middle',
		}
	}

	if (tag === 'input' || tag === 'textarea' || tag === 'select') {
		return {
			geo: 'rounded',
			size: 's',
			color: borderToken ?? accent ?? 'grey',
			fill: 'semi',
			dash: dashFromCss ?? 'solid',
			align: align ?? 'start',
		}
	}

	if (tag === 'li') {
		return {
			geo: 'rectangle',
			size: 's',
			color: accent ?? 'black',
			fill: bgToken ? 'semi' : 'none',
			dash: dashFromCss ?? (bgToken ? 'solid' : 'none'),
			align: align ?? 'start',
		}
	}

	if (tag === 'img') {
		return {
			geo: hasRadius ? 'rounded' : 'rectangle',
			size: 's',
			color: accent ?? 'grey',
			fill: 'pattern',
			dash: 'dashed',
			align: 'middle',
		}
	}

	// Paragraph, card, or other structured block.
	return {
		geo: hasRadius ? 'rounded' : 'rectangle',
		size: 's',
		color: accent ?? 'black',
		fill: bgToken ? 'semi' : borderToken ? 'semi' : 'none',
		dash: dashFromCss ?? (bgToken || borderToken ? 'solid' : 'none'),
		align: align ?? 'start',
	}
}

function detectContainerFlow(tag, css, className) {
	const classHint = classColorHint(className)
	const display = (css.display ?? '').toLowerCase()
	const flexDir = (css['flex-direction'] ?? '').toLowerCase()
	const gridCols = css['grid-template-columns'] ?? ''

	if (display === 'grid' || classHint.layout === 'grid') {
		let cols = classHint.cols ?? 2
		if (gridCols) {
			const repeatMatch = /repeat\(\s*(\d+)/i.exec(gridCols)
			if (repeatMatch) cols = Math.max(1, Math.min(6, parseInt(repeatMatch[1], 10)))
			else {
				const parts = gridCols.trim().split(/\s+/).filter(Boolean)
				if (parts.length > 1) cols = Math.min(6, parts.length)
			}
		}
		return { mode: 'grid', cols }
	}
	if (display === 'flex' || display === 'inline-flex') {
		return { mode: flexDir.startsWith('column') ? 'column' : 'row', cols: 1 }
	}
	if (classHint.layout === 'row') return { mode: 'row', cols: 1 }
	if (classHint.layout === 'column') return { mode: 'column', cols: 1 }
	if (tag === 'nav' || tag === 'header') return { mode: 'row', cols: 1 }
	return { mode: 'column', cols: 1 }
}

function isContainerElement(el) {
	if (el.type !== 'element') return false
	if (SEMANTIC_CONTAINERS.has(el.tag)) return true
	if (el.tag === 'div') {
		const attrs = el.attrs ?? {}
		if (attrs.id || attrs.class || attrs['aria-label'] || attrs['data-title']) return true
		const css = parseInlineStyle(attrs.style)
		if (css.background || css['background-color'] || css.border || css['border-color'] || css.display === 'flex' || css.display === 'grid') return true
	}
	return false
}

function containerLabel(tag, attrs = {}) {
	if (attrs['aria-label']) return attrs['aria-label']
	if (attrs['data-title']) return attrs['data-title']
	if (attrs['data-label']) return attrs['data-label']
	if (attrs.id) return humanizeLabel(attrs.id, humanizeLabel(tag, 'Section'))
	if (attrs.class) {
		const first = attrs.class
			.split(/\s+/)
			.find((c) => c && !/^(?:flex|grid|p-\d|px-\d|py-\d|m-\d|w-|h-|bg-|text-|gap-|items-|justify-|rounded)/.test(c))
		if (first) return humanizeLabel(first, humanizeLabel(tag, 'Section'))
	}
	return humanizeLabel(tag, 'Section')
}

function hasElementChildren(el) {
	return (el.children ?? []).some((c) => c.type === 'element' && c.tag !== 'br')
}

/**
 * Convert a parsed HTML element into an intermediate layout tree of
 * `{ kind: 'group', ... }` and `{ kind: 'node', ... }`.
 */
function buildLayoutItems(astNode, nextKey, limits) {
	const items = []

	const checkNodeLimit = () => {
		if (limits.nodeCount > limits.maxNodes) {
			throw new RangeError(`HTML input exceeds maxNodes limit (${limits.nodeCount} > ${limits.maxNodes})`)
		}
		if (limits.groupCount > limits.maxNodes) {
			throw new RangeError(`HTML input exceeds maxNodes limit (${limits.groupCount} groups > ${limits.maxNodes})`)
		}
	}

	const pushNode = (tag, text, attrs, css) => {
		const cleaned = collapseText(text)
		if (!cleaned && tag !== 'input' && tag !== 'textarea') return
		limits.nodeCount++
		checkNodeLimit()
		const finalText = tag === 'li' ? (cleaned.startsWith('•') || cleaned.startsWith('-') ? cleaned : `• ${cleaned}`) : cleaned
		const style = buildNodeStyle(tag, css, attrs.class)
		const size = estimateNodeSize(tag, finalText, style)
		const key = nextKey(tag, attrs.id, finalText.slice(0, 24))
		const meta = {
			source: 'html-import',
			tag,
			...(attrs.id && { id: attrs.id }),
			...(attrs.class && { className: attrs.class }),
			...(attrs.href && { href: attrs.href }),
			...(attrs.type && { inputType: attrs.type }),
		}
		items.push({ kind: 'node', key, tag, text: finalText, style, w: size.w, h: size.h, meta })
	}

	for (const child of astNode.children ?? []) {
		if (child.type === 'text') {
			const t = collapseText(child.text)
			if (t) pushNode('p', t, {}, {})
			continue
		}
		if (child.type !== 'element') continue
		const tag = child.tag
		const attrs = child.attrs ?? {}
		const css = parseInlineStyle(attrs.style)

		if (css.display === 'none' || css.visibility === 'hidden') continue

		// Transparent document wrappers.
		if (tag === 'html' || tag === 'body' || tag === 'ul' || tag === 'ol' || tag === 'dl' || tag === 'tbody' || tag === 'thead' || tag === 'tr') {
			items.push(...buildLayoutItems(child, nextKey, limits))
			continue
		}

		// Plain <div> without id/class/visual styling: unwrap children if it has any, else emit direct text.
		if (tag === 'div' && !isContainerElement(child)) {
			if (hasElementChildren(child)) items.push(...buildLayoutItems(child, nextKey, limits))
			else pushNode('p', extractText(child), attrs, css)
			continue
		}

		if (tag === 'input' || tag === 'textarea' || tag === 'select') {
			const labelText =
				collapseText(attrs.value || attrs.placeholder || attrs['aria-label'] || extractText(child)) ||
				`[${attrs.type || tag}]`
			pushNode(tag, labelText, attrs, css)
			continue
		}

		if (tag === 'img') {
			const alt = collapseText(attrs.alt || attrs['aria-label'])
			if (alt) pushNode('img', `[Image: ${alt}]`, attrs, css)
			continue
		}

		if (HEADING_TAGS.has(tag) || LEAF_TEXT_TAGS.has(tag) || tag === 'button' || tag === 'a') {
			const text = extractText(child)
			if (text) pushNode(tag, text, attrs, css)
			continue
		}

		if (isContainerElement(child)) {
			const subItems = buildLayoutItems(child, nextKey, limits)
			if (!subItems.length) {
				const direct = extractText(child)
				if (direct) pushNode('card', direct, attrs, css)
				continue
			}
			// If a container has only a single text node and no nested groups, keep it as a structured group if semantic or has id/class.
			limits.groupCount++
			checkNodeLimit()
			const label = containerLabel(tag, attrs)
			const key = nextKey(tag, attrs.id, label)
			const flow = detectContainerFlow(tag, css, attrs.class)
			const meta = {
				source: 'html-import',
				tag,
				...(attrs.id && { id: attrs.id }),
				...(attrs.class && { className: attrs.class }),
			}
			items.push({ kind: 'group', key, tag, label, flow, children: subItems, meta })
			continue
		}

		// Fallback for other inline/block tags (span, strong, td, th, etc.).
		if (hasElementChildren(child)) items.push(...buildLayoutItems(child, nextKey, limits))
		else {
			const text = extractText(child)
			if (text) pushNode(tag, text, attrs, css)
		}
	}

	return items
}

/** Measure layout tree bottom-up so every group knows its exact non-overlapping width & height. */
function measureItem(item) {
	if (item.kind === 'node') return { w: item.w, h: item.h }

	const measured = item.children.map((c) => ({ child: c, size: measureItem(c) }))
	const mode = item.flow?.mode ?? 'column'

	if (mode === 'row') {
		const totalW = measured.reduce((sum, m, i) => sum + m.size.w + (i > 0 ? GAP_X : 0), 0)
		const maxH = measured.reduce((mx, m) => Math.max(mx, m.size.h), MIN_NODE_H)
		item.w = Math.max(220, totalW + PAD_X * 2)
		item.h = Math.max(100, maxH + PAD_TOP + PAD_BOTTOM)
		return { w: item.w, h: item.h }
	}

	if (mode === 'grid') {
		const cols = Math.max(1, item.flow?.cols ?? 2)
		const colWidths = new Array(cols).fill(0)
		const rowHeights = []
		measured.forEach((m, idx) => {
			const c = idx % cols
			const r = Math.floor(idx / cols)
			colWidths[c] = Math.max(colWidths[c], m.size.w)
			rowHeights[r] = Math.max(rowHeights[r] ?? 0, m.size.h)
		})
		const totalW = colWidths.reduce((s, w, i) => s + w + (i > 0 ? GAP_X : 0), 0)
		const totalH = rowHeights.reduce((s, h, i) => s + h + (i > 0 ? GAP_Y : 0), 0)
		item._colWidths = colWidths
		item._rowHeights = rowHeights
		item.w = Math.max(240, totalW + PAD_X * 2)
		item.h = Math.max(100, totalH + PAD_TOP + PAD_BOTTOM)
		return { w: item.w, h: item.h }
	}

	// Default: vertical stack.
	const maxW = measured.reduce((mx, m) => Math.max(mx, m.size.w), 200)
	const totalH = measured.reduce((sum, m, i) => sum + m.size.h + (i > 0 ? GAP_Y : 0), 0)
	item.w = Math.max(240, maxW + PAD_X * 2)
	item.h = Math.max(100, totalH + PAD_TOP + PAD_BOTTOM)
	return { w: item.w, h: item.h }
}

/** Emit positioned groups and nodes top-down with guaranteed non-overlapping coordinates. */
function placeItems(items, x0, y0, parentGroupKey, flow, groups, nodes) {
	const mode = flow?.mode ?? 'column'

	if (mode === 'row') {
		let cx = x0
		for (const item of items) {
			placeSingle(item, cx, y0, parentGroupKey, groups, nodes)
			cx += item.w + GAP_X
		}
		return
	}

	if (mode === 'grid') {
		const cols = Math.max(1, flow?.cols ?? 2)
		const colWidths = flow?._colWidths ?? []
		const rowHeights = flow?._rowHeights ?? []
		let ry = y0
		let prevRow = 0
		items.forEach((item, idx) => {
			const c = idx % cols
			const r = Math.floor(idx / cols)
			if (r > prevRow) {
				for (let k = prevRow; k < r; k++) ry += (rowHeights[k] ?? MIN_NODE_H) + GAP_Y
				prevRow = r
			}
			let cx = x0
			for (let k = 0; k < c; k++) cx += (colWidths[k] ?? DEFAULT_CARD_W) + GAP_X
			placeSingle(item, cx, ry, parentGroupKey, groups, nodes)
		})
		return
	}

	let cy = y0
	for (const item of items) {
		placeSingle(item, x0, cy, parentGroupKey, groups, nodes)
		cy += item.h + GAP_Y
	}
}

function placeSingle(item, x, y, parentGroupKey, groups, nodes) {
	const box = { x: Math.round(x), y: Math.round(y), w: Math.round(item.w), h: Math.round(item.h) }
	if (item.kind === 'node') {
		nodes.push({
			key: item.key,
			text: item.text,
			group: parentGroupKey,
			box,
			style: item.style,
			meta: item.meta,
		})
		return
	}
	groups.push({
		key: item.key,
		label: item.label,
		parent: parentGroupKey,
		box,
		meta: item.meta,
	})
	const innerFlow = { ...(item.flow ?? { mode: 'column', cols: 1 }), _colWidths: item._colWidths, _rowHeights: item._rowHeights }
	placeItems(item.children, x + PAD_X, y + PAD_TOP, item.key, innerFlow, groups, nodes)
}

/**
 * Safely parse a styled HTML snippet or serialized DOM fragment into an editable
 * Toucan Graph `{ tg: 1, groups, nodes, edges: [] }`.
 */
export function htmlToToucanGraph(html, { origin = { x: 0, y: 0 }, maxNodes = DEFAULT_MAX_NODES, maxBytes = DEFAULT_MAX_BYTES } = {}) {
	if (typeof html !== 'string') {
		throw new TypeError('htmlToToucanGraph: html must be a string')
	}
	if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
		throw new RangeError('htmlToToucanGraph: maxBytes must be a positive number')
	}
	if (!Number.isFinite(maxNodes) || maxNodes <= 0) {
		throw new RangeError('htmlToToucanGraph: maxNodes must be a positive number')
	}
	const bytes = utf8ByteLength(html)
	if (bytes > maxBytes) {
		throw new RangeError(`HTML input exceeds maxBytes limit (${bytes} > ${maxBytes})`)
	}

	const ox = Number.isFinite(origin?.x) ? origin.x : 0
	const oy = Number.isFinite(origin?.y) ? origin.y : 0

	const ast = parseHtmlToTree(html)
	const nextKey = createKeyMaker('html')
	const limits = { maxNodes: Math.floor(maxNodes), nodeCount: 0, groupCount: 0 }
	const layoutItems = buildLayoutItems(ast, nextKey, limits)

	for (const item of layoutItems) measureItem(item)

	const groups = []
	const nodes = []
	placeItems(layoutItems, ox, oy, null, { mode: 'column', cols: 1 }, groups, nodes)

	return { tg: 1, groups, nodes, edges: [] }
}

function normalizeRect(rect, ox, oy) {
	if (!rect || typeof rect !== 'object') return null
	const x = rect.x ?? rect.left
	const y = rect.y ?? rect.top
	const w = rect.w ?? rect.width
	const h = rect.h ?? rect.height
	if (![x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v))) return null
	if (w <= 0 || h <= 0) return null
	return {
		x: Math.round(ox + x),
		y: Math.round(oy + y),
		w: Math.max(1, Math.round(w)),
		h: Math.max(1, Math.round(h)),
	}
}

/**
 * Convert a structured live DOM snapshot
 * (`{ tag, id, className, text, rect: { x, y, w, h }, styles, children }`)
 * directly into editable keyed Toucan Graph groups and nodes while preserving bounding rects.
 */
export function domSnapshotToToucanGraph(snapshot, { origin = { x: 0, y: 0 }, maxNodes = DEFAULT_MAX_NODES } = {}) {
	if (!snapshot || typeof snapshot !== 'object') {
		throw new TypeError('domSnapshotToToucanGraph: snapshot must be an object or array')
	}
	if (!Number.isFinite(maxNodes) || maxNodes <= 0) {
		throw new RangeError('domSnapshotToToucanGraph: maxNodes must be a positive number')
	}

	const ox = Number.isFinite(origin?.x) ? origin.x : 0
	const oy = Number.isFinite(origin?.y) ? origin.y : 0
	const limit = Math.floor(maxNodes)
	const nextKey = createKeyMaker('dom')
	const groups = []
	const nodes = []
	const visited = new WeakSet()

	const walk = (el, parentGroupKey) => {
		if (!el || typeof el !== 'object') return
		if (visited.has(el)) return
		visited.add(el)
		const tag = String(el.tag ?? 'div').toLowerCase().trim() || 'div'
		if (STRIP_CONTENT_TAGS.has(tag) || STRIP_META_TAGS.has(tag)) return

		const css = normalizeStyleObject(el.styles)
		if (css.display === 'none' || css.visibility === 'hidden') return

		const id = typeof el.id === 'string' && el.id.trim() ? el.id.trim() : undefined
		const className = typeof el.className === 'string' && el.className.trim() ? el.className.trim() : undefined
		const rawText = collapseText(decodeHtmlEntities(String(el.text ?? el.value ?? el.placeholder ?? '')))
		const children = Array.isArray(el.children) ? el.children : []
		const box = normalizeRect(el.rect, ox, oy)

		// Transparent wrappers (html, body, ul, ol) or unkeyed plain div with children.
		const isSemantic = SEMANTIC_CONTAINERS.has(tag) || (tag === 'div' && Boolean(id || className || css['background-color'] || css.background || css['border-color']))
		const isLeafTag = HEADING_TAGS.has(tag) || LEAF_TEXT_TAGS.has(tag) || INTERACTIVE_TAGS.has(tag) || tag === 'img'

		if (isSemantic && children.length > 0 && !isLeafTag) {
			if (groups.length + 1 > limit) {
				throw new RangeError(`DOM snapshot exceeds maxNodes limit (${groups.length + 1} groups > ${limit})`)
			}
			const label = containerLabel(tag, { id, class: className, 'aria-label': el.ariaLabel })
			const key = nextKey(tag, id, label)
			const groupEntry = {
				key,
				label,
				parent: parentGroupKey,
				...(box && { box }),
				meta: {
					source: 'dom-snapshot',
					tag,
					...(id && { id }),
					...(className && { className }),
				},
			}
			groups.push(groupEntry)
			for (const child of children) walk(child, key)
			// If a container lacked its own rect, wrap its placed children deterministically.
			if (!groupEntry.box) {
				const innerBoxes = [
					...nodes.filter((n) => n.group === key && n.box).map((n) => n.box),
					...groups.filter((g) => g.parent === key && g.box).map((g) => g.box),
				]
				if (innerBoxes.length) {
					const minX = Math.min(...innerBoxes.map((b) => b.x))
					const minY = Math.min(...innerBoxes.map((b) => b.y))
					const maxX = Math.max(...innerBoxes.map((b) => b.x + b.w))
					const maxY = Math.max(...innerBoxes.map((b) => b.y + b.h))
					groupEntry.box = {
						x: minX - PAD_X,
						y: minY - PAD_TOP,
						w: maxX - minX + PAD_X * 2,
						h: maxY - minY + PAD_TOP + PAD_BOTTOM,
					}
				} else {
					groupEntry.box = { x: Math.round(ox), y: Math.round(oy), w: 240, h: 120 }
				}
			}
			return
		}

		// Emit a node when this element is a leaf/interactive element or has direct text.
		if (isLeafTag || (rawText && children.length === 0)) {
			const text =
				tag === 'li' && rawText
					? rawText.startsWith('•') || rawText.startsWith('-')
						? rawText
						: `• ${rawText}`
					: tag === 'img'
						? rawText || (el.alt ? `[Image: ${collapseText(el.alt)}]` : '')
						: rawText || (tag === 'input' || tag === 'textarea' ? `[${el.type || tag}]` : '')

			if (text) {
				if (nodes.length + 1 > limit) {
					throw new RangeError(`DOM snapshot exceeds maxNodes limit (${nodes.length + 1} > ${limit})`)
				}
				const style = buildNodeStyle(tag, css, className)
				const fallbackSize = estimateNodeSize(tag, text, style)
				const key = nextKey(tag, id, text.slice(0, 24))
				nodes.push({
					key,
					text,
					group: parentGroupKey,
					box: box ?? { x: Math.round(ox), y: Math.round(oy), w: fallbackSize.w, h: fallbackSize.h },
					style,
					meta: {
						source: 'dom-snapshot',
						tag,
						...(id && { id }),
						...(className && { className }),
					},
				})
				return
			}
		}

		for (const child of children) walk(child, parentGroupKey)
	}

	if (Array.isArray(snapshot)) {
		for (const item of snapshot) walk(item, null)
	} else {
		walk(snapshot, null)
	}

	return { tg: 1, groups, nodes, edges: [] }
}
