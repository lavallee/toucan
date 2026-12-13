// Regression check for off-thread ELK worker execution and bounded LRU layout geometry cache.
// Does NOT call process.exit(): exiting cleanly on its own verifies the worker is unref'd when idle.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { clearElkCache, getElk, getElkCacheStats, getElkMode, hashElkGraph } from '../lib/elk.mjs'
import { createWorkerElk } from '../lib/elk-worker.mjs'
import { layOut } from '../lib/layouts.mjs'

function makeCompoundGraph(groups = 4, perGroup = 10, seed = '') {
	const children = []
	const edges = []
	let eid = 0
	for (let g = 0; g < groups; g++) {
		const gc = []
		for (let i = 0; i < perGroup; i++) {
			gc.push({ id: `${seed}n_${g}_${i}`, width: 200, height: 80 })
			if (i > 0) edges.push({ id: `e${eid++}`, sources: [`${seed}n_${g}_${i - 1}`], targets: [`${seed}n_${g}_${i}`] })
			if (i > 1) edges.push({ id: `e${eid++}`, sources: [`${seed}n_${g}_${i - 2}`], targets: [`${seed}n_${g}_${i}`] })
		}
		children.push({
			id: `${seed}g_${g}`,
			layoutOptions: { 'elk.padding': '[top=60,left=30,bottom=30,right=30]' },
			children: gc,
		})
		if (g > 0) edges.push({ id: `e${eid++}`, sources: [`${seed}n_${g - 1}_${perGroup - 1}`], targets: [`${seed}n_${g}_0`] })
	}
	return {
		id: 'root',
		layoutOptions: {
			'elk.algorithm': 'layered',
			'elk.direction': 'DOWN',
			'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
			'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
		},
		children,
		edges,
	}
}

// 1. Off-thread Node worker execution keeps the main event loop responsive.
clearElkCache()
assert.deepEqual(
	{ hits: getElkCacheStats().hits, misses: getElkCacheStats().misses, size: getElkCacheStats().size },
	{ hits: 0, misses: 0, size: 0 },
	'clearElkCache resets stats',
)

const elk = await getElk()
assert.equal(getElkMode(), 'worker', 'Node.js uses off-thread ELK worker')

const graphA = makeCompoundGraph(4, 10)
let ticks = 0
const timer = setInterval(() => {
	ticks++
}, 1)
const tCold0 = performance.now()
const coldResult = await elk.layout(graphA)
const coldMs = performance.now() - tCold0
clearInterval(timer)

assert.ok(coldResult.children?.length === 4, 'cold worker layout returned all groups')
assert.ok(ticks >= 5, `expected main event loop to stay responsive during worker layout (got ${ticks} ticks in ${coldMs.toFixed(1)} ms)`)
assert.equal(getElkCacheStats().misses, 1, 'cold layout records 1 miss')
assert.equal(getElkCacheStats().hits, 0, 'cold layout records 0 hits')
assert.equal(getElkCacheStats().size, 1, 'cache holds 1 entry')
console.log(`ok  elk-worker: cold layout off-thread in ${coldMs.toFixed(1)} ms (${ticks} event-loop ticks)`)

// 2. Cache hit returns identical geometry in <1 ms, and is key-order invariant & mutation-safe.
const hitSamples = []
let cachedResult
for (let i = 0; i < 5; i++) {
	const t0 = performance.now()
	cachedResult = await elk.layout(graphA)
	hitSamples.push(performance.now() - t0)
}
hitSamples.sort((a, b) => a - b)
const medianHitMs = hitSamples[Math.floor(hitSamples.length / 2)]
assert.deepEqual(cachedResult, coldResult, 'cached layout geometry matches cold layout exactly')
assert.ok(medianHitMs < 1, `expected cached hit < 1 ms (got median ${medianHitMs.toFixed(3)} ms)`)
assert.equal(getElkCacheStats().hits, 5, 'cache hits incremented')
assert.equal(getElkCacheStats().misses, 1, 'cache misses unchanged on hits')

// Key-order invariance: reordered layoutOptions keys produce the same hash & hit the cache.
const reorderedA = {
	...graphA,
	layoutOptions: {
		'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
		'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
		'elk.direction': 'DOWN',
		'elk.algorithm': 'layered',
	},
}
assert.equal(hashElkGraph(reorderedA), hashElkGraph(graphA), 'canonical hash ignores object key order')
const reorderedResult = await elk.layout(reorderedA)
assert.deepEqual(reorderedResult, coldResult, 'reordered-key graph hits cache with identical geometry')
assert.equal(getElkCacheStats().hits, 6, 'reordered-key graph counted as cache hit')

// Mutation safety: mutating returned geometry must not corrupt cached entry.
cachedResult.children[0].x = -99999
const freshCached = await elk.layout(graphA)
assert.equal(freshCached.children[0].x, coldResult.children[0].x, 'cache returns isolated clone')
console.log(`ok  elk-cache: hit in ${medianHitMs.toFixed(3)} ms median (hits=${getElkCacheStats().hits}, misses=${getElkCacheStats().misses})`)

