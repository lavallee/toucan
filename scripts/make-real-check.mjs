// Deterministic regression checks for lib/make-real.mjs and app/MakeRealFrame.tsx.
//   node scripts/make-real-check.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	buildIterationPrompt,
	buildSandboxedSrcDoc,
	collectFrameAnnotations,
	MAKE_REAL_DEFAULT_CSP,
	MAKE_REAL_MAX_PAYLOAD_BYTES,
	MAKE_REAL_NETWORK_CSP,
	MAKE_REAL_SANDBOX,
} from '../lib/make-real.mjs'

// 1. Strict sandbox attributes: strictly allow-scripts only (opaque origin)
{
	assert.equal(MAKE_REAL_SANDBOX, 'allow-scripts')
	const tokens = MAKE_REAL_SANDBOX.split(/\s+/).filter(Boolean)
	assert.deepEqual(tokens, ['allow-scripts'])
	assert.ok(!tokens.includes('allow-same-origin'), 'sandbox must NOT include allow-same-origin')
	assert.ok(!tokens.includes('allow-top-navigation'), 'sandbox must NOT include allow-top-navigation')
	assert.ok(!tokens.includes('allow-top-navigation-by-user-activation'), 'sandbox must NOT include allow-top-navigation-by-user-activation')
	assert.equal(MAKE_REAL_MAX_PAYLOAD_BYTES, 256 * 1024)
}

// 2. CSP meta injection (default strict offline policy + opt-in allowNetwork)
{
	assert.equal(
		MAKE_REAL_DEFAULT_CSP,
		"default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:;",
	)
	assert.ok(MAKE_REAL_DEFAULT_CSP.includes("base-uri 'none';"), 'default CSP includes base-uri none')
	assert.ok(MAKE_REAL_DEFAULT_CSP.includes("form-action 'none';"), 'default CSP includes form-action none')
	assert.ok(MAKE_REAL_NETWORK_CSP.includes("base-uri 'none';"), 'network CSP includes base-uri none')
	assert.ok(MAKE_REAL_NETWORK_CSP.includes("form-action 'none';"), 'network CSP includes form-action none')

	const doc = buildSandboxedSrcDoc('<button id="go">Click me</button>', {
		css: 'button { color: royalblue; }',
		js: 'document.getElementById("go").addEventListener("click", () => {});',
		title: 'Pricing Card',
	})

	assert.match(doc, /^<!DOCTYPE html>/, 'starts with DOCTYPE')
	assert.ok(
		doc.includes(
			'<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;; style-src &#39;unsafe-inline&#39;; script-src &#39;unsafe-inline&#39;; img-src data: blob:;" />',
		),
		'injects strict default CSP meta tag blocking external network/exfil, base-uri, and form-action',
	)
	assert.ok(doc.includes('<title>Pricing Card</title>'), 'sets document title')
	assert.ok(doc.includes('<style>\nbutton { color: royalblue; }\n</style>'), 'injects css inside <style>')
	assert.ok(doc.includes('<button id="go">Click me</button>'), 'includes body html')
	assert.ok(doc.includes('<script>\ndocument.getElementById("go")'), 'injects js inside <script>')

	const netDoc = buildSandboxedSrcDoc('<div>Live chart</div>', { allowNetwork: true })
	assert.ok(netDoc.includes('https:'), 'allowNetwork: true permits https: in CSP')
	assert.ok(netDoc.includes(MAKE_REAL_NETWORK_CSP.replaceAll("'", '&#39;')), 'injects network CSP meta tag')
}

