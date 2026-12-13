// Server-side lightweight SVG preview renderer and cache for MCP picture requests.
// Renders a Toucan Graph (lib/tg.mjs) directly from the server's authoritative document
// without needing a live browser tab or cold-starting headless Chromium.

import { COLORS } from '../lib/tg.mjs'
import { normalizeKeys } from '../lib/export-utils.mjs'

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])

function strokeOf(style) {
	return COLORS[style?.color] ?? '#1d1d1d'
}

function fillOf(style) {
	const color = strokeOf(style)
	const fill = style?.fill ?? 'none'
	if (style?.geo === 'note') return '#fff9db'
	if (style?.geo === 'text') return 'none'
	if (fill === 'solid') return color
	if (fill === 'semi' || fill === 'fill' || fill === 'pattern' || fill === 'lined-fill') return `${color}1f`
	return '#ffffff'
}

function textColorOf(style) {
	if (style?.label && COLORS[style.label]) return COLORS[style.label]
	if (style?.fill === 'solid' && style?.color && style.color !== 'white' && style.color !== 'yellow') return '#ffffff'
	return '#1d1d1d'
}

function dashArray(dash) {
	if (dash === 'dashed') return '6 4'
	if (dash === 'dotted') return '2 4'
	return null
}

function wrapLines(text, maxChars) {
	const raw = String(text ?? '').trim()
	if (!raw) return []
	const limit = Math.max(8, maxChars)
	const out = []
	for (const para of raw.split('\n')) {
		const words = para.split(/\s+/).filter(Boolean)
		if (!words.length) continue
		let line = words[0]
		for (let i = 1; i < words.length; i++) {
			if (line.length + 1 + words[i].length <= limit) line += ` ${words[i]}`
			else {
				out.push(line)
				line = words[i]
			}
		}
		out.push(line)
	}
	return out.slice(0, 6)
}

function filterGraph(tg, keys) {
	const wanted = normalizeKeys(keys)
	if (wanted === null) return tg
	if (!wanted.length) return { groups: [], nodes: [], edges: [] }
	const want = new Set(wanted)
	const groupSet = new Set()
	const groups = tg.groups ?? []
	const nodes = tg.nodes ?? []
	const edges = tg.edges ?? []
	for (const g of groups) if (want.has(g.key)) groupSet.add(g.key)
	let grew = true
	while (grew) {
		grew = false
		for (const g of groups) {
			if (g.parent && groupSet.has(g.parent) && !groupSet.has(g.key)) {
				groupSet.add(g.key)
				grew = true
			}
		}
	}
	const keptGroups = groups.filter((g) => groupSet.has(g.key))
	const keptNodes = nodes.filter((n) => want.has(n.key) || (n.group && groupSet.has(n.group)))
	const nodeKeys = new Set([...keptNodes.map((n) => n.key), ...keptGroups.map((g) => g.key)])
	const keptEdges = edges.filter((e) => (e.key && want.has(e.key)) || (nodeKeys.has(e.from) && nodeKeys.has(e.to)))
	return { groups: keptGroups, nodes: keptNodes, edges: keptEdges }
}

function boxEdgePoint(box, tx, ty) {
	const cx = box.x + box.w / 2
	const cy = box.y + box.h / 2
	const dx = tx - cx
	const dy = ty - cy
	if (dx === 0 && dy === 0) return { x: cx, y: cy }
	const hw = Math.max(1, box.w / 2)
	const hh = Math.max(1, box.h / 2)
	const scale = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh)
	return { x: cx + dx * scale, y: cy + dy * scale }
}

/**
 * Render a Toucan Graph (`{ groups, nodes, edges }`) into a standalone lightweight SVG.
 * Pure JS, zero browser dependencies, sub-millisecond for typical canvases.
 */
