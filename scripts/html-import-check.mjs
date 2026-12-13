// Deterministic regression tests for lib/html-import.mjs and routines/import-html.js.
//   node scripts/html-import-check.mjs
import assert from 'node:assert/strict'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_NODES,
	cssColorToToucanToken,
	decodeHtmlEntities,
	domSnapshotToToucanGraph,
	htmlToToucanGraph,
} from '../lib/html-import.mjs'
import { styleProblems, toExcalidrawElements } from '../lib/tg.mjs'
import { createRoutines } from '../server/routines.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function boxesOverlap(a, b) {
	return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

function assertValidTgStyles(tg, label) {
	assert.equal(tg.tg, 1, `${label}: tg version must be 1`)
	assert.ok(Array.isArray(tg.groups), `${label}: groups array`)
	assert.ok(Array.isArray(tg.nodes), `${label}: nodes array`)
	assert.deepEqual(tg.edges, [], `${label}: edges is empty array`)
	for (const n of tg.nodes) {
		assert.deepEqual(styleProblems(n.style), [], `${label}: node ${n.key} style must be valid TG style`)
		assert.ok(n.box && n.box.w > 0 && n.box.h > 0, `${label}: node ${n.key} must have positive box`)
	}
	for (const g of tg.groups) {
		assert.ok(g.box && g.box.w > 0 && g.box.h > 0, `${label}: group ${g.key} must have positive box`)
	}
}

function assertNoSiblingOverlaps(tg, label) {
	const groupsByParent = new Map()
	for (const g of tg.groups) {
		const p = g.parent ?? null
		groupsByParent.set(p, [...(groupsByParent.get(p) ?? []), g])
	}
	const nodesByGroup = new Map()
	for (const n of tg.nodes) {
		const p = n.group ?? null
		nodesByGroup.set(p, [...(nodesByGroup.get(p) ?? []), n])
	}
	const parents = new Set([null, ...tg.groups.map((g) => g.key)])
	for (const p of parents) {
		const siblings = [...(groupsByParent.get(p) ?? []), ...(nodesByGroup.get(p) ?? [])]
		for (let i = 0; i < siblings.length; i++) {
			for (let j = i + 1; j < siblings.length; j++) {
				assert.equal(
					boxesOverlap(siblings[i].box, siblings[j].box),
					false,
					`${label}: siblings ${siblings[i].key} and ${siblings[j].key} must not overlap`,
				)
			}
		}
		if (p !== null) {
			const parentBox = tg.groups.find((g) => g.key === p).box
			for (const child of siblings) {
				assert.ok(
					child.box.x >= parentBox.x &&
						child.box.y >= parentBox.y &&
						child.box.x + child.box.w <= parentBox.x + parentBox.w &&
						child.box.y + child.box.h <= parentBox.y + parentBox.h,
					`${label}: child ${child.key} must fit inside parent group ${p}`,
				)
			}
		}
	}
}

