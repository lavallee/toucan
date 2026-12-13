// routine: Import HTML
// description: Parse a pasted HTML snippet or live DOM element snapshot into editable canvas frames and boxes.
// engines: tldraw, excalidraw
// kind: content
// when: Someone pastes styled HTML or captures a DOM element snapshot and wants editable layers on the canvas.
// args: html (HTML string); snapshot (DOM snapshot object); origin ({ x, y }, default beside existing content); maxNodes (default 200); maxBytes (default 262144); move (boolean, default true)

const hasHtml = typeof args.html === 'string' && args.html.trim().length > 0
const hasSnapshot = args.snapshot && typeof args.snapshot === 'object'
if (!hasHtml && !hasSnapshot) {
	return { summary: 'Provide args.html (HTML snippet) or args.snapshot (DOM snapshot) to import.', changed: 0 }
}

const DEFAULT_MAX_NODES = 200
const DEFAULT_MAX_BYTES = 256 * 1024
const maxNodes = typeof args.maxNodes === 'number' && Number.isFinite(args.maxNodes) && args.maxNodes > 0 ? Math.floor(args.maxNodes) : DEFAULT_MAX_NODES
const maxBytes = typeof args.maxBytes === 'number' && Number.isFinite(args.maxBytes) && args.maxBytes > 0 ? Math.floor(args.maxBytes) : DEFAULT_MAX_BYTES

let origin = { x: 0, y: 0 }
if (args.origin && typeof args.origin === 'object' && Number.isFinite(args.origin.x) && Number.isFinite(args.origin.y)) {
	origin = { x: Math.round(args.origin.x), y: Math.round(args.origin.y) }
} else if (typeof toucan?.scene?.items === 'function') {
	const existing = toucan.scene.items().filter((it) => Number.isFinite(it.x) && Number.isFinite(it.y) && Number.isFinite(it.w) && Number.isFinite(it.h))
	if (existing.length) {
		const maxX = Math.max(...existing.map((it) => it.x + it.w))
		const minY = Math.min(...existing.map((it) => it.y))
		origin = { x: Math.round(maxX + 80), y: Math.round(minY) }
	}
}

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
	black: [0, 0, 0], white: [255, 255, 255], gray: [128, 128, 128], grey: [128, 128, 128],
	silver: [192, 192, 192], lightgray: [211, 211, 211], darkgray: [105, 105, 105], slate: [100, 116, 139],
	red: [224, 49, 49], crimson: [220, 20, 60], tomato: [255, 99, 71], pink: [248, 119, 119], rose: [244, 63, 94],
	orange: [225, 105, 25], amber: [245, 158, 11], gold: [255, 215, 0], yellow: [241, 172, 75],
	green: [9, 146, 104], emerald: [16, 185, 129], lime: [76, 176, 94], teal: [20, 184, 166],
	cyan: [6, 182, 212], lightblue: [75, 161, 241], blue: [68, 101, 233], indigo: [79, 70, 229],
	navy: [29, 29, 90], purple: [174, 62, 201], violet: [174, 62, 201], magenta: [217, 70, 239],
}

const NAMED_ENTITIES = {
	amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
	mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', copy: '\u00a9', reg: '\u00ae',
	trade: '\u2122', bull: '\u2022', middot: '\u00b7', rarr: '\u2192', larr: '\u2190',
	times: '\u00d7', laquo: '\u00ab', raquo: '\u00bb', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d',
}

const STRIP_CONTENT_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template'])
const RAW_STRIP_TAGS = new Set(['script', 'style', 'iframe', 'object', 'noscript', 'template', 'title'])
const STRIP_META_TAGS = new Set(['meta', 'base', 'link', 'title', 'head'])
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const SEMANTIC_CONTAINERS = new Set(['section', 'article', 'header', 'nav', 'main', 'aside', 'footer', 'form', 'fieldset', 'dialog'])
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const INTERACTIVE_TAGS = new Set(['button', 'a', 'input', 'textarea', 'select'])
const LEAF_TEXT_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'pre', 'figcaption', 'dt', 'dd', 'label'])
const SAFE_ATTRS = new Set(['id', 'class', 'style', 'type', 'placeholder', 'value', 'name', 'href', 'alt', 'role', 'aria-label', 'data-label', 'data-title'])

const PAD_X = 24
const PAD_TOP = 48
const PAD_BOTTOM = 24
const GAP_X = 20
const GAP_Y = 16
const DEFAULT_CARD_W = 360
const MIN_NODE_W = 100
const MIN_NODE_H = 44

