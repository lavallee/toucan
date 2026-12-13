// Lazy loader for elkjs (~2.5 MB): only fetched when a layout actually runs.
// In Node.js, offloads layout to a worker_threads worker (lib/elk-worker.mjs) so the main
// event loop stays responsive. In browsers (or if worker init fails), falls back to in-process ELK.
// Caches layout results in a bounded LRU cache keyed by deterministic content hash of the input graph.

const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node) && typeof window === 'undefined'

const MAX_CACHE_SIZE = 128
const layoutCache = new Map()
let cacheHits = 0
let cacheMisses = 0

function canonicalize(value) {
	if (value === null || typeof value !== 'object') return JSON.stringify(value)
	if (Array.isArray(value)) {
		let out = '['
		for (let i = 0; i < value.length; i++) {
			if (i > 0) out += ','
			out += value[i] === undefined ? 'null' : canonicalize(value[i])
		}
		return out + ']'
	}
	const keys = Object.keys(value).sort()
	let out = '{'
	let first = true
	for (const k of keys) {
		const v = value[k]
		if (v === undefined) continue
		if (!first) out += ','
		first = false
		out += JSON.stringify(k) + ':' + canonicalize(v)
	}
	return out + '}'
}

// Fast, deterministic 128-bit content hash (cyrb128), browser- and Node-safe.
function hashString(str) {
	let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
	for (let i = 0; i < str.length; i++) {
		const k = str.charCodeAt(i)
		h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
		h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
		h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
		h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
	}
	h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
	h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
	h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
	h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
	h1 ^= h2 ^ h3 ^ h4
	h2 ^= h1
	h3 ^= h1
	h4 ^= h1
	return `${str.length}:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}${(h3 >>> 0).toString(16).padStart(8, '0')}${(h4 >>> 0).toString(16).padStart(8, '0')}`
}

export function hashElkGraph(graph, options) {
	const canonical = options === undefined ? canonicalize(graph) : `${canonicalize(graph)}|${canonicalize(options)}`
	return hashString(canonical)
}

function clonePlain(value) {
	if (value === null || typeof value !== 'object') return value
	if (Array.isArray(value)) {
		const out = new Array(value.length)
		for (let i = 0; i < value.length; i++) out[i] = clonePlain(value[i])
		return out
	}
	const out = {}
	for (const k in value) out[k] = clonePlain(value[k])
	return out
}

function cacheGet(key) {
	if (!layoutCache.has(key)) return undefined
	const value = layoutCache.get(key)
	layoutCache.delete(key)
	layoutCache.set(key, value)
	return clonePlain(value)
}

function cacheSet(key, value) {
	if (layoutCache.has(key)) layoutCache.delete(key)
	else if (layoutCache.size >= MAX_CACHE_SIZE) {
		const oldest = layoutCache.keys().next().value
		layoutCache.delete(oldest)
	}
	layoutCache.set(key, clonePlain(value))
}

export function getElkCacheStats() {
	return { hits: cacheHits, misses: cacheMisses, size: layoutCache.size, maxSize: MAX_CACHE_SIZE }
}

export function clearElkCache() {
	layoutCache.clear()
	cacheHits = 0
	cacheMisses = 0
}

let elkPromise = null
let inlineElkPromise = null
let elkMode = 'uninitialized'

function getInlineElk() {
	return (inlineElkPromise ??= import('elkjs/lib/elk.bundled.js')
		.then(({ default: ELK }) => new ELK())
		.catch((err) => {
			inlineElkPromise = null
			throw err
		}))
}

async function createBackend() {
	if (isNode) {
		try {
			// Dynamic non-literal specifier keeps Vite from bundling Node's worker_threads into the browser build.
			const workerModule = './' + 'elk-worker.mjs'
			const { createWorkerElk } = await import(/* @vite-ignore */ workerModule)
			const workerElk = createWorkerElk()
			elkMode = 'worker'
			return workerElk
		} catch {
			// Graceful fallback to in-process ELK if worker_threads is unavailable.
		}
	}
	const inlineElk = await getInlineElk()
	elkMode = 'inline'
	return inlineElk
}

export function getElkMode() {
	return elkMode
}

export function getElk() {
	return (elkPromise ??= createBackend()
		.then((backend) => ({
			async layout(graph, options) {
				const key = hashElkGraph(graph, options)
				const cached = cacheGet(key)
				if (cached !== undefined) {
					cacheHits++
					return cached
				}
				cacheMisses++
				let result
				try {
					result = await backend.layout(graph, options)
				} catch (err) {
					if (elkMode === 'worker' && err?.name === 'DataCloneError') {
						const inline = await getInlineElk()
						result = await inline.layout(graph, options)
					} else {
						throw err
					}
				}
				cacheSet(key, result)
				return clonePlain(result)
			},
		}))
		.catch((err) => {
			elkPromise = null
			throw err
		}))
}