// 1. HTML-to-TG semantic mapping, layout, style hints, entities, and determinism
{
	const sampleHtml = `
		<!doctype html>
		<html>
		<head>
			<meta charset="utf-8">
			<base href="https://example.com/">
			<title>Should Not Appear</title>
		</head>
		<body>
			<header id="site-header">
				<nav class="top-nav">
					<a href="/docs">Docs</a>
					<a href="/pricing">Pricing</a>
					<button style="background-color: #4465e9; color: #ffffff;">Sign Up</button>
				</nav>
			</header>
			<main id="landing">
				<section class="hero-card" style="background: #f5f7ff;">
					<h1>Canvas &amp; Code &mdash; Together</h1>
					<p>Sketch ideas, paste HTML, and edit &lt;layers&gt; directly.</p>
					<div class="cta-row" style="display: flex; gap: 12px;">
						<button class="btn-green" style="background-color: rgb(9, 146, 104); color: white;">Get Started</button>
						<button style="background-color: #e03131; color: white;">Delete Draft</button>
					</div>
				</section>
				<article class="features" style="display: grid; grid-template-columns: repeat(2, 1fr);">
					<div class="feature-item">
						<h2>Fast Import</h2>
						<ul>
							<li>Zero external deps</li>
							<li>Deterministic layout</li>
						</ul>
					</div>
					<aside class="newsletter">
						<h3>Stay Updated</h3>
						<input type="email" placeholder="you@example.com">
						<textarea placeholder="Tell us what you are building..."></textarea>
					</aside>
				</article>
			</main>
			<footer id="site-footer">
				<p>&copy; 2026 Toucan</p>
			</footer>
		</body>
		</html>
	`

	const tg = htmlToToucanGraph(sampleHtml, { origin: { x: 100, y: 50 } })
	assertValidTgStyles(tg, 'sampleHtml')
	assertNoSiblingOverlaps(tg, 'sampleHtml')

	// Determinism: running twice produces identical output.
	assert.deepEqual(htmlToToucanGraph(sampleHtml, { origin: { x: 100, y: 50 } }), tg, 'htmlToToucanGraph must be deterministic')

	// Origin respected.
	const minX = Math.min(...[...tg.groups, ...tg.nodes].map((i) => i.box.x))
	const minY = Math.min(...[...tg.groups, ...tg.nodes].map((i) => i.box.y))
	assert.equal(minX, 100)
	assert.equal(minY, 50)

	// Semantic containers mapped to groups.
	const groupTags = new Set(tg.groups.map((g) => g.meta?.tag))
	for (const expectedTag of ['header', 'nav', 'main', 'section', 'article', 'aside', 'footer', 'div']) {
		assert.ok(groupTags.has(expectedTag), `expected group for <${expectedTag}>`)
	}
	assert.ok(tg.groups.some((g) => g.key === 'html:site-header'), 'id used for deterministic group key')
	assert.ok(tg.groups.some((g) => g.key === 'html:landing'), 'main id used for group key')

	// Content elements mapped to editable nodes with decoded entities and style hints.
	const h1 = tg.nodes.find((n) => n.meta?.tag === 'h1')
	assert.ok(h1, 'h1 node present')
	assert.equal(h1.text, 'Canvas & Code \u2014 Together')
	assert.equal(h1.style.size, 'xl')

	const p = tg.nodes.find((n) => n.text.includes('Sketch ideas'))
	assert.ok(p, 'paragraph node present')
	assert.equal(p.text, 'Sketch ideas, paste HTML, and edit <layers> directly.')

	const signUp = tg.nodes.find((n) => n.text === 'Sign Up')
	assert.equal(signUp.style.color, 'blue')
	assert.equal(signUp.style.geo, 'rounded')
	assert.equal(signUp.style.fill, 'solid')

	const startBtn = tg.nodes.find((n) => n.text === 'Get Started')
	assert.equal(startBtn.style.color, 'green')

	const deleteBtn = tg.nodes.find((n) => n.text === 'Delete Draft')
	assert.equal(deleteBtn.style.color, 'red')

	const listItems = tg.nodes.filter((n) => n.meta?.tag === 'li')
	assert.equal(listItems.length, 2)
	assert.equal(listItems[0].text, '• Zero external deps')

	const emailInput = tg.nodes.find((n) => n.meta?.tag === 'input')
	assert.equal(emailInput.text, 'you@example.com')
	const textarea = tg.nodes.find((n) => n.meta?.tag === 'textarea')
	assert.equal(textarea.text, 'Tell us what you are building...')

	// Nav links laid out horizontally (same y, increasing x).
	const docsLink = tg.nodes.find((n) => n.text === 'Docs')
	const pricingLink = tg.nodes.find((n) => n.text === 'Pricing')
	assert.equal(docsLink.box.y, pricingLink.box.y, 'nav links share row y')
	assert.ok(pricingLink.box.x > docsLink.box.x + docsLink.box.w, 'nav links placed left-to-right')

	// Grid children in <article> placed side-by-side (2 columns).
	const featureGroup = tg.groups.find((g) => g.meta?.className === 'feature-item')
	const asideGroup = tg.groups.find((g) => g.meta?.tag === 'aside')
	assert.equal(featureGroup.box.y, asideGroup.box.y, '2-column grid puts children on same row')
	assert.ok(asideGroup.box.x > featureGroup.box.x + featureGroup.box.w, '2nd grid column is to the right of 1st')

	// Compatible with Excalidraw TG projection.
	const ex = toExcalidrawElements(tg)
	assert.ok(ex.length > tg.nodes.length, 'toExcalidrawElements projects HTML-imported TG cleanly')

	// Single-pass entity decoding (no double-decoding).
	assert.equal(decodeHtmlEntities('&amp;lt;script&amp;gt; &#x2014; &#65;'), '&lt;script&gt; \u2014 A')
	assert.equal(cssColorToToucanToken('#4465e9'), 'blue')
	assert.equal(cssColorToToucanToken('rgb(224, 49, 49)'), 'red')
	console.log('ok  htmlToToucanGraph: semantic containers, nodes, layout, style hints, entities, determinism')
}