const utf8Bytes = (s) => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length * 2)
const decodeEntities = (input) => {
	if (typeof input !== 'string' || !input.includes('&')) return String(input ?? '')
	return input.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z][a-zA-Z0-9]{1,15}));/g, (m, hex, dec, named) => {
		if (hex) {
			const cp = parseInt(hex, 16)
			return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
		}
		if (dec) {
			const cp = parseInt(dec, 10)
			return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
		}
		const lower = named.toLowerCase()
		return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower) ? NAMED_ENTITIES[lower] : m
	})
}

const hexToRgb = (hex) => {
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

const parseCssColor = (raw) => {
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
		return [Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1])))), Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2])))), Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3]))))]
	}
	for (const tok of val.split(/\s+/)) {
		if (tok.startsWith('#')) {
			const rgb = hexToRgb(tok)
			if (rgb) return rgb
		}
		if (Object.prototype.hasOwnProperty.call(CSS_NAMED_COLORS, tok)) return CSS_NAMED_COLORS[tok]
	}
	return null
}

const PALETTE_RGB = Object.entries(TOUCAN_COLORS).map(([k, h]) => [k, hexToRgb(h)])
const colorToken = (raw) => {
	if (!raw || typeof raw !== 'string') return undefined
	const direct = raw.trim().toLowerCase()
	if (Object.prototype.hasOwnProperty.call(TOUCAN_COLORS, direct)) return direct === 'white' ? undefined : direct
	const rgb = parseCssColor(raw)
	if (!rgb) return undefined
	let best
	let bestDist = Infinity
	for (const [name, target] of PALETTE_RGB) {
		if (name === 'white') continue
		const d = (rgb[0] - target[0]) ** 2 + (rgb[1] - target[1]) ** 2 + (rgb[2] - target[2]) ** 2
		if (d < bestDist) (bestDist = d), (best = name)
	}
	return best
}

