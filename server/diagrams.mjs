// Diagrams on a canvas, laid out by a diagram engine (lib/diagram.mjs has the shapes side; server/plugins.mjs finds engines).
//
// A diagram is a spec in the canvas's files folder, `files/diagrams/NAME.json`, where people and agents can edit it like
// any file, and a binding in the data folder, `<canvas>.diagrams.json`: which engine draws it, how (exact or native, and
// in which house style), where on the page, and what was drawn last time, so that what a person did since can be read
// back as edits. The engine owns the spec's meaning: toucan sends it edits and gets a spec back.
//
//   toucan-diagram-NAME layout < {"spec", "pictures"}   -> {"diagram": 1, "title", "description", "problems", "pieces"}
//   toucan-diagram-NAME edit   < {"spec", "edits"}      -> {"spec", "applied", "skipped"}
//
// House styles come from, in order: the built-in `house`, `panels` (kit panels), `admiralty` and `admiralty-stations`; a file in the canvas's files, `files/PATH`; one saved in
// `<data>/_styles/NAME.json`; or a `toucan-style-NAME` plugin, which answers `get` with the style. Never a path on disk.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { BUILTIN_STYLES, HOUSE, MODES, NAME, checkHouseStyle, editsFrom, placement } from '../lib/diagram.mjs'

export class DiagramError extends Error {
	constructor(status, message) {
		super(message)
		this.status = status
	}
}
const bad = (m) => new DiagramError(400, m)

const writeJson = (path, value) => {
	const tmp = `${path}.${process.pid}.tmp`
	writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n')
	renameSync(tmp, path)
}

