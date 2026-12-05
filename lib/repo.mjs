// A canvas's remembered export in the local Git checkout. The binding lives with
// the user's Toucan configuration; only an explicit write changes the checkout.
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { CONFIG_DIR } from './paths.mjs'
import { FORMATS } from './tg.mjs'

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const bytesOf = (file) => existsSync(file) ? readFileSync(file) : null
const digestOf = (file) => { const bytes = bytesOf(file); return bytes === null ? null : hash(bytes) }
const formats = { '.mmd': 'mermaid', '.mermaid': 'mermaid', '.json': 'tg', '.canvas': 'jsoncanvas', '.dot': 'dot', '.excalidraw': 'excalidraw', '.txt': 'text' }

/** Bindings are scoped to a checkout, server and canvas, including worktrees. */
export function repository({ root, canvas, server, directory = join(CONFIG_DIR, 'repo') }) {
	root = realpathSync(root)
	const git = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' })
	if (git.status !== 0 || realpathSync(git.stdout.trim()) !== root) throw new Error('run repo commands from a Git project (or a directory inside one)')
	const statePath = join(directory, hash(JSON.stringify([root, server, canvas])) + '.json')
	function target(path) {
		const full = resolve(root, path), rel = relative(root, full)
		if (!rel || isAbsolute(rel) || rel.split(sep).some((part) => part === '..' || part === '.git')) throw new Error('the export target must be a file inside this Git checkout')
		let parent = dirname(full)
		while (!existsSync(parent)) parent = dirname(parent)
		const actual = relative(root, realpathSync(parent))
		if (isAbsolute(actual) || actual.split(sep).some((part) => part === '..' || part === '.git')) throw new Error('the export target leaves this Git checkout through a symlink')
		try {
			const entry = lstatSync(full)
			if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('the export target must be a regular file')
		} catch (error) { if (error.code !== 'ENOENT') throw error }
		return full
	}
	function load() {
		if (!existsSync(statePath)) throw new Error('no repository export bound; use `toucan repo bind FILE` first')
		const state = JSON.parse(readFileSync(statePath, 'utf8'))
		if (state.root !== root || state.canvas !== canvas || state.server !== server || !FORMATS[state.format]?.export) throw new Error('invalid repository export binding')
		target(state.path)
		return state
	}
	function remember(state) {
		const temporary = statePath + '.' + randomUUID() + '.tmp'
		try { writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 }); renameSync(temporary, statePath) }
		finally { rmSync(temporary, { force: true }) }
	}
	function locked(action) {
		mkdirSync(directory, { recursive: true })
		const lock = statePath + '.lock'
		let descriptor
		try { descriptor = openSync(lock, 'wx', 0o600) }
		catch (error) {
			if (error.code !== 'EEXIST') throw error
			const pid = Number(readFileSync(lock, 'utf8'))
			if (!Number.isInteger(pid) || pid <= 0) {
				if (Date.now() - statSync(lock).mtimeMs < 10000) throw new Error('another repository export is starting; retry shortly')
				rmSync(lock)
				return locked(action)
			}
			try { process.kill(pid, 0) }
			catch (failure) {
				if (failure.code !== 'ESRCH') throw failure
				rmSync(lock)
				return locked(action)
			}
			throw new Error('another repository export is in progress; retry when it finishes')
		}
		try { writeFileSync(descriptor, String(process.pid)); return action() }
		finally { closeSync(descriptor); rmSync(lock, { force: true }) }
	}
	function check(state = load()) {
		if (digestOf(target(state.path)) !== state.sha256) throw new Error(`${state.path} changed since it was bound or written; inspect its Git diff, then rebind to use the current file as the baseline`)
		return state
	}
	return {
		status: () => { const state = load(); return { ...state, changed: digestOf(target(state.path)) !== state.sha256 } },
		bind: (path, format) => locked(() => {
			const full = target(path)
			format ||= formats[extname(path).toLowerCase()]
			if (!FORMATS[format]?.export) throw new Error('name a graph file (.mmd, .json, .canvas, .dot, .excalidraw, .txt), or pass --format')
			const state = { root, canvas, server, path: relative(root, full), format, sha256: digestOf(full) }
			remember(state)
			return state
		}),
		unbind: () => locked(() => { const state = load(); rmSync(statePath); return { unbound: state.path } }),
		check,
		diff: (text) => {
			const state = load(), full = target(state.path)
			const folder = join(tmpdir(), 'toucan-repo-' + randomUUID())
			mkdirSync(folder)
			try {
				const original = bytesOf(full)
				const before = original === null ? devNull : join(folder, 'before'), after = join(folder, 'after')
				if (original !== null) writeFileSync(before, original)
				writeFileSync(after, text)
				const result = spawnSync('git', ['diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '--', before, after], { encoding: 'utf8', maxBuffer: 32 << 20 })
				if (result.error || ![0, 1].includes(result.status)) throw result.error ?? new Error(result.stderr.trim())
				return result.stdout.replace(/^diff --git .+\n/, () => `diff --git ${JSON.stringify('a/' + state.path)} ${JSON.stringify('b/' + state.path)}\n`)
					.replace(/^--- .+$/m, () => original === null ? '--- /dev/null' : '--- ' + JSON.stringify('a/' + state.path))
					.replace(/^\+\+\+ .+$/m, () => '+++ ' + JSON.stringify('b/' + state.path))
			} finally { rmSync(folder, { recursive: true, force: true }) }
		},
		write: (text) => locked(() => {
			const state = load(), full = target(state.path), next = hash(text)
			if (digestOf(full) !== next) {
				check(state)
				mkdirSync(dirname(full), { recursive: true })
				const temporary = full + '.' + randomUUID() + '.tmp'
				try {
					writeFileSync(temporary, text, { mode: existsSync(full) ? statSync(full).mode : 0o644 })
					check(state)
					renameSync(temporary, full)
				} finally { rmSync(temporary, { force: true }) }
			}
			remember({ ...state, sha256: next })
			return { path: state.path, format: state.format, sha256: next, bytes: Buffer.byteLength(text) }
		}),
	}
}

/** Pending proposals remain on the canvas; repository output contains the accepted graph. */
export function exportAccepted(graph, format) {
	const groups = (graph.groups ?? []).filter((item) => !item.meta?.proposed)
	const nodes = (graph.nodes ?? []).filter((item) => !item.meta?.proposed)
	const groupKeys = new Set(groups.map((item) => item.key))
	const keys = new Set([...groups, ...nodes].map((item) => item.key))
	const edges = (graph.edges ?? []).filter((item) => !item.meta?.proposed && keys.has(item.from) && keys.has(item.to))
	const accepted = { ...graph,
		groups: groups.map((item) => ({ ...item, ...(item.parent && !groupKeys.has(item.parent) && { parent: undefined }) })),
		nodes: nodes.map((item) => ({ ...item, ...(item.group && !groupKeys.has(item.group) && { group: undefined }) })), edges }
	return FORMATS[format].export(accepted)
}