const isNearWhite = (raw) => {
	const rgb = parseCssColor(raw)
	return Boolean(rgb && rgb[0] >= 242 && rgb[1] >= 242 && rgb[2] >= 242)
}
const isDark = (raw) => {
	const rgb = parseCssColor(raw)
	return Boolean(rgb && 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] < 140)
}
const parseInlineStyle = (s) => {
	const out = {}
	if (!s || typeof s !== 'string') return out
	for (const part of s.split(';')) {
		const i = part.indexOf(':')
		if (i <= 0) continue
		const k = part.slice(0, i).trim().toLowerCase()
		const v = part.slice(i + 1).trim()
		if (!k || !v || /(?:url\s*\(|expression\s*\(|javascript:|vbscript:|@import)/i.test(v)) continue
		out[k] = v
	}
	return out
}
const normStyles = (obj) => {
	const out = {}
	if (!obj || typeof obj !== 'object') return out
	for (const [k, v] of Object.entries(obj)) {
		if (v === undefined || v === null || typeof v === 'object') continue
		const val = String(v).trim()
		if (!val || /(?:url\s*\(|expression\s*\(|javascript:|vbscript:|@import)/i.test(val)) continue
		out[k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).toLowerCase()] = val
	}
	return out
}
const collapseText = (raw) => String(raw ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t\f\v]+/g, ' ').trim()).filter((l, i, a) => l || (i > 0 && i < a.length - 1)).join('\n').trim()
const slugify = (s, fb = 'item') => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || fb
const humanize = (s, fb) => String(s ?? '').trim().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase()) || fb
const isSafeUrl = (u) => {
	const c = String(u ?? '').replace(/[\u0000-\u0020]+/g, '').toLowerCase()
	if (!c) return false
	if (c.startsWith('https:') || c.startsWith('http:') || c.startsWith('mailto:') || c.startsWith('#') || c.startsWith('/')) return true
	const schemeEnd = c.search(/[/?#]/)
	return !(schemeEnd === -1 ? c : c.slice(0, schemeEnd)).includes(':')
}

const classHint = (cls) => {
	const hint = {}
	if (!cls || typeof cls !== 'string') return hint
	const CM = { blue: 'blue', indigo: 'blue', sky: 'light-blue', cyan: 'light-blue', primary: 'blue', red: 'red', rose: 'light-red', danger: 'red', error: 'red', green: 'green', emerald: 'green', success: 'green', yellow: 'yellow', amber: 'yellow', warning: 'orange', orange: 'orange', purple: 'violet', violet: 'violet', pink: 'light-violet', gray: 'grey', grey: 'grey', slate: 'grey', muted: 'grey', secondary: 'grey', dark: 'black', black: 'black' }
	for (const tok of cls.toLowerCase().split(/\s+/).filter(Boolean)) {
		const bg = /^bg-([a-z]+)(?:-\d+)?$/.exec(tok)
		if (bg && CM[bg[1]]) hint.bgColor = CM[bg[1]]
		const tx = /^text-([a-z]+)(?:-\d+)?$/.exec(tok)
		if (tx && CM[tx[1]]) hint.textColor = CM[tx[1]]
		const bt = /^(?:btn|badge|alert|tag)-([a-z]+)$/.exec(tok)
		if (bt && CM[bt[1]]) hint.accentColor = CM[bt[1]]
		if (tok === 'flex' || tok === 'flex-row') hint.layout = 'row'
		if (tok === 'flex-col' || tok === 'flex-column') hint.layout = 'column'
		const gr = /^grid-cols-(\d+)$/.exec(tok)
		if (gr) (hint.layout = 'grid'), (hint.cols = Math.max(1, Math.min(6, parseInt(gr[1], 10))))
		if (tok === 'rounded' || tok.startsWith('rounded-')) hint.rounded = true
	}
	return hint
}

const buildStyle = (tag, css, cls) => {
	const ch = classHint(cls)
	const bgRaw = css['background-color'] ?? css.background
	const bgTok = bgRaw && !isNearWhite(bgRaw) ? colorToken(bgRaw) : ch.bgColor
	const txTok = css.color ? colorToken(css.color) : ch.textColor
	const bdTok = css['border-color'] ? colorToken(css['border-color']) : undefined
	const accent = bgTok ?? ch.accentColor ?? bdTok ?? txTok
	const ta = (css['text-align'] ?? '').toLowerCase()
	const align = ta === 'center' ? 'middle' : ta === 'right' || ta === 'end' ? 'end' : ta === 'left' || ta === 'start' ? 'start' : undefined
	const bs = (css['border-style'] ?? '').toLowerCase()
	const dashCss = bs === 'dashed' ? 'dashed' : bs === 'dotted' ? 'dotted' : bs === 'none' ? 'none' : undefined
	const rounded = Boolean(css['border-radius'] && parseFloat(css['border-radius']) > 0) || ch.rounded

	if (HEADING_TAGS.has(tag)) {
		const sm = { h1: 'xl', h2: 'l', h3: 'm', h4: 's', h5: 's', h6: 's' }
		return { geo: rounded ? 'rounded' : 'rectangle', size: sm[tag] ?? 'm', color: accent ?? 'black', fill: bgTok ? 'semi' : 'none', dash: dashCss ?? (bgTok || bdTok ? 'solid' : 'none'), align: align ?? 'start' }
	}
	if (tag === 'button') {
		const c = accent ?? 'blue'
		const solid = Boolean(bgTok || ch.accentColor || !bgRaw)
		return { geo: 'rounded', size: 's', color: c, fill: solid ? 'solid' : 'semi', dash: dashCss ?? 'solid', align: align ?? 'middle', ...(solid && (bgRaw ? isDark(bgRaw) : c !== 'yellow' && c !== 'light-green' && c !== 'light-blue') && { label: 'white' }) }
	}
	if (tag === 'a') return { geo: 'rounded', size: 's', color: accent ?? 'blue', fill: bgTok ? 'semi' : 'none', dash: dashCss ?? (bgTok ? 'solid' : 'dashed'), align: align ?? 'middle' }
	if (tag === 'input' || tag === 'textarea' || tag === 'select') return { geo: 'rounded', size: 's', color: bdTok ?? accent ?? 'grey', fill: 'semi', dash: dashCss ?? 'solid', align: align ?? 'start' }
	if (tag === 'li') return { geo: 'rectangle', size: 's', color: accent ?? 'black', fill: bgTok ? 'semi' : 'none', dash: dashCss ?? (bgTok ? 'solid' : 'none'), align: align ?? 'start' }
	if (tag === 'img') return { geo: rounded ? 'rounded' : 'rectangle', size: 's', color: accent ?? 'grey', fill: 'pattern', dash: 'dashed', align: 'middle' }
	return { geo: rounded ? 'rounded' : 'rectangle', size: 's', color: accent ?? 'black', fill: bgTok || bdTok ? 'semi' : 'none', dash: dashCss ?? (bgTok || bdTok ? 'solid' : 'none'), align: align ?? 'start' }
}

const estimateSize = (tag, text, style) => {
	const sz = style?.size ?? 's'
	const charW = sz === 'xl' ? 14 : sz === 'l' ? 12.5 : sz === 'm' ? 11.5 : 10
	const lineH = sz === 'xl' ? 36 : sz === 'l' ? 30 : sz === 'm' ? 26 : 22
	const clean = String(text ?? '')
	if (tag === 'button' || tag === 'a') return { w: Math.max(MIN_NODE_W, Math.min(DEFAULT_CARD_W, Math.ceil((clean.length * charW + 32) / 10) * 10)), h: Math.max(MIN_NODE_H, Math.ceil((lineH + 18) / 10) * 10) }
	if (tag === 'input') return { w: 280, h: 48 }
	if (tag === 'textarea') return { w: 320, h: 96 }
	const w = DEFAULT_CARD_W
	const perLine = Math.max(8, Math.floor((w - 28) / charW))
	let lines = 0
	for (const p of clean.split('\n')) {
		const words = p.split(/\s+/).filter(Boolean)
		if (!words.length) { lines++; continue }
		let cur = 0
		lines++
		for (const wd of words) {
			if (cur && cur + 1 + wd.length > perLine) (lines++, (cur = wd.length))
			else cur += (cur ? 1 : 0) + wd.length
			while (cur > perLine) (lines++, (cur -= perLine))
		}
	}
	return { w, h: Math.max(MIN_NODE_H, Math.ceil((Math.max(1, lines) * lineH + 22) / 10) * 10) }
}

const containerLabel = (tag, attrs = {}) => {
	if (attrs['aria-label']) return attrs['aria-label']
	if (attrs['data-title']) return attrs['data-title']
	if (attrs['data-label']) return attrs['data-label']
	if (attrs.id) return humanize(attrs.id, humanize(tag, 'Section'))
	if (attrs.class) {
		const first = attrs.class.split(/\s+/).find((c) => c && !/^(?:flex|grid|p-\d|px-\d|py-\d|m-\d|w-|h-|bg-|text-|gap-|items-|justify-|rounded)/.test(c))
		if (first) return humanize(first, humanize(tag, 'Section'))
	}
	return humanize(tag, 'Section')
}

const makeKey = (prefix) => {
	const used = new Set()
	return (tag, id, hint) => {
		const base = id ? `${prefix}:${slugify(id, tag)}` : `${prefix}:${tag}:${slugify(hint, 'item')}`
		let k = base
		let n = 2
		while (used.has(k)) k = `${base}-${n++}`
		used.add(k)
		return k
	}
}

function convertHtml(html) {
	const bytes = utf8Bytes(html)
	if (bytes > maxBytes) throw new RangeError(`HTML input exceeds maxBytes limit (${bytes} > ${maxBytes})`)

	const isAlpha = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
	const isNameCh = (c) => isAlpha(c) || (c >= 48 && c <= 57) || c === 58 || c === 45
	const isWs = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12
	const skipRawBody = (src, startPos, tag) => {
		const n = src.length
		const tlen = tag.length
		let pos = startPos
		while (pos < n) {
			const ci = src.indexOf('</', pos)
			if (ci === -1) return n
			const ns = ci + 2
			const ne = ns + tlen
			if (ne <= n && src.slice(ns, ne).toLowerCase() === tag && (ne === n || isWs(src.charCodeAt(ne)) || src.charCodeAt(ne) === 62 || src.charCodeAt(ne) === 47)) {
				const gt = src.indexOf('>', ne)
				return gt === -1 ? n : gt + 1
			}
			pos = ns
		}
		return n
	}

	const root = { type: 'root', tag: 'root', attrs: {}, children: [] }
	const stack = [root]
	const len = html.length
	let i = 0
	let textStart = 0
	const flushText = (end) => {
		if (end > textStart) {
			const chunk = decodeEntities(html.slice(textStart, end))
			if (chunk) stack[stack.length - 1].children.push({ type: 'text', text: chunk })
		}
	}

	while (i < len) {
		const lt = html.indexOf('<', i)
		if (lt === -1) { flushText(len); break }
		i = lt
		if (html.startsWith('<!--', i)) { flushText(i); const e = html.indexOf('-->', i + 4); i = e === -1 ? len : e + 3; textStart = i; continue }
		if (html.startsWith('<?', i)) { flushText(i); const e = html.indexOf('?>', i + 2); i = e === -1 ? len : e + 2; textStart = i; continue }
		if (html.startsWith('<!', i)) { flushText(i); const e = html.indexOf('>', i + 2); i = e === -1 ? len : e + 1; textStart = i; continue }

		let j = i + 1
		const closing = j < len && html.charCodeAt(j) === 47
		if (closing) j++
		if (j >= len || !isAlpha(html.charCodeAt(j))) { i++; continue }
		const nameStart = j
		j++
		while (j < len && isNameCh(html.charCodeAt(j))) j++
		const nameEnd = j
		if (j < len) {
			const nc = html.charCodeAt(j)
			if (!isWs(nc) && nc !== 62 && nc !== 47) { i++; continue }
		}

		let k = nameEnd
		let quote = 0
		let lastNonWs = 0
		while (k < len) {
			const ch = html.charCodeAt(k)
			if (quote !== 0) {
				if (ch === quote) { quote = 0; lastNonWs = ch }
			} else if (ch === 34 || ch === 39) {
				quote = ch
				lastNonWs = ch
			} else if (ch === 62) {
				break
			} else if (!isWs(ch)) {
				lastNonWs = ch
			}
			k++
		}
		if (k >= len) { flushText(i); textStart = len; break }

		flushText(i)
		const tag = html.slice(nameStart, nameEnd).toLowerCase()
		const selfClose = !closing && (lastNonWs === 47 || VOID_TAGS.has(tag))
		const attrEnd = !closing && lastNonWs === 47 ? k - 1 : k
		const attrStr = !closing && attrEnd > nameEnd ? html.slice(nameEnd, attrEnd) : ''
		i = k + 1
		textStart = i

		if (RAW_STRIP_TAGS.has(tag)) {
			if (!closing) { i = skipRawBody(html, i, tag); textStart = i }
			continue
		}
		if (STRIP_CONTENT_TAGS.has(tag) || STRIP_META_TAGS.has(tag)) continue
		if (closing) {
			for (let s = stack.length - 1; s >= 1; s--) if (stack[s].tag === tag) { stack.length = s; break }
			continue
		}
		const attrs = {}
		const are = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
		let am
		while ((am = are.exec(attrStr)) !== null) {
			const an = am[1].toLowerCase()
			if (/^on[a-z]/.test(an) || !SAFE_ATTRS.has(an)) continue
			const av = decodeEntities(am[2] ?? am[3] ?? am[4] ?? '').trim()
			if (an === 'href' && !isSafeUrl(av)) continue
			attrs[an] = av
		}
		const node = { type: 'element', tag, attrs, children: [] }
		stack[stack.length - 1].children.push(node)
		if (!selfClose) stack.push(node)
	}

	const extractText = (el) => {
		if (!el) return ''
		if (el.type === 'text') return el.text
		if (el.tag === 'br') return '\n'
		if (el.tag === 'input' || el.tag === 'textarea') return collapseText(el.attrs?.value || el.attrs?.placeholder || el.attrs?.['aria-label'] || (el.children ?? []).map(extractText).join(''))
		return collapseText((el.children ?? []).map(extractText).filter(Boolean).join(' '))
	}

	const nextKey = makeKey('html')
	const counts = { nodes: 0, groups: 0 }
	const checkCap = () => {
		if (counts.nodes > maxNodes) throw new RangeError(`HTML input exceeds maxNodes limit (${counts.nodes} > ${maxNodes})`)
		if (counts.groups > maxNodes) throw new RangeError(`HTML input exceeds maxNodes limit (${counts.groups} groups > ${maxNodes})`)
	}
	const isContainer = (el) => {
		if (SEMANTIC_CONTAINERS.has(el.tag)) return true
		if (el.tag !== 'div') return false
		const a = el.attrs ?? {}
		if (a.id || a.class || a['aria-label'] || a['data-title']) return true
		const c = parseInlineStyle(a.style)
		return Boolean(c.background || c['background-color'] || c.border || c['border-color'] || c.display === 'flex' || c.display === 'grid')
	}
	const detectFlow = (tag, css, cls) => {
		const ch = classHint(cls)
		const d = (css.display ?? '').toLowerCase()
		if (d === 'grid' || ch.layout === 'grid') {
			let cols = ch.cols ?? 2
			const gc = css['grid-template-columns'] ?? ''
			const rep = /repeat\(\s*(\d+)/i.exec(gc)
			if (rep) cols = Math.max(1, Math.min(6, parseInt(rep[1], 10)))
			else if (gc.trim().split(/\s+/).length > 1) cols = Math.min(6, gc.trim().split(/\s+/).length)
			return { mode: 'grid', cols }
		}
		if (d === 'flex' || d === 'inline-flex') return { mode: (css['flex-direction'] ?? '').toLowerCase().startsWith('column') ? 'column' : 'row', cols: 1 }
		if (ch.layout === 'row') return { mode: 'row', cols: 1 }
		if (ch.layout === 'column') return { mode: 'column', cols: 1 }
		return { mode: tag === 'nav' || tag === 'header' ? 'row' : 'column', cols: 1 }
	}

	const build = (ast) => {
		const out = []
		const pushNode = (tag, text, attrs, css) => {
			const clean = collapseText(text)
			if (!clean && tag !== 'input' && tag !== 'textarea') return
			counts.nodes++
			checkCap()
			const finalText = tag === 'li' ? (clean.startsWith('•') || clean.startsWith('-') ? clean : `• ${clean}`) : clean
			const style = buildStyle(tag, css, attrs.class)
			const sz = estimateSize(tag, finalText, style)
			out.push({ kind: 'node', key: nextKey(tag, attrs.id, finalText.slice(0, 24)), text: finalText, style, w: sz.w, h: sz.h, meta: { source: 'html-import', tag, ...(attrs.id && { id: attrs.id }), ...(attrs.class && { className: attrs.class }), ...(attrs.href && { href: attrs.href }), ...(attrs.type && { inputType: attrs.type }) } })
		}
		for (const c of ast.children ?? []) {
			if (c.type === 'text') { const t = collapseText(c.text); if (t) pushNode('p', t, {}, {}); continue }
			if (c.type !== 'element') continue
			const a = c.attrs ?? {}
			const css = parseInlineStyle(a.style)
			if (css.display === 'none' || css.visibility === 'hidden') continue
			if (c.tag === 'html' || c.tag === 'body' || c.tag === 'ul' || c.tag === 'ol' || c.tag === 'dl' || c.tag === 'tbody' || c.tag === 'thead' || c.tag === 'tr') { out.push(...build(c)); continue }
			const hasEl = (c.children ?? []).some((x) => x.type === 'element' && x.tag !== 'br')
			if (c.tag === 'div' && !isContainer(c)) { if (hasEl) out.push(...build(c)); else pushNode('p', extractText(c), a, css); continue }
			if (c.tag === 'input' || c.tag === 'textarea' || c.tag === 'select') { pushNode(c.tag, collapseText(a.value || a.placeholder || a['aria-label'] || extractText(c)) || `[${a.type || c.tag}]`, a, css); continue }
			if (c.tag === 'img') { const alt = collapseText(a.alt || a['aria-label']); if (alt) pushNode('img', `[Image: ${alt}]`, a, css); continue }
			if (HEADING_TAGS.has(c.tag) || LEAF_TEXT_TAGS.has(c.tag) || c.tag === 'button' || c.tag === 'a') { const t = extractText(c); if (t) pushNode(c.tag, t, a, css); continue }
			if (isContainer(c)) {
				const sub = build(c)
				if (!sub.length) { const d = extractText(c); if (d) pushNode('card', d, a, css); continue }
				counts.groups++
				checkCap()
				const label = containerLabel(c.tag, a)
				out.push({ kind: 'group', key: nextKey(c.tag, a.id, label), label, flow: detectFlow(c.tag, css, a.class), children: sub, meta: { source: 'html-import', tag: c.tag, ...(a.id && { id: a.id }), ...(a.class && { className: a.class }) } })
				continue
			}
			if (hasEl) out.push(...build(c))
			else { const t = extractText(c); if (t) pushNode(c.tag, t, a, css) }
		}
		return out
	}

	const measure = (item) => {
		if (item.kind === 'node') return { w: item.w, h: item.h }
		const kids = item.children.map((c) => ({ c, s: measure(c) }))
		const mode = item.flow?.mode ?? 'column'
		if (mode === 'row') {
			item.w = Math.max(220, kids.reduce((sum, x, i) => sum + x.s.w + (i ? GAP_X : 0), 0) + PAD_X * 2)
			item.h = Math.max(100, kids.reduce((mx, x) => Math.max(mx, x.s.h), MIN_NODE_H) + PAD_TOP + PAD_BOTTOM)
			return { w: item.w, h: item.h }
		}
		if (mode === 'grid') {
			const cols = Math.max(1, item.flow?.cols ?? 2)
			const cw = new Array(cols).fill(0)
			const rh = []
			kids.forEach((x, idx) => {
				cw[idx % cols] = Math.max(cw[idx % cols], x.s.w)
				rh[Math.floor(idx / cols)] = Math.max(rh[Math.floor(idx / cols)] ?? 0, x.s.h)
			})
			item._cw = cw
			item._rh = rh
			item.w = Math.max(240, cw.reduce((s, w, i) => s + w + (i ? GAP_X : 0), 0) + PAD_X * 2)
			item.h = Math.max(100, rh.reduce((s, h, i) => s + h + (i ? GAP_Y : 0), 0) + PAD_TOP + PAD_BOTTOM)
			return { w: item.w, h: item.h }
		}
		item.w = Math.max(240, kids.reduce((mx, x) => Math.max(mx, x.s.w), 200) + PAD_X * 2)
		item.h = Math.max(100, kids.reduce((sum, x, i) => sum + x.s.h + (i ? GAP_Y : 0), 0) + PAD_TOP + PAD_BOTTOM)
		return { w: item.w, h: item.h }
	}

	const groups = []
	const nodes = []
	const placeSingle = (item, x, y, parentKey) => {
		const box = { x: Math.round(x), y: Math.round(y), w: Math.round(item.w), h: Math.round(item.h) }
		if (item.kind === 'node') {
			nodes.push({ key: item.key, text: item.text, group: parentKey, box, style: item.style, meta: item.meta })
			return
		}
		groups.push({ key: item.key, label: item.label, parent: parentKey, box, meta: item.meta })
		placeList(item.children, x + PAD_X, y + PAD_TOP, item.key, { ...(item.flow ?? { mode: 'column', cols: 1 }), _cw: item._cw, _rh: item._rh })
	}
	const placeList = (items, x0, y0, parentKey, flow) => {
		const mode = flow?.mode ?? 'column'
		if (mode === 'row') {
			let cx = x0
			for (const it of items) (placeSingle(it, cx, y0, parentKey), (cx += it.w + GAP_X))
			return
		}
		if (mode === 'grid') {
			const cols = Math.max(1, flow?.cols ?? 2)
			const cw = flow._cw ?? []
			const rh = flow._rh ?? []
			let ry = y0
			let pr = 0
			items.forEach((it, idx) => {
				const c = idx % cols
				const r = Math.floor(idx / cols)
				if (r > pr) { for (let k = pr; k < r; k++) ry += (rh[k] ?? MIN_NODE_H) + GAP_Y; pr = r }
				let cx = x0
				for (let k = 0; k < c; k++) cx += (cw[k] ?? DEFAULT_CARD_W) + GAP_X
				placeSingle(it, cx, ry, parentKey)
			})
			return
		}
		let cy = y0
		for (const it of items) (placeSingle(it, x0, cy, parentKey), (cy += it.h + GAP_Y))
	}

	const items = build(root)
	for (const it of items) measure(it)
	placeList(items, origin.x, origin.y, null, { mode: 'column', cols: 1 })
	return { tg: 1, groups, nodes, edges: [] }
}

function convertSnapshot(snapshot) {
	const nextKey = makeKey('dom')
	const groups = []
	const nodes = []
	const visited = new WeakSet()
	const normRect = (r) => {
		if (!r || typeof r !== 'object') return null
		const x = r.x ?? r.left
		const y = r.y ?? r.top
		const w = r.w ?? r.width
		const h = r.h ?? r.height
		if (![x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v)) || w <= 0 || h <= 0) return null
		return { x: Math.round(origin.x + x), y: Math.round(origin.y + y), w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
	}
	const walk = (el, parentKey) => {
		if (!el || typeof el !== 'object') return
		if (visited.has(el)) return
		visited.add(el)
		const tag = String(el.tag ?? 'div').toLowerCase().trim() || 'div'
		if (STRIP_CONTENT_TAGS.has(tag) || STRIP_META_TAGS.has(tag)) return
		const css = normStyles(el.styles)
		if (css.display === 'none' || css.visibility === 'hidden') return
		const id = typeof el.id === 'string' && el.id.trim() ? el.id.trim() : undefined
		const cls = typeof el.className === 'string' && el.className.trim() ? el.className.trim() : undefined
		const rawText = collapseText(decodeEntities(String(el.text ?? el.value ?? el.placeholder ?? '')))
		const children = Array.isArray(el.children) ? el.children : []
		const box = normRect(el.rect)
		const isSem = SEMANTIC_CONTAINERS.has(tag) || (tag === 'div' && Boolean(id || cls || css['background-color'] || css.background || css['border-color']))
		const isLeaf = HEADING_TAGS.has(tag) || LEAF_TEXT_TAGS.has(tag) || INTERACTIVE_TAGS.has(tag) || tag === 'img'
		if (isSem && children.length > 0 && !isLeaf) {
			if (groups.length + 1 > maxNodes) throw new RangeError(`DOM snapshot exceeds maxNodes limit (${groups.length + 1} groups > ${maxNodes})`)
			const label = containerLabel(tag, { id, class: cls, 'aria-label': el.ariaLabel })
			const key = nextKey(tag, id, label)
			const entry = { key, label, parent: parentKey, ...(box && { box }), meta: { source: 'dom-snapshot', tag, ...(id && { id }), ...(cls && { className: cls }) } }
			groups.push(entry)
			for (const ch of children) walk(ch, key)
			if (!entry.box) {
				const inner = [...nodes.filter((n) => n.group === key && n.box).map((n) => n.box), ...groups.filter((g) => g.parent === key && g.box).map((g) => g.box)]
				if (inner.length) {
					const minX = Math.min(...inner.map((b) => b.x))
					const minY = Math.min(...inner.map((b) => b.y))
					entry.box = { x: minX - PAD_X, y: minY - PAD_TOP, w: Math.max(...inner.map((b) => b.x + b.w)) - minX + PAD_X * 2, h: Math.max(...inner.map((b) => b.y + b.h)) - minY + PAD_TOP + PAD_BOTTOM }
				} else entry.box = { x: origin.x, y: origin.y, w: 240, h: 120 }
			}
			return
		}
		if (isLeaf || (rawText && children.length === 0)) {
			const text = tag === 'li' && rawText ? (rawText.startsWith('•') || rawText.startsWith('-') ? rawText : `• ${rawText}`) : tag === 'img' ? rawText || (el.alt ? `[Image: ${collapseText(el.alt)}]` : '') : rawText || (tag === 'input' || tag === 'textarea' ? `[${el.type || tag}]` : '')
			if (text) {
				if (nodes.length + 1 > maxNodes) throw new RangeError(`DOM snapshot exceeds maxNodes limit (${nodes.length + 1} > ${maxNodes})`)
				const style = buildStyle(tag, css, cls)
				const fb = estimateSize(tag, text, style)
				nodes.push({ key: nextKey(tag, id, text.slice(0, 24)), text, group: parentKey, box: box ?? { x: origin.x, y: origin.y, w: fb.w, h: fb.h }, style, meta: { source: 'dom-snapshot', tag, ...(id && { id }), ...(cls && { className: cls }) } })
				return
			}
		}
		for (const ch of children) walk(ch, parentKey)
	}
	if (Array.isArray(snapshot)) for (const item of snapshot) walk(item, null)
	else walk(snapshot, null)
	return { tg: 1, groups, nodes, edges: [] }
}

let graph
let sourceKind
try {
	if (hasSnapshot) {
		graph = convertSnapshot(args.snapshot)
		sourceKind = 'DOM snapshot'
	} else {
		graph = convertHtml(args.html)
		sourceKind = 'HTML'
	}
} catch (err) {
	const msg = err instanceof Error ? err.message : String(err)
	return { summary: `HTML import rejected: ${msg}`, changed: 0, error: msg }
}

if (!graph.groups.length && !graph.nodes.length) {
	return { summary: 'No importable HTML elements found.', changed: 0, groups: 0, nodes: 0, graph }
}

await toucan.applyGraph(graph, { move: args.move !== false })
const total = graph.groups.length + graph.nodes.length
return {
	summary: `Imported ${graph.nodes.length} node${graph.nodes.length === 1 ? '' : 's'} and ${graph.groups.length} group${graph.groups.length === 1 ? '' : 's'} from ${sourceKind}.`,
	changed: total,
	groups: graph.groups.length,
	nodes: graph.nodes.length,
	graph,
}
