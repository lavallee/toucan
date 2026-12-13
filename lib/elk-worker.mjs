// Off-thread ELK layout worker for Node.js.
// Loaded dynamically by lib/elk.mjs only in Node (never bundled by Vite for the browser).
// Keeps the main event loop responsive during heavy ELK layouts and unrefs itself when idle
// so CLI commands and test scripts exit cleanly without hanging.

import { Worker, isMainThread, parentPort } from 'node:worker_threads'

if (!isMainThread && parentPort) {
	let elkPromise = null
	const getWorkerElk = () =>
		(elkPromise ??= import('elkjs/lib/elk.bundled.js')
			.then(({ default: ELK }) => new ELK())
			.catch((err) => {
				elkPromise = null
				throw err
			}))

	// Begin loading elkjs immediately off-thread so the first layout doesn't wait unnecessarily.
	getWorkerElk().catch(() => {})

	parentPort.on('message', async ({ id, graph, options }) => {
		try {
			const elk = await getWorkerElk()
			const result = await elk.layout(graph, options)
			parentPort.postMessage({ id, result })
		} catch (err) {
			parentPort.postMessage({
				id,
				error: {
					message: err?.message ?? String(err),
					stack: err?.stack,
					name: err?.name ?? 'Error',
				},
			})
		}
	})
}

function workerExecArgv() {
	const out = []
	const args = process.execArgv
	for (let i = 0; i < args.length; i++) {
		const a = args[i]
		if (a === '--input-type' || a === '-e' || a === '--eval' || a === '-p' || a === '--print') {
			i++
			continue
		}
		if (a.startsWith('--input-type=') || a.startsWith('--eval=') || a.startsWith('--print=')) continue
		out.push(a)
	}
	return out
}

export function createWorkerElk() {
	let worker = null
	let nextId = 1
	const pending = new Map()

	const rejectAll = (err) => {
		for (const { reject } of pending.values()) reject(err)
		pending.clear()
	}

	const ensureWorker = () => {
		if (worker) return worker
		const w = new Worker(new URL(import.meta.url), { execArgv: workerExecArgv() })
		w.unref()
		w.on('message', (msg) => {
			const entry = pending.get(msg.id)
			if (!entry) return
			pending.delete(msg.id)
			if (pending.size === 0) w.unref()
			if (msg.error) {
				const err = new Error(msg.error.message)
				err.name = msg.error.name || 'Error'
				if (msg.error.stack) err.stack = msg.error.stack
				entry.reject(err)
			} else {
				entry.resolve(msg.result)
			}
		})
		w.on('error', (err) => {
			if (worker !== w) return
			worker = null
			rejectAll(err)
		})
		w.on('exit', (code) => {
			if (worker !== w) return
			worker = null
			if (pending.size > 0) {
				rejectAll(new Error(`ELK worker exited unexpectedly with code ${code}`))
			}
		})
		worker = w
		return w
	}

	ensureWorker()

	return {
		layout(graph, options) {
			return new Promise((resolve, reject) => {
				let w
				try {
					w = ensureWorker()
				} catch (err) {
					reject(err)
					return
				}
				const id = nextId++
				pending.set(id, { resolve, reject })
				if (pending.size === 1) w.ref()
				try {
					w.postMessage({ id, graph, options })
				} catch (err) {
					pending.delete(id)
					if (pending.size === 0) w.unref()
					reject(err)
				}
			})
		},
		terminate() {
			if (!worker) return Promise.resolve(0)
			const w = worker
			worker = null
			rejectAll(new Error('ELK worker terminated'))
			return w.terminate()
		},
	}
}
