// Deterministic regression tests for Excalidraw arrow-binding integrity during keyed redraws,
// moves, resizes, shape-type replacements, and pruning (lib/excalidraw-bindings.mjs).
import assert from 'node:assert/strict'
import { reconcileExcalidrawGraph, reprojectExcalidrawArrow, syncBoundElements } from '../lib/excalidraw-bindings.mjs'
import { fromExcalidraw } from '../lib/tg.mjs'

const byId = (els) => new Map(els.filter((e) => !e.isDeleted).map((e) => [e.id, e]))
const byKey = (els) => new Map(els.filter((e) => !e.isDeleted && !(e.type === 'text' && e.containerId)).map((e) => [e.customData?.key ?? e.id, e]))

function arrowEndpoints(arrow) {
	const first = arrow.points[0]
	const last = arrow.points.at(-1)
	return {
		start: { x: arrow.x + first[0], y: arrow.y + first[1] },
		end: { x: arrow.x + last[0], y: arrow.y + last[1] },
	}
}

function distToBox(pt, box) {
	const cx = Math.max(box.x, Math.min(pt.x, box.x + box.width))
	const cy = Math.max(box.y, Math.min(pt.y, box.y + box.height))
	return Math.hypot(pt.x - cx, pt.y - cy)
}

function assertBindingsConsistent(els, label) {
	const live = els.filter((e) => !e.isDeleted)
	const map = byId(els)
	for (const a of live.filter((e) => e.type === 'arrow')) {
		for (const end of ['startBinding', 'endBinding']) {
			const b = a[end]
			if (!b) continue
			const host = map.get(b.elementId)
			assert.ok(host, `${label}: ${a.id}.${end}.elementId (${b.elementId}) must exist and not be deleted`)
			const matches = (host.boundElements ?? []).filter((x) => x.type === 'arrow' && x.id === a.id)
			assert.equal(matches.length, 1, `${label}: ${host.id}.boundElements must list ${a.id} exactly once (got ${matches.length})`)
		}
	}
	for (const e of live.filter((x) => x.type !== 'arrow' && !(x.type === 'text' && x.containerId))) {
		const seen = new Set()
		for (const b of e.boundElements ?? []) {
			const k = `${b.type}:${b.id}`
			assert.equal(seen.has(k), false, `${label}: duplicate boundElement ${k} on ${e.id}`)
			seen.add(k)
			const target = map.get(b.id)
			assert.ok(target, `${label}: stale boundElement ${k} on ${e.id}`)
			if (b.type === 'arrow') {
				const pointsHere = target.startBinding?.elementId === e.id || target.endBinding?.elementId === e.id
				assert.ok(pointsHere, `${label}: ${e.id}.boundElements lists arrow ${b.id} that is not bound to it`)
			}
		}
	}
}

// ---- 1. Initial creation + move/resize with both listed and unlisted arrows -------------------
{
	const baseGraph = {
		groups: [],
		nodes: [
			{ key: 'a', text: 'API', box: { x: 0, y: 0, w: 140, h: 70 } },
			{ key: 'b', text: 'Worker', box: { x: 300, y: 0, w: 140, h: 70 } },
			{ key: 'c', text: 'Store', box: { x: 600, y: 0, w: 140, h: 70 } },
		],
		edges: [
			{ from: 'a', to: 'b', label: 'jobs' },
			{ from: 'b', to: 'c', label: 'writes' },
		],
	}
	const r1 = reconcileExcalidrawGraph({ current: [], tg: baseGraph })
	assertBindingsConsistent(r1.elements, 'initial')

	// Move & resize `b` far away, only listing `b` (not `edge:a->b` or `edge:b->c`) in the upsert.
	const r2 = reconcileExcalidrawGraph({
		current: r1.elements,
		tg: {
			groups: [],
			nodes: [{ key: 'b', text: 'Worker v2', box: { x: 320, y: 420, w: 220, h: 110 } }],
			edges: [],
		},
		move: true,
	})
	assertBindingsConsistent(r2.elements, 'partial move/resize')
	const k2 = byKey(r2.elements)
	const a2 = k2.get('a')
	const b2 = k2.get('b')
	const c2 = k2.get('c')
	const ab = k2.get('edge:a->b')
	const bc = k2.get('edge:b->c')
	assert.equal(b2.x, 320)
	assert.equal(b2.y, 420)
	assert.equal(b2.width, 220)
	assert.equal(b2.height, 110)
	assert.equal(ab.startBinding.elementId, a2.id)
	assert.equal(ab.endBinding.elementId, b2.id)
	assert.equal(bc.startBinding.elementId, b2.id)
	assert.equal(bc.endBinding.elementId, c2.id)

	const abPts = arrowEndpoints(ab)
	const bcPts = arrowEndpoints(bc)
	assert.ok(distToBox(abPts.start, a2) <= 12, `edge:a->b start should hug box a (dist=${distToBox(abPts.start, a2)})`)
	assert.ok(distToBox(abPts.end, b2) <= 12, `edge:a->b end should track moved box b (dist=${distToBox(abPts.end, b2)})`)
	assert.ok(distToBox(bcPts.start, b2) <= 12, `edge:b->c start should track moved box b (dist=${distToBox(bcPts.start, b2)})`)
	assert.ok(distToBox(bcPts.end, c2) <= 12, `edge:b->c end should hug box c (dist=${distToBox(bcPts.end, c2)})`)

	// Arrow label for edge:a->b must also have moved down with the arrow (not stuck at y ~ 35).
	const abLabel = r2.elements.find((e) => !e.isDeleted && e.type === 'text' && e.containerId === ab.id)
	assert.ok(abLabel, 'edge:a->b keeps its bound text label')
	assert.ok(abLabel.y > 150, `edge:a->b label should recenter onto moved arrow (got y=${abLabel.y})`)
	console.log('ok  excalidraw-bindings: partial move/resize reprojects unlisted arrows & labels without drift')
}

