// Regression checks for layout-craft items #9, #10, and #11:
//   #9  describe() words for custom states, skipped markers, and deterministic reading order
//   #10 nested groups/panels and grid corner header cell
//   #11 curved state-machine arrows & non-overlapping downward-group arrow-label placement
//   node scripts/layout-craft-check.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { layOut } from '../lib/layouts.mjs'
import { routePath, runsThrough, sampleCurve } from '../lib/route.mjs'
import { describe } from '../lib/tg.mjs'

const overlaps = (a, b, pad = 0) => a.x < b.x + b.w - pad && b.x < a.x + a.w - pad && a.y < b.y + b.h - pad && b.y < a.y + a.h - pad
const contains = (outer, inner, pad = 0) =>
	inner.x >= outer.x + pad &&
	inner.y >= outer.y + pad &&
	inner.x + inner.w <= outer.x + outer.w - pad &&
	inner.y + inner.h <= outer.y + outer.h - pad

// ---- #9: describe() custom states, skipped markers, and reading order -------------------------------------------------------
{
	// Custom state tokens, custom statuses map, statusLabel, dashed vs dotted, and skipped markers (both tg.skipped and meta.skipped).
	const tg = {
		tg: 1,
		groups: [
			{ key: 'g-a', label: 'Alpha', meta: { status: 'in_review' }, box: { x: 0, y: 0, w: 200, h: 120 } },
			{ key: 'g-b', label: 'Beta (being built)', meta: { status: 'building' }, box: { x: 260, y: 0, w: 200, h: 120 } },
		],
		nodes: [
			{ key: 'n1', text: 'API', group: 'g-a', meta: { status: 'qa_hold' }, box: { x: 20, y: 30, w: 120, h: 60 } },
			{ key: 'n2', text: 'Worker', group: 'g-a', meta: { status: 'live' }, box: { x: 20, y: 110, w: 120, h: 60 } },
			{ key: 'n3', text: 'Legacy', group: 'g-b', meta: { status: 'sunset', statusLabel: 'Sunsetting', skipped: 'archived' }, box: { x: 280, y: 30, w: 120, h: 60 } },
			{ key: 'n4', text: 'Draft', meta: { status: 'custom_beta', skipped: true }, box: { x: 0, y: 200, w: 120, h: 60 } },
		],
		edges: [
			{ from: 'n1', to: 'n3', style: { dash: 'dashed' }, label: 'sync' },
			{ from: 'n3', to: 'n4', style: { dash: 'dotted' } },
		],
		skipped: { 'draw shape': 1, 'arrow without both ends bound': 2, 'zero ignored': 0 },
	}
	const out = describe(tg, { title: 'System', statuses: { qa_hold: { label: 'On QA hold' } } })
	assert.match(out, /^System\n\nFrames, left to right:\n/, 'single row of frames reads left to right')
	assert.match(out, /- Alpha \(in review\): API \(on qa hold\); Worker\n/, 'custom group status, custom statuses label, and unmarked live state')
	assert.match(out, /- Beta \(being built\): Legacy \(sunsetting, skipped: archived\)\n/, 'existing group status is not duplicated; statusLabel and skipped reason rendered')
	assert.match(out, /Outside any frame:\n- Draft \(custom beta, skipped\)\n/, 'custom snake_case status and boolean skipped marker rendered')
	assert.match(out, /- API -> Legacy \(dashed\), labeled "sync"\n/, 'dashed arrow rendered as (dashed)')
	assert.match(out, /- Legacy -> Draft \(dotted\)\n/, 'dotted arrow rendered as (dotted)')
	assert.match(out, /Skipped:\n- arrow without both ends bound: 2\n- draw shape: 1\n$/, 'tg.skipped entries rendered sorted and zero counts omitted')

	// Prototype-safe status lookup: Object.prototype keys like 'constructor' or 'toString' must not resolve to [native code].
	const protoDesc = describe(
		{
			tg: 1,
			groups: [],
			nodes: [
				{ key: 'p1', text: 'Service A', meta: { status: 'constructor' }, box: { x: 0, y: 0, w: 120, h: 60 } },
				{ key: 'p2', text: 'Service B', meta: { status: 'toString' }, box: { x: 160, y: 0, w: 120, h: 60 } },
			],
			edges: [],
		},
		{ statuses: {} },
	)
	assert.doesNotMatch(protoDesc, /native code/i, 'prototype-named statuses never emit [native code]')
	assert.match(protoDesc, /- Service A \(constructor\)\n/, 'constructor status renders literally')
	assert.match(protoDesc, /- Service B \(tostring\)\n/, 'toString status renders literally')

	// Vertical column reading order (top to bottom).
	const vertical = describe({
		tg: 1,
		groups: [],
		nodes: [
			{ key: 'c', text: 'Third', box: { x: 0, y: 240, w: 120, h: 60 } },
			{ key: 'a', text: 'First', box: { x: 0, y: 0, w: 120, h: 60 } },
			{ key: 'b', text: 'Second', box: { x: 0, y: 120, w: 120, h: 60 } },
		],
		edges: [],
	})
	assert.equal(vertical, 'Boxes, top to bottom:\n- First\n- Second\n- Third\n')

	// 2D grid reading order (top to bottom, left to right) on d04-one (3x2 grid of frames A-F).
	const d04 = JSON.parse(readFileSync(new URL('./fixtures/redesign/d04-one.json', import.meta.url), 'utf8'))
	const d04tg = await layOut(d04)
	const d04desc = describe(d04tg)
	assert.match(d04desc, /^Frames, top to bottom, left to right:\n/, '2D grid of frames announces row-major reading order')
	const frameLines = d04desc.split('\nArrows:\n')[0].split('\n').filter((l) => l.startsWith('- '))
	assert.deepEqual(
		frameLines.map((l) => l.slice(2, 3)),
		['H', 'I', 'J', 'K', 'L', 'M'],
		'd04-one 3x2 frames read row-by-row (A-C then D-F), not column-by-column',
	)
	console.log('ok  layout-craft #9: describe() custom states, skipped markers, and reading order')
}

