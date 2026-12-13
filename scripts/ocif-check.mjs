// Deterministic regression checks for OCIF v0.7 interchange (lib/ocif.mjs)
// and lossless Excalidraw customData.toucan / kit parity (lib/tg.mjs).
import assert from 'node:assert/strict'
import { OCIF_VERSION, fromOcif, toOcif } from '../lib/ocif.mjs'
import { FORMATS, fromExcalidraw, toExcalidrawElements } from '../lib/tg.mjs'

// ---- 1. Lossless TG -> OCIF v0.7 -> TG round-trip -------------------------------------------
{
	const graph = {
		tg: 1,
		groups: [
			{
				key: 'grp:platform',
				label: 'Platform Layer',
				parent: null,
				box: { x: 40, y: 40, w: 680, h: 420 },
				style: { color: 'blue', dash: 'solid' },
				meta: { owner: 'core' },
			},
			{
				key: 'grp:compute',
				label: 'Compute Cluster',
				parent: 'grp:platform',
				box: { x: 80, y: 120, w: 320, h: 280 },
				meta: { tier: 'hot' },
			},
			{
				key: 'grp:empty',
				label: 'Future Lane',
				parent: null,
				box: { x: 760, y: 40, w: 220, h: 160 },
			},
		],
		nodes: [
			{
				key: 'node:api',
				text: 'API Gateway',
				group: 'grp:compute',
				box: { x: 110, y: 180, w: 180, h: 80 },
				style: { geo: 'rounded', color: 'blue', fill: 'solid', dash: 'solid', size: 'l', align: 'start' },
				kit: { id: 'service-card', tone: 'blue', fields: { title: 'API Gateway', sub: 'edge' } },
				detail: 'Terminates TLS and routes requests.',
				refs: [{ ref: 'https://example.com/api', label: 'API Spec' }],
				meta: { status: 'live', owner: 'edge-team' },
			},
			{
				key: 'node:db',
				text: 'Primary DB',
				group: 'grp:platform',
				box: { x: 460, y: 200, w: 160, h: 90 },
				rotation: 0.25,
				style: { geo: 'ellipse', color: 'green', fill: 'semi', dash: 'dashed', size: 'm' },
				meta: { detail: 'Postgres 16 primary', refs: ['https://example.com/db'] },
			},
			{
				key: 'node:client',
				text: 'Web Client',
				group: null,
				box: { x: -200, y: 180, w: 140, h: 70 },
				style: { geo: 'cloud', color: 'violet', fill: 'none', dash: 'dotted' },
			},
		],
		edges: [
			{
				key: 'edge:client-api',
				from: 'node:client',
				to: 'node:api',
				label: 'HTTPS',
				style: { color: 'blue', dash: 'solid', route: 'elbow', elbowMid: 0.35 },
				meta: { protocol: 'h2' },
			},
			{
				key: 'edge:api-db',
				from: 'node:api',
				to: 'node:db',
				label: 'SQL queries',
				style: { color: 'green', dash: 'dashed', route: 'curve', bend: 24, head: 'none' },
			},
			{
				key: 'edge:client-empty',
				from: 'node:client',
				to: 'grp:empty',
				label: 'planned',
			},
		],
	}

	const ocif1 = toOcif(graph)
	const ocif2 = toOcif(graph)

	// Determinism
	assert.equal(JSON.stringify(ocif1), JSON.stringify(ocif2), 'toOcif must be deterministic')

	// Valid OCIF v0.7 structure
	assert.equal(ocif1.ocif, OCIF_VERSION)
	assert.equal(ocif1.ocif, 'https://canvasprotocol.org/ocif/v0.7')
	assert.ok(Array.isArray(ocif1.nodes))
	assert.ok(Array.isArray(ocif1.relations))
	assert.ok(Array.isArray(ocif1.resources))
	assert.ok(Array.isArray(ocif1.schemas) && ocif1.schemas.length >= 3)

	// Groups map to @ocif/node/rect + @ocif/rel/group
	const platformNode = ocif1.nodes.find((n) => n.id === 'grp:platform')
	assert.ok(platformNode)
	assert.deepEqual(platformNode.position, [40, 40])
	assert.deepEqual(platformNode.size, [680, 420])
	assert.ok(platformNode.data.some((d) => d.type === '@ocif/node/rect'))
	const platformRel = ocif1.relations.find((r) => r.node === 'grp:platform')
	assert.ok(platformRel)
	const platformGroupExt = platformRel.data.find((d) => d.type === '@ocif/rel/group')
	assert.deepEqual(platformGroupExt.members, ['grp:compute', 'node:db'])

	// Nodes map with text resources and kit/style extensions
	const apiNode = ocif1.nodes.find((n) => n.id === 'node:api')
	assert.ok(apiNode)
	assert.deepEqual(apiNode.position, [110, 180])
	assert.deepEqual(apiNode.size, [180, 80])
	const apiRes = ocif1.resources.find((r) => r.id === apiNode.resource)
	assert.equal(apiRes.representations[0]['mime-type'], 'text/plain')
	assert.equal(apiRes.representations[0].content, 'API Gateway')

	// Edges map to @ocif/rel/edge preserving labels and keys
	const sqlRel = ocif1.relations.find((r) => r.id === 'edge:api-db')
	assert.ok(sqlRel)
	const sqlEdgeExt = sqlRel.data.find((d) => d.type === '@ocif/rel/edge')
	assert.equal(sqlEdgeExt.start, 'node:api')
	assert.equal(sqlEdgeExt.end, 'node:db')
	assert.equal(sqlEdgeExt.rel, 'SQL queries')
	assert.equal(sqlEdgeExt.directed, false)

	// Lossless round-trip via fromOcif and FORMATS.ocif
	const roundTripped = fromOcif(ocif1)
	assert.equal(roundTripped.tg, 1)
	assert.deepEqual(roundTripped.groups, graph.groups)
	assert.deepEqual(roundTripped.nodes, graph.nodes)
	assert.deepEqual(roundTripped.edges, graph.edges)

	const viaFormats = FORMATS.ocif.import(FORMATS.ocif.export(graph))
	assert.deepEqual(viaFormats.groups, graph.groups)
	assert.deepEqual(viaFormats.nodes, graph.nodes)
	assert.deepEqual(viaFormats.edges, graph.edges)

	console.log('ok  ocif: lossless TG -> OCIF v0.7 -> TG round-trip')
}

