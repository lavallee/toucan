// routine: Synthesize stickies
// description: Turn selected sticky clusters into a dry-run Daymark task plan or a self-contained HTML spec placed beside the cluster.
// engines: tldraw, excalidraw
// kind: content
// when: Brainstorm stickies or boxes are ready to graduate into Daymark tasks or an HTML spec card.
// args: target ("daymark" | "html", default "daymark"); keys (shape keys, instead of selection); canvas (canvas name); project (Daymark project); mode ("propose" | "add", default "propose"); title (HTML spec title); placeCard (boolean, default true for html)

const target = String(args.target ?? 'daymark').toLowerCase()
if (target !== 'daymark' && target !== 'html') {
	return { summary: `Unknown synthesis target "${target}". Use "daymark" or "html".`, changed: 0 }
}

const mode = String(args.mode ?? 'propose').toLowerCase()
if (target === 'daymark' && mode !== 'propose' && mode !== 'add') {
	return { summary: `Unknown Daymark mode "${mode}". Use "propose" or "add".`, changed: 0 }
}

const scene = toucan.scene
const allItems = scene.items()
const selectedKeys = args.keys ?? toucan.selection().here.map((r) => r.key)
const selectedSet = new Set(Array.from(selectedKeys, (k) => String(k).trim()).filter(Boolean))
if (!selectedSet.size) {
	return { summary: 'Select sticky notes or boxes to synthesize first.', changed: 0 }
}

const clean = (v) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '')
const normDedup = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase()
const isQuestion = (t) => /\?\s*$/.test(t) || /^(?:q|question|open question)\s*:/i.test(t.split('\n')[0].trim())
const truncate = (t, max = 96) => {
	const s = t.replace(/\s+/g, ' ').trim()
	if (s.length <= max) return s
	const cut = s.slice(0, max - 1)
	const sp = cut.lastIndexOf(' ')
	return `${sp > 24 ? cut.slice(0, sp) : cut}…`
}
const slugify = (v, fb = 'cluster') => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fb
const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => HTML_ESC[c])
const union = (boxes) => {
	const valid = boxes.filter(Boolean)
	if (!valid.length) return null
	const x = Math.min(...valid.map((b) => b.x))
	const y = Math.min(...valid.map((b) => b.y))
	const maxX = Math.max(...valid.map((b) => b.x + b.w))
	const maxY = Math.max(...valid.map((b) => b.y + b.h))
	return { x, y, w: maxX - x, h: maxY - y }
}
const boxDist = (a, b) => Math.hypot(Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w))), Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h))))
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const placeBeside = (src, obstacles, { gap = 64, width = 360, height = 240 } = {}) => {
	const x = src.x + src.w + gap
	let y = src.y
	for (let step = 0; step <= obstacles.length + 1; step++) {
		const cand = { x, y, w: width, h: height }
		const hits = obstacles.filter((b) => overlap(cand, b))
		if (!hits.length) return cand
		y = Math.max(...hits.map((b) => b.y + b.h)) + gap
	}
	return { x, y, w: width, h: height }
}

const frameNames = new Map()
for (const item of allItems) {
	if (item.kind !== 'frame') continue
	const label = clean(item.text)
	if (!label) continue
	if (item.id) frameNames.set(item.id, label)
	if (item.key) frameNames.set(item.key, label)
}

const canvasName = clean(args.canvas ?? toucan.canvas ?? '') || 'untitled'
const source = `toucan:canvas:${canvasName}`
const proximity = typeof args.proximity === 'number' && Number.isFinite(args.proximity) && args.proximity >= 0 ? args.proximity : 140

let droppedEmpty = 0
const raw = []
for (const item of allItems) {
	if (item.kind === 'frame' || item.kind === 'arrow') continue
	if (!selectedSet.has(item.key) && !selectedSet.has(item.id)) continue
	const text = clean(item.text)
	if (!text) {
		droppedEmpty++
		continue
	}
	const explicitTheme = clean(
		item.meta?.theme
		|| (item.frame ? frameNames.get(item.frame) : '')
		|| (item.parent ? frameNames.get(item.parent) : ''),
	) || null
	raw.push({
		key: item.key,
		keys: [item.key],
		kind: item.kind,
		text,
		color: clean(item.color) || null,
		explicitTheme,
		box: { x: item.x, y: item.y, w: item.w, h: item.h },
		isQuestion: isQuestion(text),
	})
}

if (!raw.length) {
	return { summary: 'No non-empty sticky notes or boxes in the selection.', changed: 0, droppedEmpty }
}

const cmp = (a, b) => (a.box.y - b.box.y) || (a.box.x - b.box.x) || a.key.localeCompare(b.key)
raw.sort(cmp)

