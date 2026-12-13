// Pure, deterministic Miro Flows-style synthesis exit ramp.
// Turns selected sticky clusters into dry-run Daymark task plans or self-contained HTML specs.

import { normalizeBox, placeBesideView } from './spatial-browse.mjs'

const DEFAULT_PROXIMITY = 140
const DEFAULT_CARD_GAP = 64
const DEFAULT_CARD_WIDTH = 360
const DEFAULT_CARD_HEIGHT = 240
const VALID_DAYMARK_MODES = new Set(['propose', 'add'])
const HTML_ESCAPE = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;',
}

/** Strictly escape untrusted text for HTML body and attribute contexts. */
export function escapeHtml(value) {
	return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE[ch])
}

function cleanText(raw) {
	if (typeof raw !== 'string') return ''
	return raw.replace(/\r\n?/g, '\n').trim()
}

function normalizeForDedup(text) {
	return text.replace(/\s+/g, ' ').trim().toLowerCase()
}

function isQuestionText(text) {
	const firstLine = text.split('\n')[0].trim()
	return /\?\s*$/.test(text) || /^(?:q|question|open question)\s*:/i.test(firstLine)
}

function boxDistance(a, b) {
	const dx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)))
	const dy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)))
	return Math.hypot(dx, dy)
}

function unionBounds(boxes) {
	const valid = boxes.filter(Boolean)
	if (!valid.length) return null
	const x = Math.min(...valid.map((b) => b.x))
	const y = Math.min(...valid.map((b) => b.y))
	const maxX = Math.max(...valid.map((b) => b.x + b.w))
	const maxY = Math.max(...valid.map((b) => b.y + b.h))
	return { x, y, w: maxX - x, h: maxY - y }
}