// 2. Strict sanitization: <script>, <style>, <iframe>, <object>, <embed>, <meta>, <base>, comments, on* attrs, javascript: URLs
{
	const hostileHtml = `
		<!-- secret comment <p>COMMENT_LEAK</p> -->
		<meta http-equiv="refresh" content="0;url=https://evil.example">
		<base href="https://evil.example/">
		<style>body { background: red; } /* STYLE_LEAK */</style>
		<script>window.pwned = true; const fake = "<p>SCRIPT_LEAK</p>";</script>
		<iframe src="https://evil.example/frame">IFRAME_LEAK</iframe>
		<object data="evil.swf">OBJECT_LEAK</object>
		<embed src="evil.swf" />
		<section id="safe-card" onclick="alert('CLICK_LEAK')" ONMOUSEOVER="steal()">
			<h2 onload="alert('LOAD_LEAK')">Safe Title</h2>
			<a href="javascript:alert('JS_URL_LEAK')" onerror="alert('ERR_LEAK')">Click Me</a>
			<button style="background: url(javascript:alert(1)); color: #4465e9;" onfocus="evil()">Clean Action</button>
		</section>
	`

	const tg = htmlToToucanGraph(hostileHtml)
	assertValidTgStyles(tg, 'hostileHtml')
	const serialized = JSON.stringify(tg)

	for (const forbidden of [
		'COMMENT_LEAK',
		'STYLE_LEAK',
		'SCRIPT_LEAK',
		'IFRAME_LEAK',
		'OBJECT_LEAK',
		'CLICK_LEAK',
		'LOAD_LEAK',
		'JS_URL_LEAK',
		'ERR_LEAK',
		'onclick',
		'onmouseover',
		'onload',
		'onerror',
		'onfocus',
		'javascript:',
		'evil.swf',
		'evil.example',
	]) {
		assert.ok(!serialized.toLowerCase().includes(forbidden.toLowerCase()), `sanitized TG must not contain "${forbidden}"`)
	}

	assert.equal(tg.groups.length, 1)
	assert.equal(tg.nodes.length, 3)
	assert.equal(tg.nodes[0].text, 'Safe Title')
	assert.equal(tg.nodes[1].text, 'Click Me')
	assert.equal(tg.nodes[1].meta.href, undefined, 'javascript: href must be stripped')
	assert.equal(tg.nodes[2].text, 'Clean Action')
	console.log('ok  htmlToToucanGraph: strict stripping of script/style/iframe/object/embed/meta/base/comments/on*/javascript:')
}