// ---- 2. Generic external OCIF v0.7 import (no @toucan/* extensions) -------------------------
{
	const external = {
		ocif: 'https://canvasprotocol.org/ocif/v0.7',
		nodes: [
			{ id: 'g1', position: [0, 0], size: [400, 300], resource: 'r-g1', data: [{ type: '@ocif/node/rect' }] },
			{ id: 'n1', position: [20, 40], size: [120, 60], resource: 'r-n1', data: [{ type: '@ocif/node/oval', strokeColor: '#4465e9' }] },
			{ id: 'n2', position: [220, 40], size: [120, 60], resource: 'r-n2', data: [{ type: '@ocif/node/rect' }] },
		],
		relations: [
			{ id: 'rel-g1', node: 'g1', data: [{ type: '@ocif/rel/group', members: ['n1', 'n2'] }] },
			{ id: 'e1', data: [{ type: '@ocif/rel/edge', start: 'n1', end: 'n2', directed: true, rel: 'calls' }] },
		],
		resources: [
			{ id: 'r-g1', representations: [{ 'mime-type': 'text/plain', content: 'Zone A' }] },
			{ id: 'r-n1', representations: [{ 'mime-type': 'text/plain', content: 'Alpha' }] },
			{ id: 'r-n2', representations: [{ 'mime-type': 'text/plain', content: 'Beta' }] },
		],
		schemas: [],
	}
	const tg = fromOcif(external)
	assert.equal(tg.tg, 1)
	assert.equal(tg.groups.length, 1)
	assert.equal(tg.groups[0].key, 'g1')
	assert.equal(tg.groups[0].label, 'Zone A')
	assert.equal(tg.nodes.length, 2)
	assert.equal(tg.nodes[0].group, 'g1')
	assert.equal(tg.nodes[0].style.geo, 'ellipse')
	assert.equal(tg.nodes[0].style.color, 'blue')
	assert.equal(tg.edges.length, 1)
	assert.deepEqual(tg.edges[0], { key: 'e1', from: 'n1', to: 'n2', label: 'calls' })
	console.log('ok  ocif: generic external OCIF v0.7 import')
}

