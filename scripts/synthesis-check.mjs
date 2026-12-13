// Deterministic regression tests for lib/synthesis.mjs and routines/synthesize.js.
//   node scripts/synthesis-check.mjs
import assert from 'node:assert/strict'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { boxesOverlap } from '../lib/spatial-browse.mjs'
import {
	buildSpecCardPlacement,
	escapeHtml,
	extractStickyCluster,
	synthesizeDaymarkPlan,
	synthesizeHtmlSpec,
} from '../lib/synthesis.mjs'
import { createRoutines } from '../server/routines.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// 1. Cluster extraction: spatial clustering, frame themes, empty/duplicate deduplication, provenance
{
	const shapes = [
		{ id: 'f1', key: 'frame:auth', kind: 'frame', text: 'Auth Redesign', x: 0, y: 0, w: 460, h: 300 },
		{ id: 's1', key: 'sticky:1', kind: 'note', frame: 'f1', x: 20, y: 40, w: 180, h: 100, color: 'yellow', text: 'Simplify OAuth callback flow' },
		{ id: 's2', key: 'sticky:2', kind: 'note', frame: 'f1', x: 220, y: 40, w: 180, h: 100, color: 'yellow', text: 'Should we keep magic links?' },
		// Duplicate text (different case/spacing) — should deduplicate while keeping key in provenance.
		{ id: 's3', key: 'sticky:3', kind: 'note', frame: 'f1', x: 20, y: 160, w: 180, h: 100, color: 'yellow', text: '  simplify oauth   callback flow ' },
		// Empty / whitespace-only sticky — should be dropped.
		{ id: 's4', key: 'sticky:empty', kind: 'note', frame: 'f1', x: 220, y: 160, w: 180, h: 100, color: 'yellow', text: '   \n\t  ' },
		// Distant unthemed spatial cluster (far to the right).
		{ id: 's5', key: 'sticky:5', kind: 'note', x: 900, y: 60, w: 180, h: 100, color: 'blue', text: 'Add keyboard shortcut cheatsheet' },
		{ id: 's6', key: 'sticky:6', kind: 'note', x: 920, y: 190, w: 180, h: 100, color: 'blue', text: 'Q: Which shortcut opens search?' },
		// Arrow and unselected sticky — must be excluded.
		{ id: 'a1', key: 'edge:1', kind: 'arrow', x: 100, y: 100, w: 50, h: 50, text: 'ignored arrow' },
		{ id: 's7', key: 'sticky:unselected', kind: 'note', x: 900, y: 400, w: 180, h: 100, text: 'Not selected' },
	]

	const selected = ['sticky:1', 'sticky:2', 'sticky:3', 'sticky:empty', 'sticky:5', 'sticky:6', 'edge:1']
	const cluster = extractStickyCluster(shapes, selected, { canvas: 'sprint-42' })

	assert.equal(cluster.canvas, 'sprint-42')
	assert.equal(cluster.provenance.canvas, 'sprint-42')
	assert.equal(cluster.provenance.source, 'toucan:canvas:sprint-42')
	assert.equal(cluster.provenance.droppedEmpty, 1)
	assert.equal(cluster.provenance.deduplicatedCount, 1)
	assert.deepEqual(cluster.provenance.shapeKeys, ['sticky:1', 'sticky:2', 'sticky:5', 'sticky:3', 'sticky:6'])
	assert.equal(cluster.groups.length, 2)
	assert.equal(cluster.groups[0].theme, 'Auth Redesign')
	assert.equal(cluster.groups[0].items.length, 2)
	assert.deepEqual(cluster.groups[0].items[0].keys, ['sticky:1', 'sticky:3'])
	assert.equal(cluster.groups[1].items.length, 2)
	assert.equal(cluster.openQuestions.length, 2)
	assert.deepEqual(cluster.openQuestions.map((q) => q.key), ['sticky:2', 'sticky:6'])
	assert.deepEqual(cluster.bounds, { x: 20, y: 40, w: 1080, h: 250 })

	// Deterministic across reversed input order.
	const reversed = extractStickyCluster([...shapes].reverse(), selected, { canvas: 'sprint-42' })
	assert.deepEqual(reversed, cluster)
	console.log('ok  extractStickyCluster: themes, spatial proximity, deduplication, provenance, determinism')
}