// 3. Size and node bounds enforcement
{
	assert.equal(DEFAULT_MAX_NODES, 200)
	assert.equal(DEFAULT_MAX_BYTES, 256 * 1024)

	assert.throws(() => htmlToToucanGraph(null), TypeError)
	assert.throws(() => htmlToToucanGraph('<p>hi</p>', { maxBytes: 4 }), RangeError, 'rejects input exceeding maxBytes')

	const manyParagraphs = Array.from({ length: 10 }, (_, i) => `<p>Item ${i}</p>`).join('')
	assert.throws(() => htmlToToucanGraph(manyParagraphs, { maxNodes: 5 }), RangeError, 'rejects input exceeding maxNodes')
	assert.equal(htmlToToucanGraph(manyParagraphs, { maxNodes: 10 }).nodes.length, 10, 'allows exact maxNodes count')
	console.log('ok  htmlToToucanGraph: maxBytes and maxNodes bounds enforced cleanly')
}

// 4. domSnapshotToToucanGraph: bounding rect preservation, hierarchy, styles, sanitization, caps
{
	const snapshot = {
		tag: 'section',
		id: 'pricing-panel',
		className: 'pricing-card',
		rect: { x: 40, y: 80, w: 420, h: 320 },
		styles: { backgroundColor: '#ffffff' },
		children: [
			{
				tag: 'script',
				text: 'alert("DOM_SCRIPT_LEAK")',
				rect: { x: 0, y: 0, w: 10, h: 10 },
			},
			{
				tag: 'div',
				text: 'Hidden text',
				rect: { x: 50, y: 90, w: 100, h: 30 },
				styles: { display: 'none' },
			},
			{
				tag: 'h2',
				id: 'plan-title',
				text: 'Pro Plan',
				rect: { x: 64, y: 104, w: 220, h: 40 },
				styles: { color: '#1d1d1d', fontSize: '24px' },
			},
			{
				tag: 'p',
				text: 'Unlimited canvases &amp; team sync.',
				rect: { x: 64, y: 156, w: 340, h: 52 },
				styles: { color: '#64748b' },
			},
			{
				tag: 'button',
				id: 'upgrade-btn',
				text: 'Upgrade Now',
				rect: { x: 64, y: 230, w: 160, h: 44 },
				styles: { backgroundColor: '#ae3ec9', color: '#ffffff', borderRadius: '8px' },
			},
		],
	}

	const tg = domSnapshotToToucanGraph(snapshot)
	assertValidTgStyles(tg, 'domSnapshot')
	assert.equal(tg.groups.length, 1)
	assert.equal(tg.nodes.length, 3)

	const panel = tg.groups[0]
	assert.equal(panel.key, 'dom:pricing-panel')
	assert.equal(panel.label, 'Pricing Panel')
	assert.deepEqual(panel.box, { x: 40, y: 80, w: 420, h: 320 }, 'group rect preserved directly')

	const title = tg.nodes.find((n) => n.key === 'dom:plan-title')
	assert.deepEqual(title.box, { x: 64, y: 104, w: 220, h: 40 }, 'heading rect preserved directly')
	assert.equal(title.group, 'dom:pricing-panel')

	const body = tg.nodes.find((n) => n.meta.tag === 'p')
	assert.equal(body.text, 'Unlimited canvases & team sync.')
	assert.deepEqual(body.box, { x: 64, y: 156, w: 340, h: 52 }, 'paragraph rect preserved directly')

	const btn = tg.nodes.find((n) => n.key === 'dom:upgrade-btn')
	assert.deepEqual(btn.box, { x: 64, y: 230, w: 160, h: 44 }, 'button rect preserved directly')
	assert.equal(btn.style.color, 'violet')
	assert.equal(btn.style.fill, 'solid')
	assert.equal(btn.style.geo, 'rounded')

	// Origin shift works cleanly.
	const shifted = domSnapshotToToucanGraph(snapshot, { origin: { x: 200, y: 100 } })
	assert.deepEqual(shifted.groups[0].box, { x: 240, y: 180, w: 420, h: 320 })
	assert.deepEqual(shifted.nodes.find((n) => n.key === 'dom:upgrade-btn').box, { x: 264, y: 330, w: 160, h: 44 })

	// Dangerous tags and hidden elements stripped.
	assert.ok(!JSON.stringify(tg).includes('DOM_SCRIPT_LEAK'))
	assert.ok(!JSON.stringify(tg).includes('Hidden text'))

	// maxNodes enforced.
	assert.throws(() => domSnapshotToToucanGraph(snapshot, { maxNodes: 2 }), RangeError)
	assert.throws(() => domSnapshotToToucanGraph(null), TypeError)
	console.log('ok  domSnapshotToToucanGraph: bounding rect preservation, styles, sanitization, caps')
}