// ---- 2. Redrawing a keyed node as another shape type (rect -> diamond -> frame -> rect) -------
{
	const r1 = reconcileExcalidrawGraph({
		current: [],
		tg: {
			groups: [],
			nodes: [
				{ key: 'src', text: 'Source', box: { x: 0, y: 100, w: 150, h: 80 } },
				{ key: 'gate', text: 'Gate', box: { x: 300, y: 100, w: 160, h: 100 } },
			],
			edges: [{ from: 'src', to: 'gate' }],
		},
	})
	// Simulate a hand-drawn element whose id differs from its customData.key.
	const remapped = r1.elements.map((e) => {
		if (e.id === 'gate') return { ...e, id: 'rand-gate-1' }
		if (e.containerId === 'gate') return { ...e, containerId: 'rand-gate-1' }
		if (e.type === 'arrow' && e.endBinding?.elementId === 'gate') return { ...e, endBinding: { ...e.endBinding, elementId: 'rand-gate-1' } }
		return e
	})

	// Redraw `gate` as a diamond at a new size.
	const r2 = reconcileExcalidrawGraph({
		current: remapped,
		tg: {
			groups: [],
			nodes: [{ key: 'gate', text: 'Decision', box: { x: 340, y: 120, w: 200, h: 140 }, style: { geo: 'diamond' } }],
			edges: [{ from: 'src', to: 'gate' }],
		},
		move: true,
	})
	assertBindingsConsistent(r2.elements, 'rect -> diamond')
	const gateDiamond = byKey(r2.elements).get('gate')
	const arrowDiamond = byKey(r2.elements).get('edge:src->gate')
	assert.equal(gateDiamond.id, 'rand-gate-1', 'shape-type replacement preserves existing element id')
	assert.equal(gateDiamond.type, 'diamond', 'shape type updated to diamond')
	assert.equal(arrowDiamond.endBinding.elementId, 'rand-gate-1')
	assert.ok(distToBox(arrowEndpoints(arrowDiamond).end, gateDiamond) <= 12, 'arrow end tracks redrawn diamond')

	// Update text/color ONLY (no style.geo): must keep `diamond` type, not revert to rectangle.
	const r2b = reconcileExcalidrawGraph({
		current: r2.elements,
		tg: {
			groups: [],
			nodes: [{ key: 'gate', text: 'Decision v2', style: { color: 'blue' } }],
			edges: [],
		},
		move: false,
	})
	assert.equal(byKey(r2b.elements).get('gate').type, 'diamond', 'omitting style.geo preserves existing diamond type')
	assertBindingsConsistent(r2b.elements, 'preserve diamond type')

	// Redraw `gate` as a frame (group) under the same key.
	const r3 = reconcileExcalidrawGraph({
		current: r2b.elements,
		tg: {
			groups: [{ key: 'gate', label: 'Gate Frame', box: { x: 340, y: 80, w: 320, h: 240 } }],
			nodes: [{ key: 'src', text: 'Source', box: { x: 0, y: 100, w: 150, h: 80 } }],
			edges: [{ from: 'src', to: 'gate' }],
		},
		move: true,
	})
	assertBindingsConsistent(r3.elements, 'diamond -> frame')
	const gateFrame = byKey(r3.elements).get('gate')
	const arrowFrame = byKey(r3.elements).get('edge:src->gate')
	assert.equal(gateFrame.id, 'rand-gate-1')
	assert.equal(gateFrame.type, 'frame')
	assert.equal(gateFrame.name, 'Gate Frame')
	assert.equal(arrowFrame.endBinding.elementId, 'rand-gate-1')
	assert.equal(r3.elements.filter((e) => !e.isDeleted && e.type === 'text' && e.containerId === 'rand-gate-1').length, 0, 'frame has no dangling bound text label')

	// Redraw `gate` back from frame -> rectangle (kit/box redraw).
	const r4 = reconcileExcalidrawGraph({
		current: r3.elements,
		tg: {
			groups: [],
			nodes: [
				{ key: 'src', text: 'Source', box: { x: 0, y: 100, w: 150, h: 80 } },
				{ key: 'gate', text: 'Gate Kit', box: { x: 400, y: 160, w: 180, h: 90 }, kit: { id: 'card', fields: { title: 'Gate Kit' } } },
			],
			edges: [{ from: 'src', to: 'gate' }],
		},
		move: true,
	})
	assertBindingsConsistent(r4.elements, 'frame -> rect')
	const gateBack = byKey(r4.elements).get('gate')
	const arrowBack = byKey(r4.elements).get('edge:src->gate')
	assert.equal(gateBack.id, 'rand-gate-1')
	assert.equal(gateBack.type, 'rectangle')
	assert.equal(arrowBack.endBinding.elementId, 'rand-gate-1')
	assert.ok(distToBox(arrowEndpoints(arrowBack).end, gateBack) <= 12, 'arrow tracks frame -> rect redraw')
	assert.ok(r4.elements.some((e) => !e.isDeleted && e.type === 'text' && e.containerId === 'rand-gate-1' && e.originalText === 'Gate Kit'), 'rect recreated bound text label')

	// Round-trip through fromExcalidraw preserves the bound edge.
	const tgOut = fromExcalidraw(r4.elements)
	assert.equal(tgOut.edges.length, 1)
	assert.equal(tgOut.edges[0].from, 'src')
	assert.equal(tgOut.edges[0].to, 'gate')
	console.log('ok  excalidraw-bindings: shape-type redraws (rect -> diamond -> frame -> rect) keep bindings & geometry intact')
}