// 2. Daymark plan synthesis: dry-run/plan-first, structured records and argv commands
{
	const cluster = extractStickyCluster(
		[
			{ key: 'n1', kind: 'note', theme: 'Onboarding', x: 0, y: 0, w: 160, h: 100, text: 'Streamline first-run checklist' },
			{ key: 'n2', kind: 'note', theme: 'Onboarding', x: 180, y: 0, w: 160, h: 100, text: 'Trim welcome modal to 2 steps' },
			{ key: 'n3', kind: 'note', theme: 'Perf', x: 700, y: 0, w: 160, h: 100, text: 'Lazy-load heavy export panel' },
		],
		['n1', 'n2', 'n3'],
		{ canvas: 'roadmap-q3' },
	)

	const plan = synthesizeDaymarkPlan(cluster, { canvas: 'roadmap-q3', project: 'toucan' })
	assert.equal(plan.kind, 'daymark-plan')
	assert.equal(plan.dryRun, true, 'must default to dry-run plan-first')
	assert.equal(plan.mode, 'propose')
	assert.equal(plan.source, 'toucan:canvas:roadmap-q3')
	assert.equal(plan.project, 'toucan')
	assert.equal(plan.records.length, 2)

	const first = plan.records[0]
	assert.equal(first.source, 'toucan:canvas:roadmap-q3')
	assert.equal(first.project, 'toucan')
	assert.match(first.title, /Onboarding: Streamline first-run checklist/)
	assert.match(first.note, /Trim welcome modal to 2 steps/)
	assert.match(first.note, /toucan:canvas:roadmap-q3/)
	assert.deepEqual(first.command.slice(0, 5), ['daymark', 'propose', first.title, '--project', 'toucan'])
	assert.ok(first.command.includes('--source'))
	assert.ok(first.command.includes('toucan:canvas:roadmap-q3'))
	assert.ok(first.command.includes('--note'))

	// Explicit mode='add' and granularity='item'.
	const itemPlan = synthesizeDaymarkPlan(cluster, { canvas: 'roadmap-q3', project: 'toucan', mode: 'add', granularity: 'item' })
	assert.equal(itemPlan.dryRun, true)
	assert.equal(itemPlan.mode, 'add')
	assert.equal(itemPlan.records.length, 3)
	assert.equal(itemPlan.records[0].command[0], 'daymark')
	assert.equal(itemPlan.records[0].command[1], 'add')

	assert.throws(() => synthesizeDaymarkPlan(cluster, { mode: 'rm -rf /' }), TypeError)
	console.log('ok  synthesizeDaymarkPlan: dry-run default, structured records, safe argv commands')
}

// 3. HTML spec rendering & strict XSS escaping
{
	const xssPayload = '<script>alert("xss")</script><img src=x onerror=alert(1)>'
	const cluster = extractStickyCluster(
		[
			{ key: 's"1<bad>', kind: 'note', theme: 'Security <script>evil()</script>', x: 0, y: 0, w: 180, h: 100, text: `Fix ${xssPayload}` },
			{ key: 's2', kind: 'note', theme: 'Security <script>evil()</script>', x: 200, y: 0, w: 180, h: 100, text: `Can <script>run()</script> happen?` },
		],
		null,
		{ canvas: 'board<script>x</script>' },
	)

	const html = synthesizeHtmlSpec(cluster, { canvas: 'board<script>x</script>', title: 'Spec <script>boom()</script> & "Quotes"' })
	assert.ok(html.startsWith('<!doctype html>'), 'must start with <!doctype html>')
	assert.ok(!html.includes('<script>'), 'raw <script> must be completely neutralized')
	assert.ok(!html.includes('<img src=x'), 'raw <img> injection must be completely neutralized')
	assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'), 'escaped script payload present as text')
	assert.ok(html.includes('&lt;script&gt;boom()&lt;/script&gt; &amp; &quot;Quotes&quot;'), 'title strictly escaped')
	assert.ok(html.includes('id="clusters"'), 'contains clusters section')
	assert.ok(html.includes('id="open-questions"'), 'contains open questions section')
	assert.ok(html.includes('id="provenance"'), 'contains provenance footer')
	assert.ok(html.includes('toucan:canvas:board&lt;script&gt;x&lt;/script&gt;'), 'provenance source escaped')
	assert.equal(escapeHtml(`a & b < c > d "e" 'f'`), 'a &amp; b &lt; c &gt; d &quot;e&quot; &#39;f&#39;')
	console.log('ok  synthesizeHtmlSpec: self-contained HTML, open questions, provenance, strict XSS escaping')
}