// 5. Routine contract compliance and execution (routines/import-html.js)
{
	const routines = createRoutines({ shipped: join(ROOT, 'routines'), data: join(ROOT, '.nonexistent-routines-dir') })
	const routine = routines.get('import-html')
	assert.ok(routine, 'routines/import-html.js is discovered as shipped routine "import-html"')
	assert.equal(routine.source, 'shipped')
	assert.equal(routine.kind, 'content')
	assert.deepEqual(routine.engines, ['tldraw', 'excalidraw'])
	assert.ok(routine.title !== routine.name && routine.description && routine.when && routine.args, 'routine header complete')

	const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
	const runRoutine = async (args, mockToucan) => {
		const fn = new AsyncFunction('editor', 'tl', 'toucan', routines.program(routine, args))
		return fn({}, {}, mockToucan)
	}

	const applied = []
	const mockToucan = {
		scene: {
			items: () => [{ id: 'existing-1', key: 'existing-1', kind: 'box', x: 0, y: 20, w: 200, h: 120 }],
			planSkipped: () => 0,
		},
		applyGraph: async (g, opts) => {
			applied.push({ g, opts })
		},
	}

	// HTML snippet import via routine: auto-places beside existing canvas content and strips script/onclick.
	const htmlRes = await runRoutine(
		{
			html: '<section id="card" onclick="evil()"><script>alert(1)</script><h1>Hello</h1><p>World</p><button style="background:#4465e9">Go</button></section>',
		},
		mockToucan,
	)
	assert.equal(htmlRes.groups, 1)
	assert.equal(htmlRes.nodes, 3)
	assert.equal(htmlRes.changed, 4)
	assert.equal(applied.length, 1)
	assert.equal(applied[0].g.groups[0].box.x, 280, 'auto-placed 80px right of existing canvas box')
	assert.equal(applied[0].g.groups[0].box.y, 20, 'aligned with existing canvas top y')
	assert.equal(applied[0].opts.move, true)
	assert.ok(!JSON.stringify(applied[0].g).includes('alert(1)'))
	assert.ok(!JSON.stringify(applied[0].g).includes('onclick'))

	// DOM snapshot import via routine with explicit origin.
	const snapRes = await runRoutine(
		{
			origin: { x: 10, y: 20 },
			snapshot: {
				tag: 'article',
				id: 'snap-card',
				rect: { x: 0, y: 0, w: 300, h: 180 },
				children: [{ tag: 'h2', id: 'snap-h', text: 'Snapshot Heading', rect: { x: 16, y: 16, w: 200, h: 36 } }],
			},
		},
		mockToucan,
	)
	assert.equal(snapRes.groups, 1)
	assert.equal(snapRes.nodes, 1)
	assert.equal(applied.length, 2)
	assert.deepEqual(applied[1].g.groups[0].box, { x: 10, y: 20, w: 300, h: 180 })
	assert.deepEqual(applied[1].g.nodes[0].box, { x: 26, y: 36, w: 200, h: 36 })

	// Missing input returns cleanly without mutating canvas.
	const emptyRes = await runRoutine({}, mockToucan)
	assert.equal(emptyRes.changed, 0)
	assert.equal(applied.length, 2)

	// Cap exceeded returns rejection summary cleanly without mutating canvas.
	const cappedRes = await runRoutine({ html: '<p>a</p><p>b</p><p>c</p>', maxNodes: 2 }, mockToucan)
	assert.equal(cappedRes.changed, 0)
	assert.match(cappedRes.error, /maxNodes/)
	assert.equal(applied.length, 2)

	// Routine also strips quote-tricky raw-text script tags cleanly.
	const quotedScriptRes = await runRoutine({ html: '<script title="/>">alert(1)</script><p>ok</p>' }, mockToucan)
	assert.equal(quotedScriptRes.nodes, 1)
	assert.equal(quotedScriptRes.graph.nodes[0].text, 'ok')
	assert.ok(!JSON.stringify(quotedScriptRes.graph).includes('alert(1)'))
	console.log('ok  routines/import-html.js: contract compliance, HTML & snapshot import, placement, caps')
}

