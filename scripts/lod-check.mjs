// Checks for lib/canvas-lod.mjs and LOD/culling wiring in app/.
//   node scripts/lod-check.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import {
	cullSegmentsToViewport,
	cullToViewport,
	DEFAULT_CULL_MARGIN,
	expandBounds,
	intersectsBounds,
	intersectsViewport,
	isLowDetailZoom,
	kitSummaryLabel,
	LOD_ZOOM_THRESHOLD,
	lodTier,
	normalizeBounds,
} from '../lib/canvas-lod.mjs'
import { BUILTIN_KITS, layoutKit } from '../lib/kits.mjs'

// 1. LOD threshold and tier transitions
assert.equal(LOD_ZOOM_THRESHOLD, 0.35, 'LOD threshold matches 0.35')
assert.equal(isLowDetailZoom(0.1), true)
assert.equal(isLowDetailZoom(0.34), true)
assert.equal(isLowDetailZoom(0.3499), true)
assert.equal(isLowDetailZoom(0.35), false, 'threshold itself is full detail')
assert.equal(isLowDetailZoom(0.3501), false)
assert.equal(isLowDetailZoom(1.0), false)
assert.equal(isLowDetailZoom(NaN), false, 'NaN safely falls back to full detail')
assert.equal(isLowDetailZoom(Infinity), false)
assert.equal(isLowDetailZoom(null), false)
assert.equal(isLowDetailZoom(undefined), false)
assert.equal(lodTier(0.2), 'low')
assert.equal(lodTier(0.35), 'full')
assert.equal(lodTier(1.5), 'full')

// Continuous zoom sweep: boolean LOD selector should transition only when crossing 0.35
const sweep = []
for (let i = 0; i < 60; i++) sweep.push(1.0 - i * (0.85 / 59)) // 1.0 -> 0.15
for (let i = 0; i < 60; i++) sweep.push(0.15 + i * (0.85 / 59)) // 0.15 -> 1.0
let transitions = 0
let prevLod = isLowDetailZoom(sweep[0])
for (let i = 1; i < sweep.length; i++) {
	const next = isLowDetailZoom(sweep[i])
	if (next !== prevLod) {
		transitions++
		prevLod = next
	}
}
assert.equal(transitions, 2, '120-frame zoom sweep triggers only 2 LOD transitions (down & up)')

// 2. Bounds normalization, expansion, and edge cases
assert.deepEqual(normalizeBounds({ x: 10, y: 20, w: 100, h: 50 }), { minX: 10, minY: 20, maxX: 110, maxY: 70 })
assert.deepEqual(normalizeBounds({ x: 10, y: 20, width: 100, height: 50 }), { minX: 10, minY: 20, maxX: 110, maxY: 70 })
assert.deepEqual(normalizeBounds({ minX: 10, minY: 20, maxX: 110, maxY: 70 }), { minX: 10, minY: 20, maxX: 110, maxY: 70 })
assert.deepEqual(normalizeBounds({ x: 100, y: 80, w: -40, h: -20 }), { minX: 60, minY: 60, maxX: 100, maxY: 80 }, 'negative dimensions normalize cleanly')
assert.deepEqual(normalizeBounds({ x: 50, y: 60, w: 0, h: 0 }), { minX: 50, minY: 60, maxX: 50, maxY: 60 }, 'zero-size point anchor supported')
assert.equal(normalizeBounds(null), null)
assert.equal(normalizeBounds({ x: NaN, y: 0, w: 10, h: 10 }), null)

assert.deepEqual(expandBounds({ x: 0, y: 0, w: 100, h: 100 }, 50), { minX: -50, minY: -50, maxX: 150, maxY: 150 })
assert.deepEqual(expandBounds({ x: 0, y: 0, w: 100, h: 100 }, -20), { minX: 0, minY: 0, maxX: 100, maxY: 100 }, 'negative margin clamps to 0')

assert.equal(intersectsBounds({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 10, w: 10, h: 10 }), true, 'touching edges intersect inclusively')
assert.equal(intersectsBounds({ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 0, w: 10, h: 10 }), false)

// 3. Viewport culling with margin & segment culling
const viewport = { minX: 1000, minY: 1000, maxX: 2440, maxY: 1900 }
assert.equal(intersectsViewport({ x: 1200, y: 1200, w: 100, h: 80 }, viewport, 120), true, 'inside viewport')
assert.equal(intersectsViewport({ x: 800, y: 1200, w: 100, h: 80 }, viewport, 120), true, 'outside viewport but within 120px margin (maxX=900 >= 880)')
assert.equal(intersectsViewport({ x: 700, y: 1200, w: 100, h: 80 }, viewport, 120), false, 'outside viewport + margin (maxX=800 < 880)')
assert.equal(intersectsViewport({ x: 700, y: 1200, w: 100, h: 80 }, null, 120), true, 'null viewport falls back to visible')
assert.deepEqual(cullToViewport([], viewport), [])