// 4. Companion spec card placement beside sticky cluster via placeBesideView
{
	const clusterBounds = { x: 40, y: 60, w: 420, h: 260 }
	const existing = [
		clusterBounds,
		// Occupy the primary right-hand slot so placement must shift down cleanly.
		{ x: 524, y: 60, w: 360, h: 240 },
	]
	const card = buildSpecCardPlacement(clusterBounds, existing, { canvas: 'sprint-42', title: 'Auth Spec' })
	assert.equal(card.kind, 'synthesis-spec-card')
	assert.equal(card.x, 524)
	assert.equal(card.y, 364)
	assert.equal(card.w, 360)
	assert.equal(card.h, 240)
	assert.deepEqual(card.box, { x: 524, y: 364, w: 360, h: 240 })
	for (const obstacle of existing) {
		assert.equal(boxesOverlap(card, obstacle), false, 'spec card must not overlap cluster or existing boxes')
	}
	console.log('ok  buildSpecCardPlacement: non-overlapping beside-cluster placement via placeBesideView')
}

// 5. Routine contract compliance and execution (routines/synthesize.js)
{
	const routines = createRoutines({ shipped: join(ROOT, 'routines'), data: join(ROOT, '.nonexistent-routines-dir') })
	const synth = routines.get('synthesize')
	assert.ok(synth, 'routines/synthesize.js is discovered as shipped routine "synthesize"')
	assert.equal(synth.source, 'shipped')
	assert.equal(synth.kind, 'content')
	assert.ok(synth.title !== synth.name && synth.description && synth.when && synth.args, 'routine header has title, description, kind, when, args')
	assert.deepEqual(synth.engines, ['tldraw', 'excalidraw'])

	const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
	const runRoutine = async (args, mockToucan) => {
		const fn = new AsyncFunction('editor', 'tl', 'toucan', routines.program(synth, args))
		return fn({}, {}, mockToucan)
	}

	const mockItems = [
		{ id: 'f1', key: 'frame:ux', kind: 'frame', x: 0, y: 0, w: 420, h: 240, text: 'UX Polish', color: 'grey', meta: {} },
		{ id: 'n1', key: 'n1', kind: 'note', frame: 'f1', x: 20, y: 40, w: 160, h: 100, text: 'Shorten onboarding <script>alert(1)</script>', color: 'yellow', meta: {} },
		{ id: 'n2', key: 'n2', kind: 'note', frame: 'f1', x: 200, y: 40, w: 160, h: 100, text: 'Do we need a dark mode toggle?', color: 'yellow', meta: {} },
		{ id: 'n3', key: 'n3', kind: 'note', frame: 'f1', x: 20, y: 150, w: 160, h: 100, text: '   ', color: 'yellow', meta: {} },
		{ id: 'blocker', key: 'blocker', kind: 'box', x: 424, y: 40, w: 200, h: 180, text: 'Existing card', color: 'grey', meta: {} },
	]
	const appliedGraphs = []
	const mockToucan = {
		canvas: 'demo-board',
		scene: {
			items: () => mockItems,
			planSkipped: () => 0,
		},
		selection: () => ({ here: [{ key: 'n1' }, { key: 'n2' }, { key: 'n3' }] }),
		applyGraph: async (g) => {
			appliedGraphs.push(g)
		},
	}

	// Daymark target (default): dry-run, no canvas mutation.
	const dmRes = await runRoutine({ project: 'toucan' }, mockToucan)
	assert.equal(dmRes.target, 'daymark')
	assert.equal(dmRes.dryRun, true)
	assert.equal(dmRes.changed, 0)
	assert.equal(appliedGraphs.length, 0)
	assert.equal(dmRes.plan.source, 'toucan:canvas:demo-board')
	assert.equal(dmRes.plan.records.length, 1)
	assert.deepEqual(dmRes.plan.records[0].command.slice(0, 2), ['daymark', 'propose'])

	// HTML target: strictly escaped spec + non-overlapping companion card placed beside cluster.
	const htmlRes = await runRoutine({ target: 'html', title: 'UX Spec' }, mockToucan)
	assert.equal(htmlRes.target, 'html')
	assert.equal(htmlRes.changed, 1)
	assert.ok(htmlRes.html.startsWith('<!doctype html>'))
	assert.ok(!htmlRes.html.includes('<script>'), 'routine HTML output neutralizes <script>')
	assert.equal(appliedGraphs.length, 1)
	const placedCard = appliedGraphs[0].nodes[0]
	assert.equal(placedCard.meta.kind, 'synthesis-spec-card')
	for (const item of mockItems) {
		assert.equal(boxesOverlap(placedCard.box, item), false, `routine spec card must not overlap ${item.key}`)
	}

	// Empty selection returns cleanly without throwing or mutating.
	const emptyRes = await runRoutine({}, { ...mockToucan, selection: () => ({ here: [] }) })
	assert.equal(emptyRes.changed, 0)
	console.log('ok  routines/synthesize.js: contract compliance, Daymark dry-run, HTML XSS safety, beside placement')
}