export function createDiagrams({ data, filesDir, plugins, engineOf = () => 'tldraw' }) {
	const bindingPath = (canvas) => join(data, `${canvas}.diagrams.json`)
	const specDir = (canvas) => join(filesDir(canvas), 'diagrams')
	const specPath = (canvas, name) => join(specDir(canvas), `${name}.json`)
	const readBindings = (canvas) => (existsSync(bindingPath(canvas)) ? JSON.parse(readFileSync(bindingPath(canvas), 'utf8')) : {})
	const saveBinding = (canvas, name, b) => writeJson(bindingPath(canvas), { ...readBindings(canvas), [name]: b })
	const checkName = (name) => {
		if (!NAME.test(name ?? '')) throw bad(`"${name}" isn't a diagram name: lower case letters, digits, and . _ - after the first`)
		return name
	}

	function engineFor(id) {
		const engines = plugins.of('diagram')
		if (!id) {
			if (engines.length === 1) return engines[0]
			if (!engines.length) throw new DiagramError(409, `no diagram engine found. ${plugins.whyNot('diagram', 'open-diagram')}; \`toucan plugins\` says what was found`)
			throw bad(`--engine: one of ${engines.map((e) => e.id).join(', ')}`)
		}
		return plugins.get('diagram', id) ?? (() => {
			throw new DiagramError(409, `no diagram engine "${id}": ${plugins.whyNot('diagram', id)}`)
		})()
	}
	const ask = async (engine, verb, input) => {
		try {
			return await plugins.call(engine, [verb], { input: JSON.stringify(input), timeout: 30000 })
		} catch (e) {
			throw new DiagramError(e.code === 'invalid' ? 400 : 502, `${engine.id}: ${e.why ?? e.message}`)
		}
	}

	async function houseStyle(canvas, ref) {
		if (!ref || ref === 'house') return HOUSE
		if (BUILTIN_STYLES[ref]) return BUILTIN_STYLES[ref]
		let style
		// Never a path on disk: whoever reaches the server could have it read any file that parses as JSON.
		if (isAbsolute(ref) || ref.includes('/') && !ref.startsWith('files/')) throw bad(`style: house, files/PATH, or a name (${join(data, '_styles')}, or a toucan-style-NAME plugin)`)
		if (ref.startsWith('files/')) {
			const root = filesDir(canvas)
			const path = resolve(root, ref.slice(6))
			if (!path.startsWith(root + sep)) throw bad(`${ref}: outside the canvas's files`)
			if (!existsSync(path)) throw bad(`no house style at ${ref}`)
			style = JSON.parse(readFileSync(path, 'utf8'))
		} else if (existsSync(join(data, '_styles', `${ref}.json`))) {
			style = JSON.parse(readFileSync(join(data, '_styles', `${ref}.json`), 'utf8'))
		} else {
			const plugin = plugins.get('style', ref)
			if (!plugin) throw bad(`no house style "${ref}": not built in, not ${join(data, '_styles', `${ref}.json`)}, and ${plugins.whyNot('style', ref)}`)
			style = await plugins.call(plugin, ['get'], { timeout: 8000 }).catch((e) => {
				throw new DiagramError(502, `${plugin.id}: ${e.why ?? e.message}`)
			})
		}
		const checked = checkHouseStyle(style)
		if (checked instanceof Error) throw bad(`house style ${ref}: ${checked.message}`)
		return checked
	}

	/** Lay a bound diagram out from its spec, and what to put on the canvas: { place, problems, description }. */
	async function draw(canvas, name, binding, spec) {
		// A spec given is new: it's written only once the engine has laid it out, so one it refuses changes nothing.
		const fresh = spec !== undefined
		spec ??= JSON.parse(readFileSync(specPath(canvas, name), 'utf8'))
		const engine = engineFor(binding.engine)
		const layout = await ask(engine, 'layout', { spec, pictures: binding.mode === 'exact' })
		if (layout?.diagram !== 1 || !Array.isArray(layout.pieces)) throw new DiagramError(502, `${engine.id} answered layout with something other than a diagram`)
		const house = await houseStyle(canvas, binding.style)
		const place = placement(name, layout, { mode: binding.mode, origin: binding.origin, house })
		if (fresh) {
			mkdirSync(specDir(canvas), { recursive: true })
			writeJson(specPath(canvas, name), spec)
		}
		const before = new Set(binding.keys ?? [])
		for (const k of place.keys) before.delete(k)
		saveBinding(canvas, name, { ...binding, engine: engine.id, keys: place.keys, last: place.last, spread: place.spread, problems: layout.problems ?? [], title: layout.title, drawn: new Date().toISOString() })
		return { name, engine: engine.id, mode: binding.mode, style: binding.style ?? 'house', origin: binding.origin, problems: layout.problems ?? [], description: layout.description, place: { name, ...place, remove: [...before] } }
	}

	return {
		list(canvas) {
			return Object.entries(readBindings(canvas)).map(([name, b]) => ({ name, title: b.title, engine: b.engine, mode: b.mode, style: b.style ?? 'house', file: `files/diagrams/${name}.json`, origin: b.origin, problems: b.problems ?? [], drawn: b.drawn }))
		},
		get(canvas, name) {
			const b = readBindings(canvas)[checkName(name)]
			if (!b) throw new DiagramError(404, `no diagram ${name} on ${canvas}`)
			return { name, ...b, file: `files/diagrams/${name}.json`, spec: existsSync(specPath(canvas, name)) ? JSON.parse(readFileSync(specPath(canvas, name), 'utf8')) : null }
		},
		/** Bind (or rebind) a diagram and draw it. A `spec` given replaces the file; without one, the file must be there. */
		async put(canvas, name, { spec, engine, mode, style, origin } = {}) {
			checkName(name)
			const was = readBindings(canvas)[name] ?? {}
			mode = mode ?? was.mode ?? (engineOf(canvas) === 'tldraw' ? 'exact' : 'native')
			if (!MODES.includes(mode)) throw bad(`mode: one of ${MODES.join(', ')}`)
			if (mode === 'exact' && engineOf(canvas) !== 'tldraw') throw bad(`${canvas} is an ${engineOf(canvas)} canvas: exact drawings need tldraw; use --mode native`)
			if (spec !== undefined) {
				if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw bad('spec: the engine\'s JSON description')
			} else if (!existsSync(specPath(canvas, name))) throw bad(`no spec at files/diagrams/${name}.json; give one`)
			if (style !== undefined) await houseStyle(canvas, style) // refused before anything changes
			const binding = { ...was, engine: engine ?? was.engine, mode, style: style ?? was.style, origin: origin ?? was.origin ?? { x: 0, y: 0 } }
			return draw(canvas, name, binding, spec)
		},
		/** Draw again from the spec as it is now: after someone edited the file, or to put back what a person moved by accident. */
		async redraw(canvas, name) {
			const b = readBindings(canvas)[checkName(name)]
			if (!b) throw new DiagramError(404, `no diagram ${name} on ${canvas}`)
			return draw(canvas, name, b)
		},
		/**
		 * What a person did to the drawing (`now`, read in the tab), made into edits, given to the engine, and drawn again.
		 * Nothing to do is an answer too: { edits: [] } and no `place`.
		 */
		async sync(canvas, name, now) {
			const b = readBindings(canvas)[checkName(name)]
			if (!b) throw new DiagramError(404, `no diagram ${name} on ${canvas}`)
			const edits = editsFrom(b.last ?? {}, now ?? {}, { origin: b.origin, mode: b.mode, spread: b.spread ?? 1 })
			if (!edits.length) return { name, edits: [], applied: [], skipped: [] }
			const spec = JSON.parse(readFileSync(specPath(canvas, name), 'utf8'))
			const engine = engineFor(b.engine)
			const out = await ask(engine, 'edit', { spec, edits })
			if (!out?.spec || typeof out.spec !== 'object') throw new DiagramError(502, `${engine.id} answered edit without a spec`)
			const drawn = await draw(canvas, name, b, out.spec)
			return { ...drawn, edits, applied: out.applied ?? [], skipped: out.skipped ?? [] }
		},
		/** Let go of a diagram: its shapes stay, as ordinary ones, and its spec stays in files. */
		release(canvas, name) {
			const all = readBindings(canvas)
			if (!all[checkName(name)]) throw new DiagramError(404, `no diagram ${name} on ${canvas}`)
			const { keys = [] } = all[name]
			delete all[name]
			writeJson(bindingPath(canvas), all)
			return { name, released: keys.length }
		},
		bound: (canvas) => Object.keys(readBindings(canvas)),
	}
}