// ---- #10: nested groups/panels and grid corner header -----------------------------------------------------------------------
{
	// 10a. Nested groups in flow() (including piece-packing with a second disconnected group).
	const nestedFlowSpec = {
		kind: 'flow',
		direction: 'DOWN',
		groups: [
			{ id: 'outer', label: 'Outer Platform' },
			{ id: 'inner', label: 'Inner Service With A Long Frame Name', parent: 'outer' },
			{ id: 'other', label: 'Separate Piece' },
		],
		nodes: [
			{ id: 'a', text: 'Ingress', group: 'inner' },
			{ id: 'b', text: 'Processor', group: 'inner' },
			{ id: 'c', text: 'Audit', group: 'outer' },
			{ id: 'd', text: 'Standalone', group: 'other' },
		],
		edges: [
			{ from: 'a', to: 'b', label: 'dispatch' },
			{ from: 'b', to: 'c' },
		],
	}
	const nf = await layOut(nestedFlowSpec)
	assert.deepEqual(await layOut(nestedFlowSpec), nf, 'nested flow is deterministic')
	const gOuter = nf.groups.find((g) => g.key === 'outer')
	const gInner = nf.groups.find((g) => g.key === 'inner')
	const gOther = nf.groups.find((g) => g.key === 'other')
	assert.equal(gInner.parent, 'outer', 'nested flow group records parent')
	assert.ok(contains(gOuter.box, gInner.box, 20), 'outer group encloses nested child group with padding')
	for (const n of nf.nodes.filter((n) => n.group === 'inner')) assert.ok(contains(gInner.box, n.box), `${n.key} sits inside inner group`)
	assert.ok(contains(gOuter.box, nf.nodes.find((n) => n.key === 'c').box), 'direct child node sits inside outer group')
	assert.ok(gInner.box.w >= gInner.label.length * 8 + 32, 'nested child group is wide enough for its name')
	assert.ok(!overlaps(gOuter.box, gOther.box), 'separate piece does not overlap nested outer group')
	await assert.rejects(
		layOut({ kind: 'flow', groups: [{ id: 'bad', label: 'Bad', parent: 'missing' }], nodes: [{ id: 'x', text: 'X', group: 'bad' }], edges: [] }),
		/has parent "missing"/,
	)
	await assert.rejects(
		layOut({ kind: 'flow', groups: [{ id: 'g1', label: 'Self', parent: 'g1' }], nodes: [{ id: 'x', text: 'X', group: 'g1' }], edges: [] }),
		/cycle.*g1 -> g1/i,
		'self-referential group parent throws clear cycle error',
	)
	await assert.rejects(
		layOut({
			kind: 'flow',
			groups: [
				{ id: 'g1', label: 'One', parent: 'g2' },
				{ id: 'g2', label: 'Two', parent: 'g1' },
			],
			nodes: [{ id: 'x', text: 'X', group: 'g1' }],
			edges: [],
		}),
		/cycle.*g1 -> g2 -> g1/i,
		'2-node group parent cycle throws clear cycle error',
	)

	// Empty nested child group gets positive non-zero height and is enclosed by its parent group.
	const emptyNested = await layOut({
		kind: 'flow',
		direction: 'DOWN',
		groups: [
			{ id: 'outer', label: 'Outer' },
			{ id: 'empty-child', label: 'Empty Child', parent: 'outer' },
		],
		nodes: [{ id: 'n1', text: 'Node 1', group: 'outer' }],
		edges: [],
	})
	const emptyChildGroup = emptyNested.groups.find((g) => g.key === 'empty-child')
	const emptyOuterGroup = emptyNested.groups.find((g) => g.key === 'outer')
	assert.ok(emptyChildGroup && emptyChildGroup.box.h >= 80, `empty nested child group has height >= 80 (got ${emptyChildGroup?.box.h})`)
	assert.ok(emptyChildGroup.box.w > 0, `empty nested child group has positive width (got ${emptyChildGroup.box.w})`)
	assert.ok(contains(emptyOuterGroup.box, emptyChildGroup.box), 'outer group encloses empty nested child group')

	// 10b. Nested panels in map().
	const nestedMapSpec = {
		kind: 'map',
		columns: [
			[
				{
					id: 'platform',
					title: 'Platform',
					status: 'building',
					tiles: [{ id: 'gw', text: 'Gateway' }],
					panels: [
						{ id: 'auth', title: 'Auth Core', tiles: [{ id: 'sso', text: 'SSO' }, { id: 'tokens', text: 'Tokens' }] },
						{ id: 'billing', title: 'Billing', status: 'planned', tiles: [{ id: 'inv', text: 'Invoices' }] },
					],
				},
			],
			[{ id: 'warehouse', title: 'Warehouse', tiles: [{ id: 'lake', text: 'Data Lake' }] }],
		],
		links: [
			{ from: 'auth', to: 'warehouse', label: 'events' },
			{ from: 'inv', to: 'lake' },
		],
	}
	const nm = await layOut(nestedMapSpec)
	assert.deepEqual(await layOut(nestedMapSpec), nm, 'nested map is deterministic')
	const pPlatform = nm.groups.find((g) => g.key === 'platform')
	const pAuth = nm.groups.find((g) => g.key === 'auth')
	const pBilling = nm.groups.find((g) => g.key === 'billing')
	assert.equal(pAuth.parent, 'platform', 'nested panel sets parent')
	assert.equal(pBilling.parent, 'platform', 'second nested panel sets parent')
	assert.equal(pAuth.meta.panel, true, 'nested panel is marked meta.panel')
	assert.equal(pAuth.meta.status, 'building', 'nested panel inherits parent status when unset')
	assert.equal(pBilling.meta.status, 'planned', 'nested panel keeps its own status override')
	assert.ok(contains(pPlatform.box, pAuth.box, 20), 'outer map panel encloses first nested panel with padding')
	assert.ok(contains(pPlatform.box, pBilling.box, 20), 'outer map panel encloses second nested panel with padding')
	assert.ok(!overlaps(pAuth.box, pBilling.box), 'sibling nested panels do not overlap')
	assert.equal(nm.edges.length, 2, 'links from nested panel and nested tile are preserved')

	// 10c. Grid corner header cell.
	const gSpec = {
		kind: 'grid',
		corner: 'Stage / Role',
		columns: ['Plan', 'Build'],
		rows: [
			{ label: 'Product', cells: ['Scope', 'Review'] },
			{ label: 'Eng', cells: ['Design', 'Ship'] },
		],
	}
	const gg = await layOut(gSpec)
	const corner = gg.nodes.find((n) => n.key === 'corner')
	const col0 = gg.nodes.find((n) => n.key === 'col-0')
	const row0 = gg.nodes.find((n) => n.key === 'row-0')
	assert.ok(corner, 'grid corner header node is emitted')
	assert.equal(corner.text, 'Stage / Role')
	assert.equal(corner.meta.grid, true)
	assert.equal(corner.meta.corner, true)
	assert.equal(corner.box.x, row0.box.x, 'corner aligns with row label column')
	assert.equal(corner.box.w, row0.box.w, 'corner matches row label width')
	assert.equal(corner.box.y, col0.box.y, 'corner aligns with column header row')
	assert.equal(corner.box.h, col0.box.h, 'corner matches column header height')
	for (const n of gg.nodes) if (n !== corner) assert.ok(!overlaps(corner.box, n.box), `corner does not overlap ${n.key}`)

	const objCorner = await layOut({
		kind: 'grid',
		corner: { id: 'axis-head', text: 'LongUnbrokenCornerToken', color: 'blue', fill: 'semi' },
		columns: ['A'],
		rows: [{ label: 'R', cells: ['C'] }],
	})
	const cNode = objCorner.nodes.find((n) => n.key === 'axis-head')
	assert.ok(cNode && cNode.style.color === 'blue' && cNode.style.fill === 'semi', 'object corner preserves id and style')
	assert.ok(cNode.box.w >= 200, 'label column widens to fit long corner token')

	const noCorner = await layOut({ kind: 'grid', columns: ['A'], rows: [{ label: 'R', cells: ['C'] }] })
	assert.equal(noCorner.nodes.some((n) => n.meta?.corner), false, 'grid without corner emits no corner cell')
	console.log('ok  layout-craft #10: nested groups/panels and grid corner header')
}

