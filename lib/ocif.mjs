// OCIF v0.7 (Open Canvas Interchange Format) codec for Toucan Graph (TG).
// Pure, deterministic, dependency-free: converts TG <-> OCIF v0.7 JSON.

export const OCIF_VERSION = 'https://canvasprotocol.org/ocif/v0.7'

const COLORS = {
	black: '#1d1d1d', grey: '#9fa8b2', 'light-violet': '#e085f4', violet: '#ae3ec9', blue: '#4465e9', 'light-blue': '#4ba1f1',
	yellow: '#f1ac4b', orange: '#e16919', green: '#099268', 'light-green': '#4cb05e', 'light-red': '#f87777', red: '#e03131', white: '#ffffff',
}

const TOUCAN_SCHEMAS = [
	{ uri: 'https://toucan.canvas/ocif/v1/node', name: '@toucan/node' },
	{ uri: 'https://toucan.canvas/ocif/v1/group', name: '@toucan/group' },
	{ uri: 'https://toucan.canvas/ocif/v1/edge', name: '@toucan/edge' },
]

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const clone = (v) => (v === undefined ? undefined : structuredClone(v))

function colorName(hex) {
	if (!hex || typeof hex !== 'string') return undefined
	if (Object.hasOwn(COLORS, hex)) return hex
	const rgb = (h) => {
		const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(h.trim())
		if (!m) return null
		const s = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
		return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16))
	}
	const c = rgb(hex)
	if (!c) return undefined
	let best
	let dist = Infinity
	for (const [name, h] of Object.entries(COLORS)) {
		const d = rgb(h).reduce((sum, v, i) => sum + (v - c[i]) ** 2, 0)
		if (d < dist) {
			dist = d
			best = name
		}
	}
	return best
}

function visualExt(style) {
	const geo = style?.geo
	const type = geo === 'ellipse' || geo === 'oval' ? '@ocif/node/oval' : '@ocif/node/rect'
	const strokeColor = style?.color && Object.hasOwn(COLORS, style.color) ? COLORS[style.color] : undefined
	const fillColor = style?.fill === 'none'
		? 'transparent'
		: strokeColor
			? style?.fill === 'solid'
				? strokeColor
				: `${strokeColor}22`
			: undefined
	return {
		type,
		...(strokeColor && { strokeColor }),
		...(fillColor && { fillColor }),
	}
}

/**
 * Convert a Toucan Graph (TG) object into a deterministic OCIF v0.7 JSON document.
 */