// ---- 3. Lossless TG -> Excalidraw -> TG round-trip (customData.toucan parity) ---------------
{
	const graph = {
		tg: 1,
		groups: [
			{
				key: 'outer',
				label: 'Outer Frame',
				parent: null,
				box: { x: 0, y: 0, w: 600, h: 400 },
				style: { color: 'grey', dash: 'dashed' },
				meta: { area: 'system' },
			},
			{
				key: 'inner',
				label: 'Inner Frame',
				parent: 'outer',
				box: { x: 40, y: 80, w: 300, h: 240 },
				detail: 'Nested frame detail',
				refs: ['https://example.com/inner'],
			},
		],
		nodes: [
			{
				key: 'kit-node',
				text: 'Payment Card\nStripe',
				group: 'inner',
				box: { x: 80, y: 140, w: 200, h: 100 },
				rotation: 0.15,
				style: { geo: 'rounded', color: 'blue', fill: 'solid', dash: 'none', size: 'l', label: 'white', align: 'start', valign: 'start' },
				kit: { id: 'card', tone: 'blue', fields: { title: 'Payment Card', sub: 'Stripe', tags: ['v2', 'pci'] } },
				detail: 'Handles card charges and refunds.',
				refs: [{ ref: 'https://example.com/payments', label: 'Payments RFC' }],
				meta: { owner: 'billing', status: 'live' },
			},
			{
				key: 'meta-node',
				text: 'Ledger',
				group: 'outer',
				box: { x: 400, y: 140, w: 160, h: 80 },
				style: { geo: 'cloud', color: 'green', fill: 'pattern', dash: 'draw', size: 'xl' },
				meta: {
					detail: 'Append-only double-entry ledger.',
					refs: ['https://example.com/ledger'],
					proposed: { dash: 'solid' },
					owner: 'finance',
				},
			},
		],
		edges: [
			{
				key: 'edge:pay-ledger',
				from: 'kit-node',
				to: 'meta-node',
				label: 'posts entry',
				style: { color: 'violet', dash: 'dotted', size: 'l', route: 'curve', bend: 18, head: 'none', labelAt: 0.3 },
				detail: 'Idempotent write',
				refs: ['https://example.com/journal'],
				meta: { sync: true },
			},
		],
	}

	const elements = toExcalidrawElements(graph)
	const kitEl = elements.find((e) => e.id === 'kit-node')
	const metaEl = elements.find((e) => e.id === 'meta-node')
	const edgeEl = elements.find((e) => e.id === 'edge:pay-ledger')
	const innerEl = elements.find((e) => e.id === 'inner')

	// Verify customData.toucan payload directly
	assert.deepEqual(kitEl.customData.toucan.kit, graph.nodes[0].kit)
	assert.equal(kitEl.customData.toucan.detail, graph.nodes[0].detail)
	assert.deepEqual(kitEl.customData.toucan.refs, graph.nodes[0].refs)
	assert.deepEqual(kitEl.customData.toucan.style, graph.nodes[0].style)
	assert.deepEqual(kitEl.customData.toucan.meta, graph.nodes[0].meta)

	assert.equal(metaEl.customData.toucan.detail, graph.nodes[1].meta.detail)
	assert.deepEqual(metaEl.customData.toucan.refs, graph.nodes[1].meta.refs)
	assert.deepEqual(metaEl.customData.proposed, { dash: 'solid' })
	assert.equal(metaEl.customData.toucan.meta.proposed, undefined, 'proposed stays out of toucan.meta so acceptance strips it')

	assert.equal(innerEl.customData.toucan.parent, 'outer')
	assert.deepEqual(edgeEl.customData.toucan.style, graph.edges[0].style)
	assert.equal(edgeEl.customData.toucan.detail, graph.edges[0].detail)
	assert.deepEqual(edgeEl.customData.toucan.refs, graph.edges[0].refs)

	// Full lossless round-trip via fromExcalidraw and FORMATS.excalidraw
	const back = fromExcalidraw(elements)
	assert.deepEqual(back.groups, graph.groups)
	assert.deepEqual(back.nodes, graph.nodes)
	assert.deepEqual(back.edges, graph.edges)

	const viaFormats = FORMATS.excalidraw.import(FORMATS.excalidraw.export(graph))
	assert.deepEqual(viaFormats.groups, graph.groups)
	assert.deepEqual(viaFormats.nodes, graph.nodes)
	assert.deepEqual(viaFormats.edges, graph.edges)

	// Native proposal acceptance still strips proposed without corrupting other toucan/meta fields
	delete metaEl.customData.proposed
	const accepted = fromExcalidraw(elements)
	const acceptedMetaNode = accepted.nodes.find((n) => n.key === 'meta-node')
	assert.equal(acceptedMetaNode.meta.proposed, undefined)
	assert.equal(acceptedMetaNode.meta.detail, 'Append-only double-entry ledger.')
	assert.deepEqual(acceptedMetaNode.meta.refs, ['https://example.com/ledger'])
	assert.equal(acceptedMetaNode.meta.owner, 'finance')

	// Live Excalidraw style edits & dashed proposal acceptance are authoritative while preserving kit/detail/refs/size.
	{
		const proposedGraph = {
			tg: 1,
			groups: [],
			nodes: [
				{
					key: 'prop-node',
					text: 'Draft Service',
					group: null,
					box: { x: 0, y: 0, w: 180, h: 80 },
					style: { geo: 'rounded', color: 'blue', fill: 'semi', dash: 'dashed', size: 'l', align: 'start' },
					kit: { id: 'service-card', tone: 'blue', fields: { title: 'Draft Service' } },
					detail: 'Proposed service spec',
					refs: [{ ref: 'https://example.com/spec', label: 'Spec' }],
					meta: { proposed: { dash: 'solid' }, owner: 'platform' },
				},
			],
			edges: [],
		}
		const exEls = toExcalidrawElements(proposedGraph)
		const propEl = exEls.find((e) => e.id === 'prop-node')
		assert.equal(propEl.strokeStyle, 'dashed')

		// Accept proposal (strokeStyle -> solid, delete customData.proposed) and recolor to red with transparent fill.
		propEl.strokeStyle = 'solid'
		propEl.strokeColor = '#e03131'
		propEl.backgroundColor = 'transparent'
		delete propEl.customData.proposed

		const edited = fromExcalidraw(exEls)
		const n = edited.nodes[0]
		assert.equal(n.style.dash, 'solid', 'accepted strokeStyle=solid must override stale toucan.style.dash')
		assert.equal(n.style.color, 'red', 'live Excalidraw strokeColor edit must override stale toucan.style.color')
		assert.equal(n.style.fill, 'none', 'live Excalidraw backgroundColor=transparent must override stale toucan.style.fill')
		assert.equal(n.style.geo, 'rounded', 'lossy geo=rounded preserved from toucan.style')
		assert.equal(n.style.size, 'l', 'lossy size preserved from toucan.style')
		assert.equal(n.style.align, 'start', 'lossy align preserved from toucan.style')
		assert.deepEqual(n.kit, proposedGraph.nodes[0].kit, 'kit preserved')
		assert.equal(n.detail, 'Proposed service spec', 'detail preserved')
		assert.deepEqual(n.refs, proposedGraph.nodes[0].refs, 'refs preserved')
		assert.deepEqual(n.meta, { owner: 'platform' }, 'proposed removed while other meta preserved')
	}

	// Prototype keys like 'toString' must never match COLORS in OCIF codec.
	{
		const protoOcif = {
			ocif: OCIF_VERSION,
			nodes: [{ id: 'p1', position: [0, 0], size: [100, 50], data: [{ type: '@ocif/node/rect', strokeColor: 'toString' }] }],
			relations: [],
			resources: [],
			schemas: [],
		}
		const parsed = fromOcif(protoOcif)
		assert.equal(parsed.nodes[0].style.color, undefined, 'toString must not match COLORS')
		const exported = toOcif({ tg: 1, groups: [], nodes: [{ key: 'p2', text: 'x', style: { color: 'toString' } }], edges: [] })
		const vis = exported.nodes[0].data.find((d) => d.type === '@ocif/node/rect')
		assert.equal(vis.strokeColor, undefined, 'toString must not leak prototype function into OCIF strokeColor')
	}

	console.log('ok  excalidraw: lossless TG -> Excalidraw -> TG round-trip with customData.toucan parity')
}