// 6. Linear-time ReDoS immunity, quote-aware raw-text tag stripping, data: URL blocking, and DOM cycle guard
{
	const t0 = performance.now()
	const redos1 = htmlToToucanGraph('<div' + ' '.repeat(15000))
	const dt1 = performance.now() - t0
	assert.ok(dt1 < 100, `unclosed <div with 15000 spaces must complete in < 100ms, took ${dt1.toFixed(1)}ms`)
	assert.equal(redos1.nodes.length, 0)

	const t1 = performance.now()
	const redos2 = htmlToToucanGraph('<script '.repeat(4000))
	const dt2 = performance.now() - t1
	assert.ok(dt2 < 100, `4000 repeated <script tags must complete in < 100ms, took ${dt2.toFixed(1)}ms`)
	assert.equal(redos2.nodes.length, 0)

	const quotedScript = htmlToToucanGraph('<script title="/>">alert(1)</script><p>ok</p>')
	assert.equal(quotedScript.nodes.length, 1)
	assert.equal(quotedScript.nodes[0].text, 'ok')
	assert.ok(!JSON.stringify(quotedScript).includes('alert(1)'), 'quoted /> inside <script> must not leak script body')

	// Block all data: URLs while allowing https:, http:, mailto:, #, /, relative.
	const urlTg = htmlToToucanGraph(`
		<a href="data:image/svg+xml,<svg onload=alert(1)>">Data SVG</a>
		<a href="data:text/plain,hello">Data Text</a>
		<a href="https://example.com/a">HTTPS</a>
		<a href="http://example.com/b">HTTP</a>
		<a href="mailto:team@example.com">Mail</a>
		<a href="#top">Hash</a>
		<a href="/docs">Root</a>
		<a href="guide/start.html">Rel</a>
	`)
	const hrefOf = (label) => urlTg.nodes.find((n) => n.text === label)?.meta?.href
	assert.equal(hrefOf('Data SVG'), undefined, 'data:image/svg+xml must be stripped')
	assert.equal(hrefOf('Data Text'), undefined, 'data:text/plain must be stripped')
	assert.equal(hrefOf('HTTPS'), 'https://example.com/a')
	assert.equal(hrefOf('HTTP'), 'http://example.com/b')
	assert.equal(hrefOf('Mail'), 'mailto:team@example.com')
	assert.equal(hrefOf('Hash'), '#top')
	assert.equal(hrefOf('Root'), '/docs')
	assert.equal(hrefOf('Rel'), 'guide/start.html')

	// Cyclic DOM snapshot terminates cleanly via WeakSet cycle guard.
	const cyclic = { tag: 'section', id: 'loop', rect: { x: 0, y: 0, w: 200, h: 100 }, children: [] }
	cyclic.children.push(cyclic, { tag: 'p', text: 'Inside cycle', rect: { x: 10, y: 10, w: 120, h: 30 } })
	const cyclicTg = domSnapshotToToucanGraph(cyclic)
	assert.equal(cyclicTg.groups.length, 1)
	assert.equal(cyclicTg.nodes.length, 1)
	assert.equal(cyclicTg.nodes[0].text, 'Inside cycle')

	console.log(`ok  html-import security: ReDoS (${dt1.toFixed(1)}ms / ${dt2.toFixed(1)}ms), quoted raw-text script, data: URLs, DOM cycle guard`)
}