export function toOcif(tg) {
	if (!isObject(tg)) throw new Error('Invalid TG: expected an object')
	const groups = Array.isArray(tg.groups) ? tg.groups : []
	const nodes = Array.isArray(tg.nodes) ? tg.nodes : []
	const edges = Array.isArray(tg.edges) ? tg.edges : []

	const ocifNodes = []
	const ocifRelations = []
	const ocifResources = []
	const usedRelIds = new Set()

	const uniqueRelId = (base) => {
		let id = base
		for (let i = 2; usedRelIds.has(id); i++) id = `${base}#${i}`
		usedRelIds.add(id)
		return id
	}

	const addTextResource = (id, text) => {
		ocifResources.push({
			id,
			representations: [{ 'mime-type': 'text/plain', content: String(text) }],
		})
		return id
	}

	for (const g of groups) {
		const id = String(g.key)
		const resource = g.label !== undefined ? addTextResource(`res:group:${id}`, g.label) : undefined
		const data = [
			visualExt(g.style),
			{
				type: '@toucan/group',
				key: g.key,
				...(g.label !== undefined && { label: g.label }),
				...(g.style && { style: clone(g.style) }),
				...(g.detail !== undefined && { detail: clone(g.detail) }),
				...(g.refs !== undefined && { refs: clone(g.refs) }),
				...(g.meta && { meta: clone(g.meta) }),
			},
		]
		ocifNodes.push({
			id,
			...(g.box && { position: [g.box.x, g.box.y], size: [g.box.w, g.box.h] }),
			...(g.rotation && { rotation: g.rotation }),
			...(resource && { resource }),
			data,
		})

		const members = [
			...groups.filter((c) => (c.parent ?? null) === g.key).map((c) => String(c.key)),
			...nodes.filter((n) => (n.group ?? null) === g.key).map((n) => String(n.key)),
		]
		ocifRelations.push({
			id: uniqueRelId(`rel:group:${id}`),
			node: id,
			data: [
				{
					type: '@ocif/rel/group',
					members,
					cascadeDelete: false,
				},
			],
		})
	}

	for (const n of nodes) {
		const id = String(n.key)
		const resource = n.text !== undefined ? addTextResource(`res:node:${id}`, n.text) : undefined
		const data = [
			visualExt(n.style),
			{
				type: '@toucan/node',
				key: n.key,
				...(n.style && { style: clone(n.style) }),
				...(n.kit !== undefined && { kit: clone(n.kit) }),
				...(n.detail !== undefined && { detail: clone(n.detail) }),
				...(n.refs !== undefined && { refs: clone(n.refs) }),
				...(n.meta && { meta: clone(n.meta) }),
				...(n.extra && { extra: clone(n.extra) }),
			},
		]
		ocifNodes.push({
			id,
			...(n.box && { position: [n.box.x, n.box.y], size: [n.box.w, n.box.h] }),
			...(n.rotation && { rotation: n.rotation }),
			...(resource && { resource }),
			data,
		})
	}

	for (const e of edges) {
		const edgeKey = e.key ?? `edge:${e.from}->${e.to}`
		const relId = uniqueRelId(String(edgeKey))
		ocifRelations.push({
			id: relId,
			data: [
				{
					type: '@ocif/rel/edge',
					start: String(e.from),
					end: String(e.to),
					directed: e.style?.head !== 'none',
					...(e.label !== undefined && { rel: e.label }),
				},
				{
					type: '@toucan/edge',
					key: edgeKey,
					...(e.label !== undefined && { label: e.label }),
					...(e.style && { style: clone(e.style) }),
					...(e.detail !== undefined && { detail: clone(e.detail) }),
					...(e.refs !== undefined && { refs: clone(e.refs) }),
					...(e.meta && { meta: clone(e.meta) }),
					...(e.extra && { extra: clone(e.extra) }),
				},
			],
		})
	}

	return {
		ocif: OCIF_VERSION,
		nodes: ocifNodes,
		relations: ocifRelations,
		resources: ocifResources,
		schemas: TOUCAN_SCHEMAS.map((s) => ({ ...s })),
	}
}

const isSupportedVersion = (v) =>
	typeof v === 'string' && /^https?:\/\/canvasprotocol\.org\/ocif\/v0\.7\/?$/.test(v.trim())

const findExt = (data, shortName, uriSuffix) =>
	(data ?? []).find((d) => d.type === shortName || (uriSuffix && typeof d.type === 'string' && d.type.endsWith(uriSuffix)))

/**
 * Parse an OCIF v0.7 JSON object back into a canonical Toucan Graph (TG).
 * Rejects invalid or malformed OCIF documents with descriptive errors.
 */