// ---- 3. Rebinding an arrow whose host node was deleted and recreated with a new id ------------
{
	const r1 = reconcileExcalidrawGraph({
		current: [],
		tg: {
			groups: [],
			nodes: [
				{ key: 'n1', text: 'One', box: { x: 0, y: 0, w: 120, h: 60 } },
				{ key: 'n2', text: 'Two', box: { x: 260, y: 0, w: 120, h: 60 } },
			],
			edges: [{ from: 'n1', to: 'n2' }],
		},
	})
	// Simulate n2 being deleted and replaced by a new element with a brand-new id at a new position.
	const broken = r1.elements.map((e) => (e.id === 'n2' ? { ...e, isDeleted: true } : e))
	broken.push({
		...r1.elements.find((e) => e.id === 'n2'),
		id: 'n2-recreated',
		x: 500,
		y: 250,
		isDeleted: false,
		boundElements: [],
		customData: { key: 'n2' },
	})
	const r2 = reconcileExcalidrawGraph({
		current: broken,
		tg: { groups: [], nodes: [], edges: [] },
	})
	assertBindingsConsistent(r2.elements, 'recreated host rebind')
	const arrow = byKey(r2.elements).get('edge:n1->n2')
	const n2New = byKey(r2.elements).get('n2')
	assert.equal(n2New.id, 'n2-recreated')
	assert.equal(arrow.endBinding.elementId, 'n2-recreated', 'arrow rebinds to recreated host id')
	assert.ok(distToBox(arrowEndpoints(arrow).end, n2New) <= 12, 'rebound arrow reprojects onto recreated host')
	console.log('ok  excalidraw-bindings: arrow rebinds & reprojects when keyed host is recreated with new id')
}