const allSourceKeys = raw.map((i) => i.key)
const seen = new Map()
const deduped = []
let deduplicatedCount = 0
for (const item of raw) {
	const norm = normDedup(item.text)
	const prev = seen.get(norm)
	if (prev) {
		if (!prev.keys.includes(item.key)) prev.keys.push(item.key)
		deduplicatedCount++
		continue
	}
	seen.set(norm, item)
	deduped.push(item)
}

const themed = new Map()
const unthemed = []
for (const item of deduped) {
	if (item.explicitTheme) {
		const list = themed.get(item.explicitTheme) ?? []
		list.push(item)
		themed.set(item.explicitTheme, list)
	} else {
		unthemed.push(item)
	}
}

const rawGroups = []
for (const [theme, members] of themed.entries()) {
	members.sort(cmp)
	rawGroups.push({ theme, members })
}

const visited = new Array(unthemed.length).fill(false)
const comps = []
for (let i = 0; i < unthemed.length; i++) {
	if (visited[i]) continue
	visited[i] = true
	const q = [i]
	const comp = []
	while (q.length) {
		const idx = q.shift()
		comp.push(unthemed[idx])
		for (let j = 0; j < unthemed.length; j++) {
			if (!visited[j] && boxDist(unthemed[idx].box, unthemed[j].box) <= proximity) {
				visited[j] = true
				q.push(j)
			}
		}
	}
	comp.sort(cmp)
	comps.push(comp)
}
comps.sort((a, b) => {
	const ba = union(a.map((x) => x.box)), bb = union(b.map((x) => x.box))
	return (ba.y - bb.y) || (ba.x - bb.x) || a[0].key.localeCompare(b[0].key)
})
comps.forEach((members, idx) => {
	const colors = [...new Set(members.map((m) => m.color).filter(Boolean))]
	const theme = comps.length === 1 && rawGroups.length === 0
		? truncate(members[0].text, 64)
		: colors.length === 1 ? `Cluster ${idx + 1} (${colors[0]})` : `Cluster ${idx + 1}`
	rawGroups.push({ theme, members })
})

rawGroups.sort((a, b) => {
	const ba = union(a.members.map((m) => m.box)), bb = union(b.members.map((m) => m.box))
	return (ba.y - bb.y) || (ba.x - bb.x) || a.theme.localeCompare(b.theme)
})