// 3. </script> breakout neutralization / rejection, </style> breakout, and title escaping
{
	const scriptBreakouts = [
		'console.log(1)</script><img src=x onerror=alert(1)>',
		'const x = "</SCRIPT>";',
		'const y = "</script   >";',
		'const z = "</ScRiPt\n>";',
		'const w = "</script/foo>";',
	]
	for (const payload of scriptBreakouts) {
		assert.throws(
			() => buildSandboxedSrcDoc('<div>ok</div>', { js: payload }),
			/disallowed <\/script> breakout/i,
			`expected js breakout to be rejected: ${payload}`,
		)
	}

	assert.throws(
		() => buildSandboxedSrcDoc('<div></script><script>evil()</script></div>'),
		/disallowed <\/script> breakout/i,
		'expected html </script> breakout to be rejected',
	)

	// Disallowed <meta>, <base>, and <script> tags inside html
	for (const payload of [
		'<meta http-equiv="refresh" content="0;url=https://evil.example/exfil">',
		'<META charset="utf-8">',
		'<meta/>',
	]) {
		assert.throws(
			() => buildSandboxedSrcDoc(payload),
			/disallowed <meta> tag/i,
			`expected html <meta> tag to be rejected: ${payload}`,
		)
	}
	for (const payload of [
		'<base href="https://evil.example/">',
		'<BASE target="_top">',
		'<base/>',
	]) {
		assert.throws(
			() => buildSandboxedSrcDoc(payload),
			/disallowed <base> tag/i,
			`expected html <base> tag to be rejected: ${payload}`,
		)
	}
	for (const payload of [
		'<div><script>alert(1)',
		'<SCRIPT src="https://evil.example/x.js">',
		'<script/src=x>',
	]) {
		assert.throws(
			() => buildSandboxedSrcDoc(payload),
			/disallowed <script> tag/i,
			`expected html <script> tag to be rejected: ${payload}`,
		)
	}
	// Similar tag prefixes must not be falsely rejected
	const benignDoc = buildSandboxedSrcDoc('<metadata>ok</metadata><baseline>ok</baseline><scripture>ok</scripture>')
	assert.ok(benignDoc.includes('<metadata>ok</metadata>'), 'allows benign tag names sharing a prefix')

	assert.throws(
		() => buildSandboxedSrcDoc('<div>ok</div>', { css: 'body {} </STYLE><script>evil()</script>' }),
		/disallowed <\/style> breakout/i,
		'expected css </style> breakout to be rejected',
	)

	const escapedTitleDoc = buildSandboxedSrcDoc('<p>Hi</p>', {
		title: 'Card </title><script>alert(1)</script> & "test"',
	})
	assert.ok(
		escapedTitleDoc.includes('<title>Card &lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;test&quot;</title>'),
		'escapes HTML special characters in title',
	)
	assert.ok(!escapedTitleDoc.includes('</title><script>'), 'title cannot break out of <title>')

	assert.throws(() => buildSandboxedSrcDoc(null), TypeError)
	assert.throws(() => buildSandboxedSrcDoc('<div/>', { js: 123 }), TypeError)
	assert.throws(() => buildSandboxedSrcDoc('<div/>', { css: 123 }), TypeError)
}

// 4. Payload size limit (> 256 KB rejected, under 256 KB accepted, UTF-8 byte aware)
{
	const oversizedHtml = 'a'.repeat(MAKE_REAL_MAX_PAYLOAD_BYTES + 1)
	assert.throws(
		() => buildSandboxedSrcDoc(oversizedHtml),
		RangeError,
		'rejects html payload > 256 KB',
	)

	// Multi-byte UTF-8: 70,000 4-byte emoji = 280,000 bytes (> 262,144) even though .length is 140,000
	const multibyteHtml = '😀'.repeat(70000)
	assert.throws(
		() => buildSandboxedSrcDoc(multibyteHtml),
		RangeError,
		'counts UTF-8 bytes rather than UTF-16 code units',
	)

	// Assembled doc slightly exceeding 256 KB due to wrapper overhead must also reject
	const almostLimitHtml = 'x'.repeat(MAKE_REAL_MAX_PAYLOAD_BYTES - 10)
	assert.throws(
		() => buildSandboxedSrcDoc(almostLimitHtml),
		RangeError,
		'rejects assembled srcDoc exceeding 256 KB',
	)

	// Valid payload comfortably under 256 KB succeeds
	const okHtml = `<p>${'x'.repeat(MAKE_REAL_MAX_PAYLOAD_BYTES - 2048)}</p>`
	const okDoc = buildSandboxedSrcDoc(okHtml)
	assert.ok(new TextEncoder().encode(okDoc).byteLength <= MAKE_REAL_MAX_PAYLOAD_BYTES)
}