export function renderGraphSvg(tg, { title = '', padding = 24, keys = null } = {}) {
	const graph = filterGraph(tg ?? {}, keys)
	const groups = (graph.groups ?? []).filter((g) => g.box && Number.isFinite(g.box.x) && Number.isFinite(g.box.y))
	const nodes = (graph.nodes ?? []).filter((n) => n.box && Number.isFinite(n.box.x) && Number.isFinite(n.box.y))
	const edges = graph.edges ?? []

	if (!groups.length && !nodes.length) {
		return { svg: null, width: 0, height: 0, source: 'server-svg' }
	}

	let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
	const include = (b) => {
		const w = Math.max(1, Number(b.w) || 120)
		const h = Math.max(1, Number(b.h) || 48)
		if (b.x < minX) minX = b.x
		if (b.y < minY) minY = b.y
		if (b.x + w > maxX) maxX = b.x + w
		if (b.y + h > maxY) maxY = b.y + h
	}
	for (const g of groups) include(g.box)
	for (const n of nodes) include(n.box)

	const pad = Math.max(0, Number(padding) || 24)
	const vx = Math.floor(minX - pad)
	const vy = Math.floor(minY - pad)
	const width = Math.max(1, Math.ceil(maxX - minX + pad * 2))
	const height = Math.max(1, Math.ceil(maxY - minY + pad * 2))

	const byKey = new Map()
	for (const g of groups) byKey.set(g.key, g.box)
	for (const n of nodes) byKey.set(n.key, n.box)

	const parts = []
	parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${width} ${height}" width="${width}" height="${height}" data-toucan-source="server-svg">`)
	if (title) parts.push(`<title>${esc(title)}</title>`)
	parts.push(
		'<defs><marker id="toucan-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="context-stroke"/></marker></defs>',
	)
	parts.push(`<rect x="${vx}" y="${vy}" width="${width}" height="${height}" fill="#ffffff"/>`)

	// Groups / frames first so nodes sit above them.
	for (const g of groups) {
		const { x, y, w = 200, h = 120 } = g.box
		parts.push(`<g data-key="${esc(g.key)}">`)
		parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#f8f9fa" stroke="#ced4da" stroke-width="1.5" stroke-dasharray="6 4"/>`)
		if (g.label) {
			parts.push(`<text x="${x + 12}" y="${y + 20}" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="13" font-weight="600" fill="#495057">${esc(g.label)}</text>`)
		}
		parts.push('</g>')
	}

	// Edges
	for (const e of edges) {
		const fromBox = byKey.get(e.from)
		const toBox = byKey.get(e.to)
		if (!fromBox || !toBox) continue
		const tc = { x: toBox.x + (toBox.w || 120) / 2, y: toBox.y + (toBox.h || 48) / 2 }
		const fc = { x: fromBox.x + (fromBox.w || 120) / 2, y: fromBox.y + (fromBox.h || 48) / 2 }
		const p1 = boxEdgePoint(fromBox, tc.x, tc.y)
		const p2 = boxEdgePoint(toBox, fc.x, fc.y)
		const stroke = strokeOf(e.style)
		const dash = dashArray(e.style?.dash)
		parts.push(
			`<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${stroke}" stroke-width="1.75"${dash ? ` stroke-dasharray="${dash}"` : ''} marker-end="url(#toucan-arrow)"/>`,
		)
		if (e.label) {
			const mx = ((p1.x + p2.x) / 2).toFixed(1)
			const my = ((p1.y + p2.y) / 2 - 6).toFixed(1)
			parts.push(`<text x="${mx}" y="${my}" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="11" fill="#495057">${esc(e.label)}</text>`)
		}
	}

	// Nodes
	for (const n of nodes) {
		const x = n.box.x
		const y = n.box.y
		const w = Math.max(1, n.box.w || 120)
		const h = Math.max(1, n.box.h || 48)
		const geo = n.style?.geo ?? 'rectangle'
		const stroke = strokeOf(n.style)
		const fill = fillOf(n.style)
		const dash = dashArray(n.style?.dash)
		const strokeAttr = geo === 'text' || n.style?.dash === 'none' ? 'none' : stroke
		const sw = geo === 'text' || n.style?.dash === 'none' ? 0 : 1.75
		const dashAttr = dash ? ` stroke-dasharray="${dash}"` : ''

		parts.push(`<g data-key="${esc(n.key)}">`)
		if (geo === 'ellipse' || geo === 'oval') {
			parts.push(`<ellipse cx="${(x + w / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" rx="${(w / 2).toFixed(1)}" ry="${(h / 2).toFixed(1)}" fill="${fill}" stroke="${strokeAttr}" stroke-width="${sw}"${dashAttr}/>`)
		} else if (geo === 'diamond' || geo === 'rhombus') {
			const cx = x + w / 2, cy = y + h / 2
			parts.push(`<polygon points="${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}" fill="${fill}" stroke="${strokeAttr}" stroke-width="${sw}"${dashAttr}/>`)
		} else if (geo !== 'text') {
			const rx = geo === 'rounded' || geo === 'cloud' ? 12 : geo === 'note' ? 4 : 6
			parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${strokeAttr}" stroke-width="${sw}"${dashAttr}/>`)
		}

		const lines = wrapLines(n.text, Math.floor((w - 16) / 7.2))
		if (lines.length) {
			const lineHeight = 16
			const startY = y + h / 2 - ((lines.length - 1) * lineHeight) / 2 + 4
			const textFill = textColorOf(n.style)
			parts.push(`<text x="${(x + w / 2).toFixed(1)}" y="${startY.toFixed(1)}" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="13" fill="${textFill}">`)
			for (let i = 0; i < lines.length; i++) {
				parts.push(`<tspan x="${(x + w / 2).toFixed(1)}"${i ? ` dy="${lineHeight}"` : ''}>${esc(lines[i])}</tspan>`)
			}
			parts.push('</text>')
		}
		parts.push('</g>')
	}

	parts.push('</svg>')
	return { svg: parts.join(''), width, height, source: 'server-svg' }
}

/**
 * Bounded LRU cache for rendered SVG pictures keyed by canvas + variant and validated by `updated`.
 */
export function createPictureCache({ maxEntries = 32 } = {}) {
	const limit = Math.max(1, Number(maxEntries) || 32)
	const entries = new Map() // cacheKey -> { canvas, updated, svg, width, height, source }
	const stats = { hits: 0, misses: 0 }

	function get(cacheKey, updated) {
		const hit = entries.get(cacheKey)
		if (!hit || hit.updated !== updated) {
			stats.misses++
			if (hit) entries.delete(cacheKey)
			return null
		}
		// Refresh LRU order
		entries.delete(cacheKey)
		entries.set(cacheKey, hit)
		stats.hits++
		return hit
	}

	function set(cacheKey, canvas, updated, value) {
		if (entries.has(cacheKey)) entries.delete(cacheKey)
		entries.set(cacheKey, { canvas, updated, ...value })
		while (entries.size > limit) {
			const oldest = entries.keys().next().value
			entries.delete(oldest)
		}
	}

	function invalidate(canvas) {
		for (const [k, v] of entries) {
			if (v.canvas === canvas) entries.delete(k)
		}
	}

	return { get, set, invalidate, stats: () => ({ ...stats, size: entries.size, maxEntries: limit }) }
}