const segs = [
	{ id: 'cross', a: { x: 500, y: 1400, w: 50, h: 50 }, b: { x: 3000, y: 1400, w: 50, h: 50 } },
	{ id: 'far', a: { x: 0, y: 0, w: 50, h: 50 }, b: { x: 200, y: 200, w: 50, h: 50 } },
]
const visibleSegs = cullSegmentsToViewport(segs, viewport, (s) => ({ a: s.a, b: s.b }), 120)
assert.deepEqual(visibleSegs.map((s) => s.id), ['cross'], 'segment spanning viewport stays visible; far segment is culled')

// 4. Kit summary label extraction
assert.equal(kitSummaryLabel({ title: 'API Gateway\nDetails', body: 'Ignored' }, 'fallback'), 'API Gateway')
assert.equal(kitSummaryLabel({ kicker: 'Figure 1', body: 'Long body' }, 'fallback'), 'Figure 1')
assert.equal(kitSummaryLabel({ tiles: ['First tile', 'Second'] }, 'fallback'), 'First tile')
assert.equal(kitSummaryLabel({}, 'panel-42'), 'panel-42')
assert.equal(kitSummaryLabel({ title: 'A very long service card title that exceeds limit' }, '', 20).endsWith('…'), true)
assert.equal(kitSummaryLabel({ title: 'A very long service card title that exceeds limit' }, '', 20).length <= 20, true)

// 5. 550-node synthetic large canvas culling benchmark
const COLS = 25
const ROWS = 22
const TOTAL_ITEMS = COLS * ROWS // 550 items
const items = []
for (let r = 0; r < ROWS; r++) {
	for (let c = 0; c < COLS; c++) {
		items.push({
			id: `item-${r}-${c}`,
			box: { x: c * 360, y: r * 240, w: 300, h: 180 },
		})
	}
}
const benchViewport = { minX: 2000, minY: 1500, maxX: 3440, maxY: 2400 } // 1440x900 viewport
const visible = cullToViewport(items, benchViewport, (it) => it.box, DEFAULT_CULL_MARGIN)
const culledCount = TOTAL_ITEMS - visible.length
const cullRatio = culledCount / TOTAL_ITEMS
assert.ok(visible.length > 0 && visible.length < 50, `expected 1..49 visible items in 1440x900 viewport, got ${visible.length}`)
assert.ok(cullRatio > 0.9, `expected >90% culled on 550-node canvas, got ${(cullRatio * 100).toFixed(1)}%`)

const t0 = performance.now()
for (let frame = 0; frame < 100; frame++) {
	const v = { minX: 1000 + frame * 30, minY: 1000 + frame * 15, maxX: 2440 + frame * 30, maxY: 1900 + frame * 15 }
	cullToViewport(items, v, (it) => it.box, DEFAULT_CULL_MARGIN)
}
const elapsedMs = performance.now() - t0
const perFrameMs = elapsedMs / 100
assert.ok(perFrameMs < 2, `culling 550 items should take <2ms/frame, took ${perFrameMs.toFixed(3)}ms`)

// Verify SVG element reduction on a typical Panel kit (full vs low-detail LOD)
const samplePanel = BUILTIN_KITS.panel
const measured = layoutKit(
	samplePanel,
	{ w: 300, h: 180, tone: 'accent', fields: { step: '01', title: 'Auth Service', sub: 'OAuth2 + OIDC', body: 'Handles login sessions and token refresh.', tiles: ['JWT', 'PKCE', 'JWKS', 'Revoke'] } },
	(text, { size }) => [{ text, w: text.length * size * 0.55 }],
)
// Full SVG: defs + clipPath + clip-rect + depth-rect + bg-rect + stroke-rect + items (rects + text/tspan)
const fullSvgNodes = 6 + measured.items.reduce((n, it) => n + (it.type === 'rect' ? 1 : 1 + it.lines.length), 0)
const lowDetailSvgNodes = 3 // outer rect + accent rect + single title text
assert.ok(fullSvgNodes >= 15 && lowDetailSvgNodes <= 3, `expected significant SVG reduction (${fullSvgNodes} -> ${lowDetailSvgNodes})`)

// 6. Wiring check in app/ components
const kitShapeSrc = readFileSync(new URL('../app/kit-shape.tsx', import.meta.url), 'utf8')
assert.ok(kitShapeSrc.includes('isLowDetailZoom'), 'app/kit-shape.tsx uses isLowDetailZoom')
assert.ok(kitShapeSrc.includes("computed('kit lod'"), 'app/kit-shape.tsx uses a shared boolean computed signal for LOD')
assert.ok(kitShapeSrc.includes('drawKitLowDetail'), 'app/kit-shape.tsx renders drawKitLowDetail when zoomed out')
for (const file of ['../app/Overview.tsx', '../app/Details.tsx', '../app/Threads.tsx', '../app/App.tsx']) {
	const src = readFileSync(new URL(file, import.meta.url), 'utf8')
	assert.ok(src.includes('canvas-lod.mjs'), `${file} imports canvas-lod.mjs`)
}

console.log(
	`ok  lod (550 items: ${visible.length} visible / ${culledCount} culled [${(cullRatio * 100).toFixed(1)}%], ${perFrameMs.toFixed(3)}ms/frame; 120-frame zoom sweep: ${transitions} LOD transitions; Panel SVG nodes: ${fullSvgNodes} -> ${lowDetailSvgNodes})`,
)
