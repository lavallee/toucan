// Native proposal acceptance -> Git writeback, on both engines and disposable projects.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const temp = mkdtempSync(join(tmpdir(), 'toucan-repo-e2e-'))
const socket = createServer().listen(0, '127.0.0.1')
await new Promise(done => socket.once('listening', done))
const port = socket.address().port
await new Promise(done => socket.close(done))
const env = { ...process.env, HOME: join(temp, 'home'), TOUCAN_PORT: String(port),
	PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), platform() === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright') }
for (const key of ['TOUCAN_URL', 'TOUCAN_TOKEN', 'TOUCAN_CANVAS', 'TOUCAN_DATA', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete env[key]
mkdirSync(env.HOME, { recursive: true })
const server = spawn(process.execPath, [join(root, 'server/index.mjs'), '--port', String(port), '--data', join(temp, 'data'), '--headless'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
server.stdout.on('data', bytes => { log += bytes })
server.stderr.on('data', bytes => { log += bytes })
const run = promisify(execFile)
try {
	for (let i = 0; i < 100 && !log.includes('listening'); i++) await new Promise(done => setTimeout(done, 100))
	assert.match(log, /listening/)
	for (const engine of ['tldraw', 'excalidraw']) {
		const checkout = join(temp, engine)
		mkdirSync(checkout)
		await run('git', ['init', '-q', checkout])
		const cli = (...args) => run(process.execPath, [join(root, 'bin/toucan.mjs'), ...args], { env, cwd: checkout, maxBuffer: 16 << 20 })
		await cli('init', `repo-${engine}`, '--engine', engine)
		const target = join(checkout, 'workflow.mmd')
		writeFileSync(target, 'flowchart LR\n  intake["Receive request"] --> publish["Publish notice"]\n')
		await cli('import', 'workflow.mmd')
		await cli('graph', '--format', 'mermaid', 'workflow.mmd')
		await run('git', ['-C', checkout, 'add', 'workflow.mmd'])
		await cli('repo', 'bind', 'workflow.mmd')
		writeFileSync(join(checkout, 'proposals.mmd'), 'flowchart LR\n  review["Verify source"]\n  later["Later idea"]\n')
		await cli('import', 'proposals.mmd', '--propose')
		assert.equal((await cli('repo', 'diff')).stdout, '', 'pending proposals stay out of the repository')
		const accepted = JSON.parse((await cli('proposals', 'accept', 'review', '--writeback')).stdout)
		assert.deepEqual(accepted.accepted, ['review'])
		assert.equal(accepted.writeback.path, 'workflow.mmd')
		const text = readFileSync(target, 'utf8')
		assert.match(text, /Verify source/)
		assert.doesNotMatch(text, /Later idea/)
		assert.ok(JSON.parse((await cli('proposals')).stdout).some(item => item.key === 'later'))
		const gitDiff = (await run('git', ['-C', checkout, 'diff', '--', 'workflow.mmd'])).stdout
		assert.match(gitDiff, /\+.*Verify source/)
		writeFileSync(target, text + '%% concurrent edit\n')
		await assert.rejects(cli('proposals', 'accept', 'later', '--writeback'), error => /changed since/.test(error.stderr))
		assert.ok(JSON.parse((await cli('proposals')).stdout).some(item => item.key === 'later'), 'file conflicts are checked before accepting')
		assert.match(readFileSync(target, 'utf8'), /concurrent edit/)
		await cli('repo', 'bind', 'workflow.mmd')
		await cli('proposals', 'accept', 'later', '--writeback')
		assert.match(readFileSync(target, 'utf8'), /Later idea/)
		assert.equal((await cli('repo', 'diff')).stdout, '')
		console.log(`ok  ${engine}: accepted proposal writes a Git diff; pending proposal preserved; concurrent file edit refused; rebind and retry succeeded`)
	}
} finally {
	server.kill('SIGTERM')
	await new Promise(done => server.exitCode !== null ? done() : server.once('exit', done))
	rmSync(temp, { recursive: true, force: true })
}