export function fromOcif(ocif) {
	if (!isObject(ocif)) throw new Error('Invalid OCIF: expected a JSON object')
	if (typeof ocif.ocif !== 'string' || !ocif.ocif.trim()) {
		throw new Error('Invalid OCIF: missing "ocif" version URI')
	}
	if (!isSupportedVersion(ocif.ocif)) {
		throw new Error(`Unsupported OCIF version: "${ocif.ocif}" (expected "${OCIF_VERSION}")`)
	}

	for (const field of ['nodes', 'relations', 'resources', 'schemas']) {
		if (ocif[field] !== undefined && !Array.isArray(ocif[field])) {
			throw new Error(`Invalid OCIF: "${field}" must be an array`)
		}
	}

	const rawNodes = ocif.nodes ?? []
	const rawRelations = ocif.relations ?? []
	const rawResources = ocif.resources ?? []

	const resourceText = new Map()
	for (let i = 0; i < rawResources.length; i++) {
		const r = rawResources[i]
		if (!isObject(r) || typeof r.id !== 'string' || !r.id) {
			throw new Error(`Invalid OCIF: resources[${i}] must be an object with a non-empty string "id"`)
		}
		if (r.representations !== undefined && !Array.isArray(r.representations)) {
			throw new Error(`Invalid OCIF: resource "${r.id}" has invalid "representations" (expected array)`)
		}
		const reps = r.representations ?? []
		const textRep =
			reps.find((rep) => isObject(rep) && typeof (rep['mime-type'] ?? rep.mimeType) === 'string' && (rep['mime-type'] ?? rep.mimeType).startsWith('text/') && typeof rep.content === 'string') ??
			reps.find((rep) => isObject(rep) && typeof rep.content === 'string')
		if (textRep) resourceText.set(r.id, textRep.content)
	}

	const nodesById = new Map()
	for (let i = 0; i < rawNodes.length; i++) {
		const n = rawNodes[i]
		if (!isObject(n) || typeof n.id !== 'string' || !n.id) {
			throw new Error(`Invalid OCIF: nodes[${i}] must be an object with a non-empty string "id"`)
		}
		if (nodesById.has(n.id)) {
			throw new Error(`Invalid OCIF: duplicate node id "${n.id}"`)
		}
		if (n.position !== undefined) {
			if (!Array.isArray(n.position) || n.position.length < 2 || !Number.isFinite(n.position[0]) || !Number.isFinite(n.position[1])) {
				throw new Error(`Invalid OCIF: node "${n.id}" has invalid "position" (expected [x, y] numbers)`)
			}
		}
		if (n.size !== undefined) {
			if (!Array.isArray(n.size) || n.size.length < 2 || !Number.isFinite(n.size[0]) || !Number.isFinite(n.size[1]) || n.size[0] < 0 || n.size[1] < 0) {
				throw new Error(`Invalid OCIF: node "${n.id}" has invalid "size" (expected [w, h] non-negative numbers)`)
			}
		}
		if (n.rotation !== undefined && !Number.isFinite(n.rotation)) {
			throw new Error(`Invalid OCIF: node "${n.id}" has invalid "rotation" (expected finite number)`)
		}
		if (n.data !== undefined) {
			if (!Array.isArray(n.data) || n.data.some((d) => !isObject(d) || typeof d.type !== 'string' || !d.type)) {
				throw new Error(`Invalid OCIF: node "${n.id}" has invalid "data" (expected array of typed extension objects)`)
			}
		}
		nodesById.set(n.id, n)
	}

	const groupNodeIds = new Set()
	const parentOf = new Map()
	const edgeRelations = []

	for (let i = 0; i < rawRelations.length; i++) {
		const rel = rawRelations[i]
		if (!isObject(rel) || typeof rel.id !== 'string' || !rel.id) {
			throw new Error(`Invalid OCIF: relations[${i}] must be an object with a non-empty string "id"`)
		}
		if (rel.data !== undefined) {
			if (!Array.isArray(rel.data) || rel.data.some((d) => !isObject(d) || typeof d.type !== 'string' || !d.type)) {
				throw new Error(`Invalid OCIF: relation "${rel.id}" has invalid "data" (expected array of typed extension objects)`)
			}
		}
		const groupExt = findExt(rel.data, '@ocif/rel/group', '/rel/group')
		if (groupExt) {
			if (!Array.isArray(groupExt.members) || groupExt.members.some((m) => typeof m !== 'string')) {
				throw new Error(`Invalid OCIF: group relation "${rel.id}" must have a string array "members"`)
			}
			const groupId = typeof rel.node === 'string' ? rel.node : typeof groupExt.node === 'string' ? groupExt.node : undefined
			if (groupId && nodesById.has(groupId)) {
				groupNodeIds.add(groupId)
				for (const memberId of groupExt.members) parentOf.set(memberId, groupId)
			}
		}
		const edgeExt = findExt(rel.data, '@ocif/rel/edge', '/rel/edge')
		if (edgeExt) {
			if (typeof edgeExt.start !== 'string' || !edgeExt.start || typeof edgeExt.end !== 'string' || !edgeExt.end) {
				throw new Error(`Invalid OCIF: edge relation "${rel.id}" must have non-empty string "start" and "end"`)
			}
			edgeRelations.push({ rel, edgeExt, toucanEdge: findExt(rel.data, '@toucan/edge', '/ocif/v1/edge') })
		}
	}

	// Mark any node carrying @toucan/group as a group as well.
	for (const n of rawNodes) {
		if (findExt(n.data, '@toucan/group', '/ocif/v1/group')) groupNodeIds.add(n.id)
	}

	const idToKey = new Map()
	for (const n of rawNodes) {
		const tgExt = findExt(n.data, '@toucan/group', '/ocif/v1/group') ?? findExt(n.data, '@toucan/node', '/ocif/v1/node')
		idToKey.set(n.id, typeof tgExt?.key === 'string' && tgExt.key ? tgExt.key : n.id)
	}

	const boxOf = (n) =>
		n.position && n.size
			? { x: n.position[0], y: n.position[1], w: n.size[0], h: n.size[1] }
			: undefined

	const groups = []
	const nodes = []

	for (const n of rawNodes) {
		const key = idToKey.get(n.id)
		const box = boxOf(n)
		const text = typeof n.resource === 'string' && resourceText.has(n.resource) ? resourceText.get(n.resource) : undefined
		const parentId = parentOf.get(n.id)
		const parentKey = parentId ? (idToKey.get(parentId) ?? parentId) : null

		if (groupNodeIds.has(n.id)) {
			const tgGroup = findExt(n.data, '@toucan/group', '/ocif/v1/group')
			const label = tgGroup?.label ?? text ?? key
			groups.push({
				key,
				label,
				parent: parentKey,
				...(box && { box }),
				...(n.rotation && { rotation: n.rotation }),
				...(tgGroup?.style && { style: clone(tgGroup.style) }),
				...(tgGroup?.detail !== undefined && { detail: clone(tgGroup.detail) }),
				...(tgGroup?.refs !== undefined && { refs: clone(tgGroup.refs) }),
				...(tgGroup?.meta && { meta: clone(tgGroup.meta) }),
			})
		} else {
			const tgNode = findExt(n.data, '@toucan/node', '/ocif/v1/node')
			let style = tgNode?.style ? clone(tgNode.style) : undefined
			if (!style) {
				const ovalExt = findExt(n.data, '@ocif/node/oval', '/node/oval')
				const rectExt = findExt(n.data, '@ocif/node/rect', '/node/rect')
				const vis = ovalExt ?? rectExt
				if (vis) {
					const color = colorName(vis.strokeColor)
					style = {
						...(color && { color }),
						geo: ovalExt ? 'ellipse' : 'rectangle',
					}
				}
			}
			nodes.push({
				key,
				...(text !== undefined && { text }),
				group: parentKey,
				...(box && { box }),
				...(n.rotation && { rotation: n.rotation }),
				...(style && { style }),
				...(tgNode?.kit !== undefined && { kit: clone(tgNode.kit) }),
				...(tgNode?.detail !== undefined && { detail: clone(tgNode.detail) }),
				...(tgNode?.refs !== undefined && { refs: clone(tgNode.refs) }),
				...(tgNode?.meta && { meta: clone(tgNode.meta) }),
				...(tgNode?.extra && { extra: clone(tgNode.extra) }),
			})
		}
	}

	const edges = edgeRelations.map(({ rel, edgeExt, toucanEdge }) => {
		const from = idToKey.get(edgeExt.start) ?? edgeExt.start
		const to = idToKey.get(edgeExt.end) ?? edgeExt.end
		const key = typeof toucanEdge?.key === 'string' && toucanEdge.key ? toucanEdge.key : rel.id
		const relNode = typeof rel.node === 'string' ? nodesById.get(rel.node) : undefined
		const relNodeText = relNode && typeof relNode.resource === 'string' ? resourceText.get(relNode.resource) : undefined
		const label = toucanEdge?.label ?? relNodeText ?? edgeExt.rel
		const style = toucanEdge?.style
			? clone(toucanEdge.style)
			: edgeExt.directed === false
				? { head: 'none' }
				: undefined
		return {
			key,
			from,
			to,
			...(label !== undefined && { label }),
			...(style && { style }),
			...(toucanEdge?.detail !== undefined && { detail: clone(toucanEdge.detail) }),
			...(toucanEdge?.refs !== undefined && { refs: clone(toucanEdge.refs) }),
			...(toucanEdge?.meta && { meta: clone(toucanEdge.meta) }),
			...(toucanEdge?.extra && { extra: clone(toucanEdge.extra) }),
		}
	})

	return { tg: 1, groups, nodes, edges, skipped: {} }
}