// ---- #11: curved state-machine arrows & downward-group arrow-label placement ------------------------------------------------
{
	// State machine with bidirectional cycle + back-edge.
	const smSpec = {
		kind: 'flow',
		direction: 'DOWN',
		nodes: [
			{ id: 'draft', text: 'draft', shape: 'oval' },
			{ id: 'review', text: 'review', shape: 'oval' },
			{ id: 'done', text: 'done', shape: 'oval' },
		],
		edges: [
			{ from: 'draft', to: 'review', label: 'submit' },
			{ from: 'review', to: 'draft', label: 'request changes' },
			{ from: 'review', to: 'done', label: 'approve' },
			{ from: 'done', to: 'draft', label: 'reopen' },
		],
	}
	const sm = await layOut(smSpec)
	assert.deepEqual(await layOut(smSpec), sm, 'curved state machine is deterministic')
	const byKey = new Map(sm.nodes.map((n) => [n.key, n]))
	const fwd = sm.edges.find((e) => e.from === 'draft' && e.to === 'review')
	const rev = sm.edges.find((e) => e.from === 'review' && e.to === 'draft')
	const back = sm.edges.find((e) => e.from === 'done' && e.to === 'draft')
	assert.equal(fwd.style.route, 'curve', 'bidirectional forward edge is curved')
	assert.equal(rev.style.route, 'curve', 'bidirectional reverse edge is curved')
	assert.ok(fwd.style.bend > 0 && rev.style.bend > 0, 'bidirectional pair uses positive bend so curves bow to opposite sides')
	const pFwd = routePath({ ...byKey.get('draft').box, geo: 'oval' }, { ...byKey.get('review').box, geo: 'oval' }, { kind: 'arc', bend: fwd.style.bend }).points
	const pRev = routePath({ ...byKey.get('review').box, geo: 'oval' }, { ...byKey.get('draft').box, geo: 'oval' }, { kind: 'arc', bend: rev.style.bend }).points
	assert.ok(Math.hypot(pFwd[1].x - pRev[1].x, pFwd[1].y - pRev[1].y) >= 60, 'bidirectional curve midpoints are well separated')

	assert.equal(back.style.route, 'curve', 'state-machine back-edge is curved')
	assert.ok(Math.abs(back.style.bend) >= 40, 'back-edge has a real curve bend')
	const backPts = sampleCurve(routePath({ ...byKey.get('done').box, geo: 'oval' }, { ...byKey.get('draft').box, geo: 'oval' }, { kind: 'arc', bend: back.style.bend }).points)
	assert.equal(runsThrough(backPts, byKey.get('review').box), false, 'curved back-edge clears intermediate state box')

	// d04-one: curved back-edges/cycles clear boxes, and downward-group labels stay clear of source/target boxes.
	const d04 = JSON.parse(readFileSync(new URL('./fixtures/redesign/d04-one.json', import.meta.url), 'utf8'))
	const tg = await layOut(d04)
	assert.deepEqual(await layOut(d04), tg, 'd04-one is deterministic')
	const d04Nodes = new Map(tg.nodes.map((n) => [n.key, n]))
	const curved = tg.edges.filter((e) => e.style.route === 'curve')
	assert.ok(curved.length >= 6, `d04-one emits curved cycle/back-edges (got ${curved.length})`)
	for (const e of curved) {
		assert.ok(Math.abs(e.style.bend) >= 30, `${e.key} has non-zero bend`)
		const a = d04Nodes.get(e.from), b = d04Nodes.get(e.to)
		const pts = sampleCurve(routePath({ ...a.box, geo: a.style.geo }, { ...b.box, geo: b.style.geo }, { kind: 'arc', bend: e.style.bend }).points)
		const through = tg.nodes.filter((n) => n.key !== e.from && n.key !== e.to && runsThrough(pts, n.box)).map((n) => n.key)
		assert.deepEqual(through, [], `d04-one curved ${e.key} runs through no other box`)
	}
	const pointAt = (pts, t) => {
		const segs = pts.slice(1).map((q, i) => ({ a: pts[i], b: q, len: Math.hypot(q.x - pts[i].x, q.y - pts[i].y) }))
		const total = segs.reduce((s, g) => s + g.len, 0)
		let target = total * t
		for (const s of segs) {
			if (target <= s.len || s === segs.at(-1)) {
				const f = s.len ? Math.min(1, Math.max(0, target / s.len)) : 0
				return { x: s.a.x + (s.b.x - s.a.x) * f, y: s.a.y + (s.b.y - s.a.y) * f }
			}
			target -= s.len
		}
		return pts[0]
	}
	const adjusted = tg.edges.filter((e) => e.style.labelAt != null)
	assert.ok(adjusted.length > 0, 'd04-one adjusts labelAt on downward-group arrows where midpoint would collide')
	for (const e of tg.edges) {
		if (!e.label) continue
		const a = d04Nodes.get(e.from), b = d04Nodes.get(e.to)
		const r = routePath({ ...a.box, geo: a.style.geo }, { ...b.box, geo: b.style.geo }, { kind: e.style.route === 'elbow' ? 'elbow' : 'arc', bend: e.style.bend ?? 0, anchors: e.style.anchors })
		const pts = r.curve ? sampleCurve(r.points) : r.points
		const p = pointAt(pts, e.style.labelAt ?? 0.5)
		const lines = Math.max(1, Math.ceil((e.label.length * 8.5 + 16) / 200))
		const lw = Math.min(200, e.label.length * 8.5 + 16), lh = lines * 22 + 8
		const lb = { x: p.x - lw / 2, y: p.y - lh / 2, w: lw, h: lh }
		assert.equal(overlaps(lb, a.box, 6), false, `d04-one ${e.key} label stays clear of source box ${e.from}`)
		assert.equal(overlaps(lb, b.box, 6), false, `d04-one ${e.key} label stays clear of target box ${e.to}`)
	}
	console.log('ok  layout-craft #11: curved state-machine arrows and downward-group arrow-label placement')
}
