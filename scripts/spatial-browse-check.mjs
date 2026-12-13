import assert from 'node:assert/strict'
import {
	boxesOverlap,
	buildHandoffCard,
	buildRouteFlowEdge,
	placeBesideView,
	routeKeyFor,
	sanitizeHttpUrl,
	sanitizeSourceFile,
} from '../lib/spatial-browse.mjs'

// 1. Non-overlapping beside-view placement (right of source, shifting down if occupied)
{
	const source = { x: 100, y: 80, w: 320, h: 220 }
	const first = placeBesideView(source, [source], { gap: 60, width: 300, height: 200 })
	assert.deepEqual(first, { x: 480, y: 80, w: 300, h: 200 })
	assert.equal(boxesOverlap(source, first), false)

	// Second beside-view call shifts down below the occupied slot.
	const second = placeBesideView(source, [source, first], { gap: 60, width: 300, height: 200 })
	assert.deepEqual(second, { x: 480, y: 340, w: 300, h: 200 })
	assert.equal(boxesOverlap(first, second), false)

	// Staggered tall obstacle spanning across the second slot pushes placement further down.
	const tallBlocker = { x: 520, y: 300, w: 180, h: 350 }
	const third = placeBesideView(source, [source, first, tallBlocker], { gap: 60, width: 300, height: 200 })
	assert.deepEqual(third, { x: 480, y: 710, w: 300, h: 200 })
	for (const box of [source, first, tallBlocker]) {
		assert.equal(boxesOverlap(third, box), false, 'placed box must not overlap any existing box')
	}

	// Deterministic across repeated calls and supports { width, height } input shape.
	const altSource = { x: 100, y: 80, width: 320, height: 220 }
	assert.deepEqual(
		placeBesideView(altSource, [source, first, tallBlocker], { gap: 60, width: 300, height: 200 }),
		third,
	)

	// Invalid sourceBox throws TypeError.
	assert.throws(() => placeBesideView(null, []), TypeError)
	console.log('ok  placeBesideView: right-hand placement, downward collision shift, determinism')
}

// 2. Route-identity preservation and keyed flow arrow creation
{
	const sourceKey = routeKeyFor('/checkout')
	const destKey = routeKeyFor('route:/checkout/confirm')
	assert.equal(sourceKey, 'route:/checkout')
	assert.equal(destKey, 'route:/checkout/confirm')
	assert.equal(routeKeyFor(sourceKey), sourceKey, 'routeKeyFor is idempotent')

	const edge = buildRouteFlowEdge(sourceKey, destKey, { label: 'cmd-click', trigger: 'modified-click' })
	assert.equal(edge.key, 'edge:route:/checkout->route:/checkout/confirm')
	assert.equal(edge.from, sourceKey)
	assert.equal(edge.to, destKey)
	assert.equal(edge.label, 'cmd-click')
	assert.equal(edge.trigger, 'modified-click')
	assert.equal(edge.meta.kind, 'spatial-browse-flow')
	assert.equal(edge.meta.sourceRouteKey, sourceKey)
	assert.equal(edge.meta.destRouteKey, destKey)
	assert.equal(edge.meta.pinnedRouteIdentity, true)

	// Default label and trigger when omitted.
	const defaultEdge = buildRouteFlowEdge(sourceKey, destKey)
	assert.equal(defaultEdge.label, 'open beside')
	assert.equal(defaultEdge.trigger, 'open-beside')

	assert.throws(() => buildRouteFlowEdge('', destKey), TypeError)
	assert.throws(() => buildRouteFlowEdge(sourceKey, '   '), TypeError)
	console.log('ok  buildRouteFlowEdge: pinned route identity and keyed flow arrow')
}