// 3. Cache invalidates when node size, edge, node list, or layout options change.
const resized = structuredClone(graphA)
resized.children[0].children[0].width = 320
const resizedResult = await elk.layout(resized)
assert.equal(getElkCacheStats().misses, 2, 'node size change invalidates cache')
assert.equal(resizedResult.children[0].children[0].width, 320, 'resized node width reflected')

const extraEdge = structuredClone(graphA)
extraEdge.edges.push({ id: 'e_extra', sources: ['n_0_0'], targets: ['n_3_9'] })
await elk.layout(extraEdge)
assert.equal(getElkCacheStats().misses, 3, 'edge change invalidates cache')

const extraNode = structuredClone(graphA)
extraNode.children[0].children.push({ id: 'n_extra', width: 180, height: 60 })
await elk.layout(extraNode)
assert.equal(getElkCacheStats().misses, 4, 'node addition invalidates cache')

const rightDir = structuredClone(graphA)
rightDir.layoutOptions['elk.direction'] = 'RIGHT'
await elk.layout(rightDir)
assert.equal(getElkCacheStats().misses, 5, 'layout option change invalidates cache')
console.log('ok  elk-cache: invalidates on node size, edge, node, and option changes')

// 4. Unchanged subgraph pieces hit cache when re-laying out a multi-cluster flow.
clearElkCache()
const makeMultiClusterFlow = (cExtra = false) => ({
	kind: 'flow',
	groups: [
		{ id: 'ga', label: 'Cluster A' },
		{ id: 'gb', label: 'Cluster B' },
		{ id: 'gc', label: 'Cluster C' },
	],
	nodes: [
		{ id: 'a1', text: 'Ingest', group: 'ga' },
		{ id: 'a2', text: 'Validate', group: 'ga' },
		{ id: 'b1', text: 'Plan', group: 'gb' },
		{ id: 'b2', text: 'Execute', group: 'gb' },
		{ id: 'c1', text: 'Archive', group: 'gc' },
		{ id: 'c2', text: 'Index', group: 'gc' },
		...(cExtra ? [{ id: 'c3', text: 'Notify', group: 'gc' }] : []),
	],
	edges: [
		{ from: 'a1', to: 'a2' },
		{ from: 'b1', to: 'b2' },
		{ from: 'c1', to: 'c2' },
		...(cExtra ? [{ from: 'c2', to: 'c3' }] : []),
	],
})

const flow1 = await layOut(makeMultiClusterFlow(false))
assert.equal(getElkCacheStats().misses, 3, 'initial 3-cluster flow produces 3 ELK misses')
assert.equal(getElkCacheStats().hits, 0, 'initial 3-cluster flow produces 0 hits')

const flow2 = await layOut(makeMultiClusterFlow(true))
assert.equal(getElkCacheStats().hits, 2, 'unchanged clusters A and B hit cache')
assert.equal(getElkCacheStats().misses, 4, 'only modified cluster C re-ran ELK')

const boxOf = (tg, key) => tg.nodes.find((n) => n.key === key)?.box
assert.deepEqual(boxOf(flow2, 'a1'), boxOf(flow1, 'a1'), 'unchanged cluster A box preserved')
assert.deepEqual(boxOf(flow2, 'b1'), boxOf(flow1, 'b1'), 'unchanged cluster B box preserved')
console.log('ok  elk-cache: unchanged subgraphs reused on partial multi-cluster edit (2/3 hits)')

// 5. Clear helper resets cache cleanly.
clearElkCache()
assert.equal(getElkCacheStats().size, 0, 'clearElkCache empties cache')
assert.equal(getElkCacheStats().hits, 0, 'clearElkCache zeroes hits')
assert.equal(getElkCacheStats().misses, 0, 'clearElkCache zeroes misses')

// 6. Stale worker exit after terminate() does not reject a newly spawned worker's in-flight layout.
{
	const isolated = createWorkerElk()
	const tinyGraph = {
		id: 'root',
		layoutOptions: { 'elk.algorithm': 'layered' },
		children: [
			{ id: 'a', width: 80, height: 40 },
			{ id: 'b', width: 80, height: 40 },
		],
		edges: [{ id: 'e1', sources: ['a'], targets: ['b'] }],
	}
	await isolated.layout(tinyGraph)
	// Terminate worker 1 (its 'exit' event fires asynchronously) and immediately enqueue on worker 2.
	const terminating = isolated.terminate()
	const nextResult = await isolated.layout(tinyGraph)
	await terminating
	assert.equal(nextResult.children?.length, 2, 'new worker layout survived stale worker exit')
	await isolated.terminate()
	console.log('ok  elk-worker: stale worker exit after terminate() does not reject new worker layout')
}
console.log('ok  elk-worker: all checks passed (exiting cleanly with unref worker)')
