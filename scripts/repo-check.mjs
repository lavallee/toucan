// Repository writeback checks, isolated from the user's projects and Toucan config.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exportAccepted, repository } from '../lib/repo.mjs'

const base = mkdtempSync(join(tmpdir(), 'toucan-repo-check-'))
const root = join(base, 'checkout'), directory = join(base, 'config')
mkdirSync(root)
execFileSync('git', ['init', '-q', root])
const repo = repository({ root, canvas: 'test', server: 'http://127.0.0.1:1234', directory })
try {
	const file = join(root, 'workflow.mmd')
	const before = 'flowchart LR\n  intake["Receive request"]\n  publish["Publish notice"]\n  intake --> publish\n'
	writeFileSync(file, before)
	execFileSync('git', ['-C', root, 'add', 'workflow.mmd'])
	repo.bind('workflow.mmd')
	assert.equal(repo.status().format, 'mermaid')
	assert.equal(readFileSync(file, 'utf8'), before, 'binding is local configuration, not a checkout edit')
	const next = before + '  review["Verify source"]\n'
	const patch = repo.diff(next)
	assert.match(patch, /Verify source/)
	execFileSync('git', ['-C', root, 'apply', '--check', '-'], { input: patch })
	assert.equal(readFileSync(file, 'utf8'), before, 'preview leaves the file alone')
	repo.write(next)
	assert.equal(readFileSync(file, 'utf8'), next)
	assert.equal(repo.status().changed, false)
	assert.deepEqual(repo.write(next), repo.write(next), 'retries are idempotent')
	writeFileSync(file, next + '%% another editor\n')
	assert.equal(repo.status().changed, true)
	assert.throws(() => repo.write(before), /changed since/)
	assert.match(readFileSync(file, 'utf8'), /another editor/)
	repo.bind('workflow.mmd')
	repo.write(before)
	assert.equal(readFileSync(file, 'utf8'), before)
	const lock = join(directory, readdirSync(directory).find(name => name.endsWith('.json')) + '.lock')
	writeFileSync(lock, String(process.pid))
	assert.throws(() => repo.write(next), /in progress/)
	assert.equal(readFileSync(file, 'utf8'), before)
	rmSync(lock)
	assert.throws(() => repo.bind('../escape.mmd'), /inside this Git/)
	assert.throws(() => repo.bind('.git/config'), /inside this Git/)
	if (process.platform !== 'win32') {
		symlinkSync(join(base, 'missing'), join(root, 'dangling.mmd'))
		assert.throws(() => repo.bind('dangling.mmd'), /regular file/)
		symlinkSync(base, join(root, 'outside'))
		assert.throws(() => repo.bind('outside/escape.mmd'), /symlink/)
		symlinkSync(join(root, '.git'), join(root, 'git-alias'))
		assert.throws(() => repo.bind('git-alias/config'), /symlink/)
	}
	repo.bind('new diagram $&.mmd')
	const created = repo.diff(next)
	assert.match(created, /new file mode/)
	execFileSync('git', ['-C', root, 'apply', '--check', '-'], { input: created })
	repo.write(next)
	assert.equal(readFileSync(join(root, 'new diagram $&.mmd'), 'utf8'), next)
	repo.unbind()
	assert.throws(() => repo.status(), /no repository export/)
	assert.equal(existsSync(file), true)
	const other = repository({ root, canvas: 'another', server: 'http://127.0.0.1:1234', directory })
	assert.throws(() => other.status(), /no repository export/)
	const graph = { tg: 1, groups: [], nodes: [
		{ key: 'a', text: 'Accepted', style: { dash: 'dashed' } },
		{ key: 'b', text: 'Pending', meta: { proposed: { dash: 'solid' } } },
	], edges: [{ key: 'ab', from: 'a', to: 'b' }] }
	const accepted = JSON.parse(exportAccepted(graph, 'tg'))
	assert.deepEqual(accepted.nodes.map(node => node.key), ['a'])
	assert.equal(accepted.edges.length, 0)
	assert.equal(graph.nodes.length, 2, 'export does not mutate canvas proposals')
	console.log('ok  repository binding, applicable diffs, writeback, retries, conflict refusal, path containment, unbind and pending proposals')
} finally { rmSync(base, { recursive: true, force: true }) }