// 3. Copycat / live-app / editor handoff card & safe URL validation
{
	const card = buildHandoffCard({
		route: '/checkout',
		viewport: { width: 1440, height: 900 },
		revision: { id: 'rev-3', number: 3, title: 'Checkout flow' },
		sourceFile: 'app/Review.tsx',
		copycatUrl: 'https://copycat.example.com/sessions/abc?route=checkout',
		appUrl: 'http://localhost:3000/checkout',
		notes: [{ id: 'n1', author: 'Reviewer', text: 'Tighten spacing above CTA' }],
	})

	assert.equal(card.kind, 'handoff-card')
	assert.equal(card.routeKey, 'route:/checkout')
	assert.equal(card.key, 'handoff:route:/checkout')
	assert.deepEqual(card.viewport, { width: 1440, height: 900, label: '1440x900' })
	assert.equal(card.revision.label, 'v3')
	assert.equal(card.sourceFile, 'app/Review.tsx')
	assert.equal(card.links.copycat, 'https://copycat.example.com/sessions/abc?route=checkout')
	assert.equal(card.links.app, 'http://localhost:3000/checkout')
	assert.deepEqual(card.rejected, [])
	assert.deepEqual(card.actions.map((a) => a.kind), ['copycat', 'app', 'editor'])
	assert.match(card.text, /Handoff · \/checkout · v3 · 1440x900/)
	assert.match(card.text, /Source: app\/Review\.tsx/)

	// Reject javascript:, data:, vbscript:, file:, and path traversal.
	const unsafe = buildHandoffCard({
		route: '/checkout',
		viewport: '390x844',
		revision: 4,
		sourceFile: '../../etc/passwd',
		copycatUrl: 'javascript:alert(1)',
		appUrl: 'data:text/html,<script>alert(1)</script>',
		notes: ['Check mobile header'],
	})

	assert.equal(unsafe.links.copycat, null)
	assert.equal(unsafe.links.app, null)
	assert.equal(unsafe.sourceFile, null)
	assert.deepEqual(unsafe.actions, [])
	assert.equal(unsafe.rejected.length, 3)
	assert.ok(unsafe.rejected.some((r) => r.field === 'copycatUrl' && r.reason === 'unsupported-scheme:javascript:'))
	assert.ok(unsafe.rejected.some((r) => r.field === 'appUrl' && r.reason === 'unsupported-scheme:data:'))
	assert.ok(unsafe.rejected.some((r) => r.field === 'sourceFile' && r.reason === 'path-traversal'))

	for (const bad of ['JAVASCRIPT:void(0)', 'vbscript:msgbox(1)', 'file:///etc/hosts', 'ftp://example.com/a', 'not a url']) {
		assert.equal(sanitizeHttpUrl(bad).ok, false, `must reject ${bad}`)
	}
	assert.equal(sanitizeSourceFile('javascript:alert(1)').ok, false)
	assert.equal(sanitizeSourceFile('src/routes/checkout.tsx:42').ok, true)
	console.log('ok  buildHandoffCard: structured descriptor and strict http(s)/source validation')
}

// 4. End-to-end spatial browsing flow: multiple beside views + handoff card
{
	const activeFrame = { x: 40, y: 40, w: 320, h: 220 }
	const sourceKey = routeKeyFor('landing')
	const placed = [activeFrame]

	const destAKey = routeKeyFor('pricing')
	const destABox = placeBesideView(activeFrame, placed, { gap: 64, width: 320, height: 220 })
	placed.push(destABox)
	const edgeA = buildRouteFlowEdge(sourceKey, destAKey, { trigger: 'modified-click' })

	const destBKey = routeKeyFor('signup')
	const destBBox = placeBesideView(activeFrame, placed, { gap: 64, width: 320, height: 220 })
	placed.push(destBBox)
	const edgeB = buildRouteFlowEdge(sourceKey, destBKey, { trigger: 'button' })

	const handoff = buildHandoffCard({
		route: 'landing',
		revision: { id: 'rev-1', number: 1, title: 'Landing' },
		sourceFile: 'app/Review.tsx',
		copycatUrl: 'https://copycat.example.com/r/landing',
	})
	const handoffBox = placeBesideView(activeFrame, placed, { gap: 64, width: 340, height: 240 })
	placed.push(handoffBox)
	const edgeHandoff = buildRouteFlowEdge(sourceKey, handoff.key, { label: 'handoff', trigger: 'handoff' })

	// Verify pairwise non-overlap across all 4 frames/cards.
	for (let i = 0; i < placed.length; i++) {
		for (let j = i + 1; j < placed.length; j++) {
			assert.equal(boxesOverlap(placed[i], placed[j]), false, `box ${i} and box ${j} must not overlap`)
		}
	}
	assert.deepEqual([edgeA.from, edgeB.from, edgeHandoff.from], [sourceKey, sourceKey, sourceKey])
	assert.deepEqual(new Set([edgeA.key, edgeB.key, edgeHandoff.key]).size, 3)
	console.log('ok  composed spatial browse + handoff flow: zero overlaps and preserved route identity')
}