function slugify(value, fallback = 'cluster') {
	const slug = String(value ?? '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
	return slug || fallback
}

function truncateLine(text, max = 96) {
	const oneLine = text.replace(/\s+/g, ' ').trim()
	if (oneLine.length <= max) return oneLine
	const cut = oneLine.slice(0, max - 1)
	const space = cut.lastIndexOf(' ')
	return `${space > 24 ? cut.slice(0, space) : cut}…`
}

function shapeKind(shape) {
	if (typeof shape.kind === 'string' && shape.kind) return shape.kind
	if (shape.type === 'note') return 'note'
	if (shape.type === 'frame') return 'frame'
	if (shape.type === 'arrow' || shape.type === 'line') return 'arrow'
	if (shape.type === 'text') return 'text'
	return 'box'
}

function shapeBox(shape) {
	return normalizeBox(shape.box ?? shape.props ?? shape)
}

function shapeText(shape) {
	const raw = shape.text ?? shape.label ?? shape.props?.text ?? shape.name ?? ''
	return cleanText(raw)
}

function shapeKey(shape, index) {
	if (typeof shape.key === 'string' && shape.key.trim()) return shape.key.trim()
	if (typeof shape.id === 'string' && shape.id.trim()) return shape.id.trim()
	return `shape-${index + 1}`
}

function compareItems(a, b) {
	const ay = a.box?.y ?? 0
	const by = b.box?.y ?? 0
	if (ay !== by) return ay - by
	const ax = a.box?.x ?? 0
	const bx = b.box?.x ?? 0
	if (ax !== bx) return ax - bx
	return a.key.localeCompare(b.key)
}

function spatialComponents(items, proximity) {
	const n = items.length
	const visited = new Array(n).fill(false)
	const components = []

	for (let i = 0; i < n; i++) {
		if (visited[i]) continue
		visited[i] = true
		const queue = [i]
		const comp = []
		while (queue.length) {
			const idx = queue.shift()
			comp.push(items[idx])
			const a = items[idx].box
			if (!a) continue
			for (let j = 0; j < n; j++) {
				if (visited[j] || !items[j].box) continue
				if (boxDistance(a, items[j].box) <= proximity) {
					visited[j] = true
					queue.push(j)
				}
			}
		}
		comp.sort(compareItems)
		components.push(comp)
	}

	components.sort((a, b) => {
		const ba = unionBounds(a.map((x) => x.box))
		const bb = unionBounds(b.map((x) => x.box))
		const ay = ba?.y ?? 0
		const by = bb?.y ?? 0
		if (ay !== by) return ay - by
		const ax = ba?.x ?? 0
		const bx = bb?.x ?? 0
		if (ax !== bx) return ax - bx
		return a[0].key.localeCompare(b[0].key)
	})

	return components
}

/**
 * Group selected sticky notes / boxes by theme or spatial cluster, deduplicate empty
 * and repeated notes, and preserve source canvas and shape keys as provenance.
 * @param {Array<Record<string, any>>} shapes
 * @param {Iterable<string> | null} [selectedKeys]
 * @param {{ canvas?: string; proximity?: number }} [options]
 */
export function extractStickyCluster(shapes, selectedKeys = null, { canvas = undefined, proximity = DEFAULT_PROXIMITY } = {}) {
	const list = Array.isArray(shapes) ? shapes : []
	const selection = selectedKeys == null
		? null
		: new Set(Array.from(selectedKeys, (k) => String(k).trim()).filter(Boolean))

	// Capture frame titles so stickies inside a frame inherit its theme.
	const frameNames = new Map()
	for (let i = 0; i < list.length; i++) {
		const s = list[i]
		if (!s || typeof s !== 'object') continue
		if (shapeKind(s) !== 'frame') continue
		const label = cleanText(s.name ?? s.text ?? s.label ?? s.props?.name ?? '')
		if (!label) continue
		if (typeof s.id === 'string' && s.id.trim()) frameNames.set(s.id.trim(), label)
		if (typeof s.key === 'string' && s.key.trim()) frameNames.set(s.key.trim(), label)
	}

	const inferredCanvas = cleanText(
		canvas
		?? list.find((s) => typeof s?.canvas === 'string' && s.canvas.trim())?.canvas
		?? list.find((s) => typeof s?.meta?.canvas === 'string' && s.meta.canvas.trim())?.meta.canvas
		?? '',
	) || 'untitled'

	const threshold = typeof proximity === 'number' && Number.isFinite(proximity) && proximity >= 0
		? proximity
		: DEFAULT_PROXIMITY

	let droppedEmpty = 0
	const rawItems = []
	for (let i = 0; i < list.length; i++) {
		const s = list[i]
		if (!s || typeof s !== 'object') continue
		const kind = shapeKind(s)
		if (kind === 'frame' || kind === 'arrow') continue

		const key = shapeKey(s, i)
		const id = typeof s.id === 'string' && s.id.trim() ? s.id.trim() : null
		if (selection !== null && !selection.has(key) && !(id && selection.has(id))) continue

		const text = shapeText(s)
		if (!text) {
			droppedEmpty++
			continue
		}

		const explicitTheme = cleanText(
			s.meta?.theme
			|| s.theme
			|| (typeof s.group === 'string' ? frameNames.get(s.group) || s.group : '')
			|| (typeof s.frame === 'string' ? frameNames.get(s.frame) || '' : '')
			|| (typeof s.parent === 'string' ? frameNames.get(s.parent) || '' : ''),
		)

		const color = cleanText(s.color ?? s.style?.color ?? s.props?.color ?? '') || null
		rawItems.push({
			key,
			keys: [key],
			kind,
			text,
			color,
			explicitTheme: explicitTheme || null,
			box: shapeBox(s),
			isQuestion: isQuestionText(text),
		})
	}

	rawItems.sort(compareItems)

	// Deduplicate identical normalized notes while preserving all source shape keys.
	const allSourceKeys = rawItems.map((item) => item.key)
	const seenText = new Map()
	const items = []
	let deduplicatedCount = 0
	for (const item of rawItems) {
		const norm = normalizeForDedup(item.text)
		const existing = seenText.get(norm)
		if (existing) {
			if (!existing.keys.includes(item.key)) existing.keys.push(item.key)
			deduplicatedCount++
			continue
		}
		seenText.set(norm, item)
		items.push(item)
	}

	// Partition into explicit theme buckets first, then spatially cluster unthemed stickies.
	const themedBuckets = new Map()
	const unthemed = []
	for (const item of items) {
		if (item.explicitTheme) {
			const bucket = themedBuckets.get(item.explicitTheme) ?? []
			bucket.push(item)
			themedBuckets.set(item.explicitTheme, bucket)
		} else {
			unthemed.push(item)
		}
	}

	const rawGroups = []
	for (const [theme, members] of themedBuckets.entries()) {
		members.sort(compareItems)
		rawGroups.push({ theme, members, explicit: true })
	}

	const spatial = spatialComponents(unthemed, threshold)
	spatial.forEach((members, idx) => {
		const colors = [...new Set(members.map((m) => m.color).filter(Boolean))]
		const theme = spatial.length === 1 && rawGroups.length === 0
			? truncateLine(members[0].text, 64)
			: colors.length === 1
				? `Cluster ${idx + 1} (${colors[0]})`
				: `Cluster ${idx + 1}`
		rawGroups.push({ theme, members, explicit: false })
	})

	// Sort all groups deterministically by position then theme name.
	rawGroups.sort((a, b) => {
		const ba = unionBounds(a.members.map((m) => m.box))
		const bb = unionBounds(b.members.map((m) => m.box))
		const ay = ba?.y ?? 0
		const by = bb?.y ?? 0
		if (ay !== by) return ay - by
		const ax = ba?.x ?? 0
		const bx = bb?.x ?? 0
		if (ax !== bx) return ax - bx
		return a.theme.localeCompare(b.theme)
	})

	const usedIds = new Set()
	const groups = rawGroups.map((g, idx) => {
		const base = slugify(g.theme, `cluster-${idx + 1}`)
		let id = base
		for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`
		usedIds.add(id)

		const normalizedMembers = g.members.map(({ explicitTheme: _ignored, ...rest }) => ({
			...rest,
			theme: g.theme,
		}))
		const groupKeys = [...new Set(normalizedMembers.flatMap((m) => m.keys))]
		return {
			id,
			theme: g.theme,
			bounds: unionBounds(normalizedMembers.map((m) => m.box)),
			items: normalizedMembers,
			shapeKeys: groupKeys,
		}
	})

	const flatItems = groups.flatMap((g) => g.items)
	const openQuestions = flatItems
		.filter((item) => item.isQuestion)
		.map((item) => ({ key: item.key, keys: item.keys, text: item.text, theme: item.theme }))
	const bounds = unionBounds(flatItems.map((item) => item.box))
	const source = `toucan:canvas:${inferredCanvas}`

	return {
		canvas: inferredCanvas,
		bounds,
		items: flatItems,
		groups,
		openQuestions,
		provenance: {
			canvas: inferredCanvas,
			source,
			shapeKeys: [...new Set(allSourceKeys)],
			droppedEmpty,
			deduplicatedCount,
		},
	}
}

/**
 * Convert clustered stickies into structured, dry-run Daymark task/proposal records.
 * Plan-first by default: never executes or mutates Daymark silently.
 * @param {ReturnType<typeof extractStickyCluster>} cluster
 * @param {{ canvas?: string; project?: string; mode?: 'propose' | 'add'; granularity?: 'cluster' | 'item' }} [options]
 */
export function synthesizeDaymarkPlan(cluster, { canvas = undefined, project = undefined, mode = 'propose', granularity = 'cluster' } = {}) {
	if (!VALID_DAYMARK_MODES.has(mode)) {
		throw new TypeError(`synthesizeDaymarkPlan: mode must be "propose" or "add" (got ${JSON.stringify(mode)})`)
	}
	if (granularity !== 'cluster' && granularity !== 'item') {
		throw new TypeError(`synthesizeDaymarkPlan: granularity must be "cluster" or "item" (got ${JSON.stringify(granularity)})`)
	}

	const resolvedCanvas = cleanText(canvas ?? cluster?.canvas ?? cluster?.provenance?.canvas ?? '') || 'untitled'
	const resolvedProject = cleanText(project ?? '') || null
	const source = `toucan:canvas:${resolvedCanvas}`
	const groups = Array.isArray(cluster?.groups) ? cluster.groups : []

	const buildCommand = (title, note) => [
		'daymark',
		mode,
		title,
		...(resolvedProject ? ['--project', resolvedProject] : []),
		'--source',
		source,
		'--note',
		note,
	]

	const records = []
	if (granularity === 'item') {
		for (const group of groups) {
			for (const item of group.items) {
				const title = truncateLine(item.text, 96)
				const noteLines = [
					`Theme: ${group.theme}`,
					item.text,
					`Source: ${source} (keys: ${item.keys.join(', ')})`,
				]
				const note = noteLines.join('\n')
				records.push({
					id: item.key,
					theme: group.theme,
					title,
					note,
					source,
					project: resolvedProject,
					shapeKeys: [...item.keys],
					command: buildCommand(title, note),
				})
			}
		}
	} else {
		for (const group of groups) {
			if (!group.items.length) continue
			const lead = group.items.find((i) => !i.isQuestion) ?? group.items[0]
			const title = group.items.length === 1
				? truncateLine(lead.text, 96)
				: truncateLine(`${group.theme}: ${lead.text}`, 96)
			const bullets = group.items.map((item) => `- ${item.text.replace(/\n+/g, ' ')} [${item.keys.join(', ')}]`)
			const noteLines = [
				`Cluster: ${group.theme}`,
				...bullets,
				`Source: ${source} (keys: ${group.shapeKeys.join(', ')})`,
			]
			const note = noteLines.join('\n')
			records.push({
				id: group.id,
				theme: group.theme,
				title,
				note,
				source,
				project: resolvedProject,
				shapeKeys: [...group.shapeKeys],
				command: buildCommand(title, note),
			})
		}
	}

	return {
		kind: 'daymark-plan',
		dryRun: true,
		mode,
		canvas: resolvedCanvas,
		project: resolvedProject,
		source,
		records,
		provenance: {
			canvas: resolvedCanvas,
			source,
			shapeKeys: [...(cluster?.provenance?.shapeKeys ?? [])],
		},
	}
}

/**
 * Render a clean, self-contained, strictly HTML-escaped spec document from a sticky cluster.
 * @param {ReturnType<typeof extractStickyCluster>} cluster
 * @param {{ canvas?: string; title?: string }} [options]
 */
export function synthesizeHtmlSpec(cluster, { canvas = undefined, title = undefined } = {}) {
	const resolvedCanvas = cleanText(canvas ?? cluster?.canvas ?? cluster?.provenance?.canvas ?? '') || 'untitled'
	const source = `toucan:canvas:${resolvedCanvas}`
	const groups = Array.isArray(cluster?.groups) ? cluster.groups : []
	const openQuestions = Array.isArray(cluster?.openQuestions) ? cluster.openQuestions : []
	const shapeKeys = Array.isArray(cluster?.provenance?.shapeKeys) ? cluster.provenance.shapeKeys : []
	const docTitle = cleanText(title ?? '') || `Synthesis Spec: ${resolvedCanvas}`

	const sectionHtml = groups.length
		? groups.map((group) => {
			const itemsHtml = group.items.map((item) => {
				const keyBadges = item.keys
					.map((k) => `<a class="prov-link" href="#shape-${escapeHtml(encodeURIComponent(k))}" data-shape-key="${escapeHtml(k)}">${escapeHtml(k)}</a>`)
					.join(' ')
				return `        <li id="shape-${escapeHtml(encodeURIComponent(item.key))}">
          <span class="note-text">${escapeHtml(item.text)}</span>
          <span class="note-keys">${keyBadges}</span>
        </li>`
			}).join('\n')
			return `      <article class="cluster" id="cluster-${escapeHtml(encodeURIComponent(group.id))}">
        <h3>${escapeHtml(group.theme)}</h3>
        <ul>
${itemsHtml}
        </ul>
      </article>`
		}).join('\n')
		: '      <p class="empty">No sticky notes selected.</p>'

	const questionsHtml = openQuestions.length
		? `      <ul>
${openQuestions.map((q) => `        <li>${escapeHtml(q.text)} <a class="prov-link" href="#shape-${escapeHtml(encodeURIComponent(q.key))}">${escapeHtml(q.key)}</a></li>`).join('\n')}
      </ul>`
		: '      <p class="empty">No open questions identified.</p>'

	const provenanceLinks = shapeKeys.length
		? shapeKeys
			.map((k) => `<a class="prov-link" href="#shape-${escapeHtml(encodeURIComponent(k))}" data-canvas="${escapeHtml(resolvedCanvas)}" data-shape-key="${escapeHtml(k)}">${escapeHtml(k)}</a>`)
			.join(', ')
		: '<span class="empty">none</span>'

	return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(docTitle)}</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
    body { max-width: 760px; margin: 2rem auto; padding: 0 1.25rem; line-height: 1.55; }
    header { border-bottom: 1px solid color-mix(in srgb, currentColor 18%, transparent); padding-bottom: 1rem; margin-bottom: 1.5rem; }
    h1 { margin: 0 0 0.35rem; font-size: 1.65rem; }
    .meta { font-size: 0.9rem; opacity: 0.78; }
    .cluster { border: 1px solid color-mix(in srgb, currentColor 16%, transparent); border-radius: 10px; padding: 1rem 1.25rem; margin-bottom: 1rem; }
    .cluster h3 { margin: 0 0 0.5rem; font-size: 1.1rem; }
    ul { margin: 0.4rem 0 0; padding-left: 1.25rem; }
    li { margin: 0.35rem 0; }
    .note-keys { margin-left: 0.4rem; font-size: 0.8rem; opacity: 0.75; }
    .prov-link { color: inherit; text-decoration: underline dotted; font-family: ui-monospace, SFMono-Regular, monospace; font-size: 0.85em; }
    .empty { opacity: 0.7; font-style: italic; }
    footer { margin-top: 2rem; padding-top: 1rem; border-top: 1px solid color-mix(in srgb, currentColor 18%, transparent); font-size: 0.85rem; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(docTitle)}</h1>
    <div class="meta">Source: <code>${escapeHtml(source)}</code> · ${groups.length} cluster${groups.length === 1 ? '' : 's'} · ${shapeKeys.length} sticky note${shapeKeys.length === 1 ? '' : 's'}</div>
  </header>
  <main>
    <section id="clusters">
      <h2>Clusters</h2>
${sectionHtml}
    </section>
    <section id="open-questions">
      <h2>Open Questions</h2>
${questionsHtml}
    </section>
  </main>
  <footer id="provenance">
    <div><strong>Provenance:</strong> <a class="prov-link" href="#clusters" data-source="${escapeHtml(source)}">${escapeHtml(source)}</a></div>
    <div><strong>Shapes:</strong> ${provenanceLinks}</div>
  </footer>
</body>
</html>
`
}

/**
 * Compute a deterministic, non-overlapping placement for a companion spec artifact card
 * beside a sticky cluster using `placeBesideView`.
 * @param {{ x: number; y: number; w?: number; h?: number; width?: number; height?: number }} clusterBounds
 * @param {Array<{ x: number; y: number; w?: number; h?: number; width?: number; height?: number }>} [existingBoxes]
 * @param {{ gap?: number; width?: number; height?: number; key?: string; canvas?: string; title?: string }} [options]
 */
export function buildSpecCardPlacement(clusterBounds, existingBoxes = [], options = {}) {
	const box = placeBesideView(clusterBounds, existingBoxes, {
		gap: options.gap ?? DEFAULT_CARD_GAP,
		width: options.width ?? DEFAULT_CARD_WIDTH,
		height: options.height ?? DEFAULT_CARD_HEIGHT,
	})
	const key = cleanText(options.key ?? '') || 'spec:synthesis'
	return {
		...box,
		box,
		key,
		kind: 'synthesis-spec-card',
		meta: {
			kind: 'synthesis-spec-card',
			...(options.canvas ? { canvas: cleanText(options.canvas) } : {}),
			...(options.title ? { title: cleanText(options.title) } : {}),
		},
	}
}