// ---- 4. Elbowed arrow reprojection & prune cleans boundElements -------------------------------
{
	const r1 = reconcileExcalidrawGraph({
		current: [],
		tg: {
			groups: [],
			nodes: [
				{ key: 'x', text: 'X', box: { x: 0, y: 0, w: 120, h: 60 } },
				{ key: 'y', text: 'Y', box: { x: 280, y: 180, w: 120, h: 60 } },
			],
			edges: [{ from: 'x', to: 'y', style: { route: 'elbow' } }],
		},
	})
	const r2 = reconcileExcalidrawGraph({
		current: r1.elements,
		tg: {
			groups: [],
			nodes: [{ key: 'y', text: 'Y', box: { x: 480, y: 320, w: 160, h: 80 } }],
			edges: [],
		},
		move: true,
	})
	assertBindingsConsistent(r2.elements, 'elbow move')
	const elbow = byKey(r2.elements).get('edge:x->y')
	const yEl = byKey(r2.elements).get('y')
	assert.equal(elbow.elbowed, true, 'elbowed flag preserved')
	assert.ok(Array.isArray(elbow.startBinding.fixedPoint), 'elbow startBinding keeps fixedPoint')
	assert.ok(Array.isArray(elbow.endBinding.fixedPoint), 'elbow endBinding keeps fixedPoint')
	assert.ok(distToBox(arrowEndpoints(elbow).end, yEl) <= 12, 'elbow end tracks moved box')

	// Prune the edge and verify both nodes' boundElements drop the pruned arrow.
	const r3 = reconcileExcalidrawGraph({
		current: r2.elements,
		tg: {
			groups: [],
			nodes: [
				{ key: 'x', text: 'X' },
				{ key: 'y', text: 'Y' },
			],
			edges: [],
		},
		prune: true,
	})
	assertBindingsConsistent(r3.elements, 'prune arrow')
	assert.equal((byKey(r3.elements).get('x').boundElements ?? []).filter((b) => b.type === 'arrow').length, 0)
	assert.equal((byKey(r3.elements).get('y').boundElements ?? []).filter((b) => b.type === 'arrow').length, 0)
	console.log('ok  excalidraw-bindings: elbowed arrows track moves and prune cleans host boundElements')
}

// ---- 5. syncBoundElements deduplication & reprojectExcalidrawArrow direct check ---------------
{
	const hostA = { id: 'a', type: 'rectangle', x: 0, y: 0, width: 100, height: 60, isDeleted: false, boundElements: [{ type: 'arrow', id: 'arr' }, { type: 'arrow', id: 'arr' }, { type: 'arrow', id: 'ghost' }] }
	const hostB = { id: 'b', type: 'rectangle', x: 300, y: 200, width: 100, height: 60, isDeleted: false, boundElements: [] }
	const arr = { id: 'arr', type: 'arrow', x: 100, y: 30, width: 10, height: 10, points: [[0, 0], [10, 0]], isDeleted: false, startBinding: { elementId: 'a', focus: 0, gap: 4 }, endBinding: { elementId: 'b', focus: 0, gap: 4 } }
	const map = new Map([['a', hostA], ['b', hostB], ['arr', arr]])
	syncBoundElements(map)
	assert.deepEqual(map.get('a').boundElements, [{ type: 'arrow', id: 'arr' }])
	assert.deepEqual(map.get('b').boundElements, [{ type: 'arrow', id: 'arr' }])
	const { arrow: moved } = reprojectExcalidrawArrow(arr, hostA, hostB)
	assert.ok(distToBox(arrowEndpoints(moved).end, hostB) <= 12)
	console.log('ok  excalidraw-bindings: syncBoundElements deduplicates/repairs and reprojectExcalidrawArrow lands on target')
}