// 5. Relative annotation capture on top of frame bounds
{
	const frameBox = { id: 'frame-1', key: 'make-real:pricing', x: 100, y: 200, w: 400, h: 500 }

	const shapes = [
		// The frame itself must be excluded
		{ id: 'frame-1', key: 'make-real:pricing', type: 'frame', x: 100, y: 200, w: 400, h: 500 },
		// Sticky note near top-left (center at 150, 250 -> rx=0.125, ry=0.1)
		{ id: 'note-1', type: 'note', x: 120, y: 220, w: 60, h: 60, props: { text: 'Make header bolder', color: 'yellow' } },
		// Draw sketch near bottom-right (center at 450, 650 -> rx=0.875, ry=0.9)
		{ id: 'draw-1', type: 'draw', x: 420, y: 620, w: 60, h: 60, color: 'red' },
		// Sticky note overlapping left edge (center at 80, 450 -> rx clamped to 0, ry=0.5)
		{ id: 'sticky-edge', type: 'sticky', x: 50, y: 420, w: 60, h: 60, text: 'Add sidebar icon' },
		// Shape completely outside frame -> excluded
		{ id: 'note-outside', type: 'note', x: 600, y: 200, w: 80, h: 80, text: 'Ignore me' },
		// Unrelated frame shape -> excluded
		{ id: 'other-frame', type: 'frame', x: 110, y: 210, w: 100, h: 100 },
	]

	const threads = [
		// Open comment thread pinned on top of center (center at 300, 450 -> rx=0.5, ry=0.5)
		{
			id: 7,
			status: 'open',
			anchor: { box: { x: 290, y: 440, w: 20, h: 20 } },
			messages: [{ author: { kind: 'person', name: 'Alex' }, text: 'Align CTA button with price', t: '2026-01-01T00:00:00Z' }],
		},
		// Open thread pinned by frame key with no box -> defaults to center (0.5, 0.5)
		{
			id: 8,
			status: 'open',
			anchor: { shapes: ['make-real:pricing'] },
			messages: [{ author: { kind: 'person', name: 'Sam' }, text: 'Add monthly/annual toggle', t: '2026-01-01T00:01:00Z' }],
		},
		// Closed thread inside frame -> excluded
		{
			id: 9,
			status: 'closed',
			anchor: { box: { x: 200, y: 300, w: 20, h: 20 } },
			messages: [{ author: { kind: 'person', name: 'Alex' }, text: 'Already fixed', t: '2026-01-01T00:02:00Z' }],
		},
		// Open thread outside frame -> excluded
		{
			id: 10,
			status: 'open',
			anchor: { box: { x: 900, y: 900, w: 20, h: 20 } },
			messages: [{ author: { kind: 'person', name: 'Alex' }, text: 'Far away', t: '2026-01-01T00:03:00Z' }],
		},
	]

	const captured = collectFrameAnnotations(frameBox, shapes, threads)
	assert.equal(captured.length, 5, 'captures 3 overlapping shapes + 2 open threads')

	// Verify all rx/ry are normalized in [0..1]
	for (const ann of captured) {
		assert.ok(ann.rx >= 0 && ann.rx <= 1, `rx in [0..1] for ${ann.id}: ${ann.rx}`)
		assert.ok(ann.ry >= 0 && ann.ry <= 1, `ry in [0..1] for ${ann.id}: ${ann.ry}`)
	}

	// Deterministic top-to-bottom, left-to-right ordering
	assert.deepEqual(
		captured.map((a) => ({ id: a.id, kind: a.kind, rx: a.rx, ry: a.ry })),
		[
			{ id: 'note-1', kind: 'sticky', rx: 0.125, ry: 0.1 },
			{ id: 'sticky-edge', kind: 'sticky', rx: 0, ry: 0.5 },
			{ id: 'thread:7', kind: 'thread', rx: 0.5, ry: 0.5 },
			{ id: 'thread:8', kind: 'thread', rx: 0.5, ry: 0.5 },
			{ id: 'draw-1', kind: 'sketch', rx: 0.875, ry: 0.9 },
		],
	)

	assert.equal(captured[0].text, 'Make header bolder')
	assert.equal(captured[0].color, 'yellow')
	assert.equal(captured[0].region, 'top-left')
	assert.equal(captured[2].text, 'Alex: Align CTA button with price')
	assert.equal(captured[2].region, 'center')
	assert.equal(captured[4].region, 'bottom-right')

	// Invalid frameBox throws TypeError
	assert.throws(() => collectFrameAnnotations({ x: 0, y: 0, w: 0, h: 100 }), TypeError)
	assert.throws(() => collectFrameAnnotations(null), TypeError)
}