// ---- 4. Invalid / malformed OCIF rejection --------------------------------------------------
{
	const badCases = [
		['null input', null, /expected a JSON object/i],
		['array input', [], /expected a JSON object/i],
		['string input', 'not-an-object', /expected a JSON object/i],
		['missing ocif version', { nodes: [] }, /missing "ocif" version/i],
		['unsupported version', { ocif: 'https://canvasprotocol.org/ocif/v0.5', nodes: [] }, /unsupported OCIF version/i],
		['non-array nodes', { ocif: OCIF_VERSION, nodes: {} }, /"nodes" must be an array/i],
		['non-array relations', { ocif: OCIF_VERSION, relations: 'bad' }, /"relations" must be an array/i],
		['non-array resources', { ocif: OCIF_VERSION, resources: 123 }, /"resources" must be an array/i],
		['non-array schemas', { ocif: OCIF_VERSION, schemas: {} }, /"schemas" must be an array/i],
		['node missing id', { ocif: OCIF_VERSION, nodes: [{ position: [0, 0] }] }, /nodes\[0\].*"id"/i],
		['duplicate node id', { ocif: OCIF_VERSION, nodes: [{ id: 'a' }, { id: 'a' }] }, /duplicate node id "a"/i],
		['invalid position', { ocif: OCIF_VERSION, nodes: [{ id: 'a', position: [1] }] }, /invalid "position"/i],
		['negative size', { ocif: OCIF_VERSION, nodes: [{ id: 'a', size: [-10, 20] }] }, /invalid "size"/i],
		['invalid node data', { ocif: OCIF_VERSION, nodes: [{ id: 'a', data: [{ noType: true }] }] }, /invalid "data"/i],
		['relation missing id', { ocif: OCIF_VERSION, relations: [{}] }, /relations\[0\].*"id"/i],
		['edge missing endpoints', { ocif: OCIF_VERSION, relations: [{ id: 'e1', data: [{ type: '@ocif/rel/edge', start: 'a' }] }] }, /"start" and "end"/i],
		['group non-array members', { ocif: OCIF_VERSION, relations: [{ id: 'g1', data: [{ type: '@ocif/rel/group', members: 'a' }] }] }, /"members"/i],
		['resource missing id', { ocif: OCIF_VERSION, resources: [{ representations: [] }] }, /resources\[0\].*"id"/i],
	]

	for (const [label, input, pattern] of badCases) {
		assert.throws(() => fromOcif(input), pattern, `expected rejection for: ${label}`)
	}

	assert.throws(() => FORMATS.ocif.import('{not valid json'), SyntaxError)
	console.log(`ok  ocif: rejected ${badCases.length} invalid/malformed inputs with clear errors`)
}