const usedIds = new Set()
const groups = rawGroups.map((g, idx) => {
	const base = slugify(g.theme, `cluster-${idx + 1}`)
	let id = base
	for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`
	usedIds.add(id)
	const items = g.members.map(({ explicitTheme: _, ...rest }) => ({ ...rest, theme: g.theme }))
	return { id, theme: g.theme, bounds: union(items.map((m) => m.box)), items, shapeKeys: [...new Set(items.flatMap((m) => m.keys))] }
})

const items = groups.flatMap((g) => g.items)
const openQuestions = items.filter((i) => i.isQuestion).map((i) => ({ key: i.key, keys: i.keys, text: i.text, theme: i.theme }))
const bounds = union(items.map((i) => i.box))
const cluster = {
	canvas: canvasName,
	bounds,
	items,
	groups,
	openQuestions,
	provenance: { canvas: canvasName, source, shapeKeys: [...new Set(allSourceKeys)], droppedEmpty, deduplicatedCount },
}

if (target === 'daymark') {
	const project = clean(args.project ?? '') || null
	const granularity = args.granularity === 'item' ? 'item' : 'cluster'
	const buildCmd = (title, note) => ['daymark', mode, title, ...(project ? ['--project', project] : []), '--source', source, '--note', note]
	const records = []
	if (granularity === 'item') {
		for (const g of groups) {
			for (const item of g.items) {
				const title = truncate(item.text, 96)
				const note = [`Theme: ${g.theme}`, item.text, `Source: ${source} (keys: ${item.keys.join(', ')})`].join('\n')
				records.push({ id: item.key, theme: g.theme, title, note, source, project, shapeKeys: [...item.keys], command: buildCmd(title, note) })
			}
		}
	} else {
		for (const g of groups) {
			const lead = g.items.find((i) => !i.isQuestion) ?? g.items[0]
			const title = g.items.length === 1 ? truncate(lead.text, 96) : truncate(`${g.theme}: ${lead.text}`, 96)
			const note = [`Cluster: ${g.theme}`, ...g.items.map((i) => `- ${i.text.replace(/\n+/g, ' ')} [${i.keys.join(', ')}]`), `Source: ${source} (keys: ${g.shapeKeys.join(', ')})`].join('\n')
			records.push({ id: g.id, theme: g.theme, title, note, source, project, shapeKeys: [...g.shapeKeys], command: buildCmd(title, note) })
		}
	}
	const plan = { kind: 'daymark-plan', dryRun: true, mode, canvas: canvasName, project, source, records, provenance: { canvas: canvasName, source, shapeKeys: cluster.provenance.shapeKeys } }
	return {
		summary: `Prepared dry-run Daymark ${mode} plan with ${records.length} item${records.length === 1 ? '' : 's'} from ${cluster.provenance.shapeKeys.length} stickies (nothing mutated).`,
		target: 'daymark',
		dryRun: true,
		plan,
		cluster,
		changed: 0,
	}
}

const docTitle = clean(args.title ?? '') || `Synthesis Spec: ${canvasName}`
const sectionHtml = groups.map((g) => {
	const list = g.items.map((item) => {
		const badges = item.keys.map((k) => `<a class="prov-link" href="#shape-${esc(encodeURIComponent(k))}" data-shape-key="${esc(k)}">${esc(k)}</a>`).join(' ')
		return `        <li id="shape-${esc(encodeURIComponent(item.key))}"><span class="note-text">${esc(item.text)}</span> <span class="note-keys">${badges}</span></li>`
	}).join('\n')
	return `      <article class="cluster" id="cluster-${esc(encodeURIComponent(g.id))}">\n        <h3>${esc(g.theme)}</h3>\n        <ul>\n${list}\n        </ul>\n      </article>`
}).join('\n')
const questionsHtml = openQuestions.length
	? `      <ul>\n${openQuestions.map((q) => `        <li>${esc(q.text)} <a class="prov-link" href="#shape-${esc(encodeURIComponent(q.key))}">${esc(q.key)}</a></li>`).join('\n')}\n      </ul>`
	: '      <p class="empty">No open questions identified.</p>'
const provLinks = cluster.provenance.shapeKeys.map((k) => `<a class="prov-link" href="#shape-${esc(encodeURIComponent(k))}" data-canvas="${esc(canvasName)}" data-shape-key="${esc(k)}">${esc(k)}</a>`).join(', ')
const html = `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${esc(docTitle)}</title>\n</head>\n<body>\n  <header>\n    <h1>${esc(docTitle)}</h1>\n    <div class="meta">Source: <code>${esc(source)}</code> · ${groups.length} cluster${groups.length === 1 ? '' : 's'} · ${cluster.provenance.shapeKeys.length} sticky note${cluster.provenance.shapeKeys.length === 1 ? '' : 's'}</div>\n  </header>\n  <main>\n    <section id="clusters">\n      <h2>Clusters</h2>\n${sectionHtml}\n    </section>\n    <section id="open-questions">\n      <h2>Open Questions</h2>\n${questionsHtml}\n    </section>\n  </main>\n  <footer id="provenance">\n    <div><strong>Provenance:</strong> <a class="prov-link" href="#clusters" data-source="${esc(source)}">${esc(source)}</a></div>\n    <div><strong>Shapes:</strong> ${provLinks}</div>\n  </footer>\n</body>\n</html>\n`

const obstacles = allItems.filter((i) => i.kind !== 'arrow').map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h }))
const box = placeBeside(bounds, obstacles, { gap: args.gap ?? 64, width: args.width ?? 360, height: args.height ?? 240 })
const cardKey = `spec:${slugify(docTitle, 'synthesis')}`
const placement = { ...box, box, key: cardKey, kind: 'synthesis-spec-card' }

let changed = 0
if (args.placeCard !== false && typeof toucan.applyGraph === 'function') {
	const previewLines = [
		docTitle,
		`${groups.length} cluster${groups.length === 1 ? '' : 's'} · ${cluster.provenance.shapeKeys.length} stickies`,
		...groups.slice(0, 3).map((g) => `• ${g.theme}`),
	]
	await toucan.applyGraph({
		tg: 1,
		groups: [],
		nodes: [{
			key: cardKey,
			text: previewLines.join('\n'),
			box,
			style: { color: 'blue', fill: 'none', dash: 'solid', geo: 'rectangle', size: 's' },
			meta: { kind: 'synthesis-spec-card', canvas: canvasName, source, shapeKeys: cluster.provenance.shapeKeys, detail: html },
		}],
		edges: [],
	})
	changed = 1
}

return {
	summary: changed
		? `Rendered HTML spec "${docTitle}" (${groups.length} cluster${groups.length === 1 ? '' : 's'}) and placed card beside selection.`
		: `Rendered HTML spec "${docTitle}" (${groups.length} cluster${groups.length === 1 ? '' : 's'}).`,
	target: 'html',
	html,
	placement,
	cluster,
	changed,
}