// 6. Iteration prompt generation
{
	const frameBox = { key: 'make-real:pricing', x: 0, y: 0, w: 400, h: 400 }
	const annotations = collectFrameAnnotations(
		frameBox,
		[{ id: 'n1', type: 'note', x: 80, y: 40, w: 40, h: 40, text: 'Increase contrast on CTA' }],
		[
			{
				id: 3,
				status: 'open',
				anchor: { box: { x: 280, y: 300, w: 40, h: 40 } },
				messages: [{ author: { kind: 'person', name: 'Pat' }, text: 'Add fine print here', t: '2026-01-01T00:00:00Z' }],
			},
		],
	)

	const packet = buildIterationPrompt({
		frameKey: 'make-real:pricing',
		title: 'Pricing Card',
		currentHtml: '<section><h1>Pro</h1><button>Buy</button></section>',
		annotations,
	})

	assert.equal(packet.kind, 'make-real-iteration')
	assert.equal(packet.frameKey, 'make-real:pricing')
	assert.equal(packet.title, 'Pricing Card')
	assert.equal(packet.annotationCount, 2)
	assert.equal(packet.annotations.length, 2)
	assert.match(packet.prompt, /make-real:pricing/)
	assert.match(packet.prompt, /Pricing Card/)
	assert.match(packet.prompt, /Increase contrast on CTA/)
	assert.match(packet.prompt, /\(0\.25, 0\.15\)/)
	assert.match(packet.prompt, /Pat: Add fine print here/)
	assert.match(packet.prompt, /\(0\.75, 0\.8\)/)
	assert.match(packet.prompt, /<section><h1>Pro<\/h1><button>Buy<\/button><\/section>/)

	// Deterministic across repeated calls
	const packet2 = buildIterationPrompt({
		frameKey: 'make-real:pricing',
		title: 'Pricing Card',
		currentHtml: '<section><h1>Pro</h1><button>Buy</button></section>',
		annotations,
	})
	assert.deepEqual(packet2, packet)

	// Validation
	assert.throws(() => buildIterationPrompt({ frameKey: '', currentHtml: '<div/>' }), TypeError)
	assert.throws(() => buildIterationPrompt({ frameKey: 'k', currentHtml: null }), TypeError)
}

// 7. Static wiring checks on app/MakeRealFrame.tsx
{
	const src = readFileSync(new URL('../app/MakeRealFrame.tsx', import.meta.url), 'utf8')
	assert.match(src, /@lyra-forge\/leyline\/ui\/button/, 'MakeRealFrame.tsx uses Leyline Button primitive')
	assert.match(src, /MAKE_REAL_SANDBOX/, 'MakeRealFrame.tsx applies MAKE_REAL_SANDBOX')
	assert.match(src, /sandbox=\{MAKE_REAL_SANDBOX\}/, 'iframe uses sandbox={MAKE_REAL_SANDBOX}')
	assert.match(src, /srcDoc=\{compiled\.srcDoc\}/, 'iframe renders sandboxed srcDoc')
	assert.match(src, /Annotate on top/, 'exposes Annotate on top toggle')
	assert.match(src, /Interact/, 'exposes Interact toggle')
	assert.match(src, /pointer-events-none/, 'disables iframe pointer-events when annotating on top')
	assert.match(src, /pointer-events-auto/, 'enables iframe pointer-events when interacting')
	assert.match(src, /Iterate with annotations/, 'exposes Iterate with annotations action')
	assert.doesNotMatch(src, /allow-same-origin/, 'MakeRealFrame.tsx must never reference allow-same-origin')
	assert.doesNotMatch(src, /allow-top-navigation/, 'MakeRealFrame.tsx must never reference allow-top-navigation')
}

console.log('ok  make-real sandboxed srcDoc, CSP injection, breakout rejection, payload limit, annotations, and iteration prompt')