// ---- 6. Preserve custom multi-point waypoints, sharp 3-point polylines, and elbowed listed edges
{
	// (a) Multi-point custom polyline (>3 points) with roundness: null preserves waypoints & sharp corners.
	const hostA = { id: 'a', type: 'rectangle', x: 0, y: 0, width: 100, height: 60, isDeleted: false, boundElements: [] }
	const hostB = { id: 'b', type: 'rectangle', x: 500, y: 260, width: 100, height: 60, isDeleted: false, boundElements: [] }
	const poly4 = {
		id: 'arr4',
		type: 'arrow',
		x: 106,
		y: 30,
		width: 300,
		height: 150,
		points: [[0, 0], [94, 0], [94, 150], [288, 150]], // canvas inner waypoints: (200, 30) and (200, 180)
		elbowed: false,
		roundness: null,
		isDeleted: false,
		startBinding: { elementId: 'a', focus: 0, gap: 4 },
		endBinding: { elementId: 'b', focus: 0, gap: 4 },
	}
	const { arrow: moved4 } = reprojectExcalidrawArrow(poly4, hostA, hostB)
	assert.equal(moved4.points.length, 4, '4-point polyline keeps all 4 points')
	assert.equal(moved4.roundness, null, 'sharp multi-point polyline keeps roundness: null')
	assert.deepEqual(
		{ x: moved4.x + moved4.points[1][0], y: moved4.y + moved4.points[1][1] },
		{ x: 200, y: 30 },
		'first intermediate waypoint preserved in canvas coords',
	)
	assert.deepEqual(
		{ x: moved4.x + moved4.points[2][0], y: moved4.y + moved4.points[2][1] },
		{ x: 200, y: 180 },
		'second intermediate waypoint preserved in canvas coords',
	)
	assert.ok(distToBox(arrowEndpoints(moved4).end, hostB) <= 12, '4-point polyline end tracks moved hostB')

	// (b) Sharp 3-point polyline (roundness: null) preserves its corner waypoint and roundness: null.
	const sharp3 = {
		id: 'arr3',
		type: 'arrow',
		x: 106,
		y: 30,
		width: 200,
		height: 150,
		points: [[0, 0], [194, 0], [194, 150]], // canvas corner waypoint: (300, 30)
		elbowed: false,
		roundness: null,
		isDeleted: false,
		startBinding: { elementId: 'a', focus: 0, gap: 4 },
		endBinding: { elementId: 'b', focus: 0, gap: 4 },
	}
	const { arrow: moved3 } = reprojectExcalidrawArrow(sharp3, hostA, hostB)
	assert.equal(moved3.points.length, 3, 'sharp 3-point polyline keeps 3 points')
	assert.equal(moved3.roundness, null, 'sharp 3-point polyline preserves roundness: null')
	assert.deepEqual(
		{ x: moved3.x + moved3.points[1][0], y: moved3.y + moved3.points[1][1] },
		{ x: 300, y: 30 },
		'sharp 3-point corner waypoint preserved in canvas coords',
	)
	assert.ok(distToBox(arrowEndpoints(moved3).end, hostB) <= 12, 'sharp 3-point polyline end tracks moved hostB')

	// (c) Listed edge in reconcileExcalidrawGraph with style.route omitted preserves existing elbowed route.
	const r1 = reconcileExcalidrawGraph({
		current: [],
		tg: {
			groups: [],
			nodes: [
				{ key: 'e1', text: 'E1', box: { x: 0, y: 0, w: 120, h: 60 } },
				{ key: 'e2', text: 'E2', box: { x: 280, y: 180, w: 120, h: 60 } },
			],
			edges: [{ from: 'e1', to: 'e2', style: { route: 'elbow' } }],
		},
	})
	const r2 = reconcileExcalidrawGraph({
		current: r1.elements,
		tg: {
			groups: [],
			nodes: [
				{ key: 'e1', text: 'E1', box: { x: 0, y: 0, w: 120, h: 60 } },
				{ key: 'e2', text: 'E2', box: { x: 520, y: 320, w: 140, h: 80 } },
			],
			edges: [{ from: 'e1', to: 'e2', label: 'still elbow' }],
		},
		move: true,
	})
	assertBindingsConsistent(r2.elements, 'listed elbow edge without style.route')
	const elbowListed = byKey(r2.elements).get('edge:e1->e2')
	const e2El = byKey(r2.elements).get('e2')
	assert.equal(elbowListed.elbowed, true, 'listed edge without style.route preserves elbowed: true')
	assert.equal(elbowListed.roundness, null, 'elbowed arrow keeps roundness: null')
	assert.ok(Array.isArray(elbowListed.startBinding.fixedPoint), 'elbowed startBinding keeps fixedPoint')
	assert.ok(Array.isArray(elbowListed.endBinding.fixedPoint), 'elbowed endBinding keeps fixedPoint')
	assert.ok(distToBox(arrowEndpoints(elbowListed).end, e2El) <= 12, 'listed elbowed edge tracks moved endpoint')
	console.log('ok  excalidraw-bindings: preserves multi-point waypoints, sharp 3-point polylines, and elbowed listed edges')
}
