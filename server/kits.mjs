// Kits a canvas can draw (lib/kits.mjs): the built-in ones, shared ones in the data folder (`_kits/ID.json`, for every
// canvas), and the canvas's own in its files (`files/kits/ID.json`), where agents and people can edit them like any file.
// A canvas's own kit wins over a shared one, and either over a built-in one of the same id: that's how a canvas restyles
// `panel` without touching anyone else's.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BUILTIN_KITS, KIT_ID, checkKit } from '../lib/kits.mjs'

export class KitError extends Error {
	constructor(status, message) {
		super(message)
		this.status = status
	}
}

const readDir = (dir, source) => {
	if (!existsSync(dir)) return []
	const out = []
	for (const f of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
		const id = f.slice(0, -5)
		try {
			const kit = checkKit(JSON.parse(readFileSync(join(dir, f), 'utf8')), { id })
			out.push(kit instanceof Error ? { id, source, problem: kit.message } : { id, source, kit })
		} catch (e) {
			out.push({ id, source, problem: `not JSON: ${e.message}` })
		}
	}
	return out
}

export function createKits({ data, filesDir, broadcast, canvasNames }) {
	const sharedDir = join(data, '_kits')
	const canvasDir = (canvas) => join(filesDir(canvas), 'kits')
	const dirOf = (canvas, shared) => (shared ? sharedDir : canvasDir(canvas))
	const tell = (canvas, shared) => {
		for (const c of shared ? canvasNames() : [canvas]) broadcast(c, { type: 'kits' })
	}
	const checkId = (id) => {
		if (!KIT_ID.test(id ?? '')) throw new KitError(400, `"${id}" isn't a kit id: lower case letters, digits, and . _ - after the first`)
		return id
	}
	return {
		/** Every kit the canvas can draw, the one that applies for each id last: [{ id, source, kit } | { id, source, problem }]. */
		list(canvas) {
			const byId = new Map()
			for (const [id, kit] of Object.entries(BUILTIN_KITS)) byId.set(id, { id, source: 'built-in', kit })
			for (const k of [...readDir(sharedDir, 'shared'), ...readDir(canvasDir(canvas), 'canvas')]) if (k.kit || !byId.has(k.id)) byId.set(k.id, k)
			return [...byId.values()]
		},
		get(canvas, id) {
			const k = this.list(canvas).find((k) => k.id === checkId(id))
			if (!k) throw new KitError(404, `no kit ${id}; \`toucan kit list\` says which there are`)
			return k
		},
		put(canvas, id, kit, { shared = false } = {}) {
			const checked = checkKit(kit, { id: checkId(id) })
			if (checked instanceof Error) throw new KitError(400, `kit ${id}: ${checked.message}`)
			const dir = dirOf(canvas, shared)
			mkdirSync(dir, { recursive: true })
			const path = join(dir, `${id}.json`)
			const tmp = `${path}.${process.pid}.tmp`
			writeFileSync(tmp, JSON.stringify(checked, null, 2) + '\n')
			renameSync(tmp, path)
			tell(canvas, shared)
			return { id, source: shared ? 'shared' : 'canvas', file: shared ? `_kits/${id}.json` : `files/kits/${id}.json`, kit: checked }
		},
		remove(canvas, id, { shared = false } = {}) {
			const path = join(dirOf(canvas, shared), `${checkId(id)}.json`)
			if (!existsSync(path)) throw new KitError(404, BUILTIN_KITS[id] ? `${id} is built in; there's nothing to remove` : `no ${shared ? 'shared' : "canvas's own"} kit ${id}`)
			rmSync(path)
			tell(canvas, shared)
			return { id, removed: true }
		},
		/** After someone edits a kit's file by hand. */
		reload(canvas) {
			tell(canvas, false)
			return { kits: this.list(canvas).map(({ id, source, problem }) => ({ id, source, ...(problem && { problem }) })) }
		},
	}
}
