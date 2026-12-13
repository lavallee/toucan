// Dispatch (server/dispatch.mjs): a comment thread handed to an agent elsewhere through a connector, and agents as first-class
// speakers in threads. A real server with a stand-in connector, toucan-dispatch-fake, whose "remote agent" this script plays:
// "@fake:…" starts work there with the whole thread and how to answer; an answer posted with the CLI is the reply, and one
// that never comes is filled in from the connector's status; follow-ups carry only what's new; stop, needs-input, a gone
// conversation; agents post under their own names, wake a thread's agent with `threads ask`, and can't keep each other going
// without a person. No browser, no Codex.
//
//   node scripts/dispatch-check.mjs

import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tmp = mkdtempSync(join(tmpdir(), 'toucan-dispatch-'))
const home = join(tmp, 'home'), data = join(tmp, 'data'), bin = join(tmp, 'plugins'), calls = join(tmp, 'calls.jsonl'), states = join(tmp, 'states.json')
for (const d of [home, data, bin]) mkdirSync(d, { recursive: true })
writeFileSync(states, '{}')

// The connector: two targets; start makes handle h<n>; status reads what this script set for the handle.
writeFileSync(
	join(bin, 'toucan-dispatch-fake'),
	`#!${process.execPath}
const fs = require('node:fs')
const [verb, ...rest] = process.argv.slice(2)
const ref = rest[rest.indexOf('--') + 1]
const input = ['start', 'tell'].includes(verb) ? JSON.parse(fs.readFileSync(0, 'utf8')) : null
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ verb, ref, input }) + '\\n')
const out = (v) => console.log(JSON.stringify(v))
const s = JSON.parse(fs.readFileSync(${JSON.stringify(states)}, 'utf8'))
if (verb === 'describe') out({ name: 'Fake', description: 'A stand-in' })
else if (verb === 'targets') out({ targets: [{ ref: 'proj:a', title: 'Project A' }, { ref: 'proj:b', title: 'Project B', description: 'b' }, { ref: '-x', title: 'refused' }] })
else if (verb === 'start') { const n = fs.readFileSync(${JSON.stringify(calls)}, 'utf8').split('\\n').filter((l) => l.includes('"start"')).length; out({ handle: 'h' + n, title: 'remote ' + n, url: 'https://example.test/h' + n }) }
else if (verb === 'tell') out({})
else if (verb === 'status') out(s[ref] ?? { state: 'working' })
else if (verb === 'stop') out({})
else { console.error(JSON.stringify({ error: 'invalid', message: 'no ' + verb })); process.exit(1) }
`,
)
chmodSync(join(bin, 'toucan-dispatch-fake'), 0o755)

const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
})
const env = { ...process.env, HOME: home, TOUCAN_PLUGIN_PATH: bin, TOUCAN_DISPATCH_POLL_MS: '250' }
for (const k of ['TOUCAN_URL', 'TOUCAN_CANVAS', 'TOUCAN_AGENT', 'TOUCAN_CONFIG_DIR', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME']) delete env[k]
const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))

const run = promisify(execFile)
const toucan = async (...args) => (await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), '--canvas', 'board', ...args], { env })).stdout.trim()
const json = async (...args) => JSON.parse(await toucan(...args))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, test, ms = 8000) => {
	for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
		const v = await test()
		if (v) return v
	}
	throw new Error(`timed out waiting for ${what}\n${serverLog.slice(-1500)}`)
}
const told = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const setState = (handle, s) => writeFileSync(states, JSON.stringify({ ...JSON.parse(readFileSync(states, 'utf8')), [handle]: s }))
const listed = async (id) => (await json('threads')).find((t) => t.id === id)
const step = (msg) => console.log(`ok  ${msg}`)

try {
	await until('the server', () => serverLog.includes('listening'))
	await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), 'new', 'board'], { env })

	// What's there to dispatch to.
	// (Connectors installed on this machine may be listed too: only the stand-in matters here.)
	assert.deepEqual((await json('dispatch')).connectors.filter((c) => c.name === 'fake').map((c) => [c.name, c.title, c.description]), [['fake', 'Fake', 'A stand-in']])
	assert.deepEqual((await json('dispatch', 'targets', 'fake')).targets.map((t) => t.ref), ['proj:a', 'proj:b'], 'a target that could be read as an option is dropped')
	step('dispatch, and dispatch targets CONNECTOR')

	// "@fake:proj:a" starts work there, with the thread and how to answer in it.
	const a = await json('threads', 'new', 'fix the legend @fake:proj:a.', '--on', 'k1', '--ask', '--as', 'Marc')
	assert.deepEqual(a.dispatch, { connector: 'fake', target: 'proj:a', name: 'Project A' }, 'named by the connector\'s title for the target')
	const start = await until('the start', () => told().find((c) => c.verb === 'start'))
	assert.equal(start.ref, 'proj:a')
	assert.match(start.input.text, /Marc: fix the legend @fake:proj:a\./)
	assert.match(start.input.text, /toucan --canvas board --agent "Project A" threads reply 1 "…"/, 'it is told how to answer, under its name')
	assert.match(start.input.title, /^board #1: fix the legend/)
	assert.equal((await listed(a.id)).working, true)
	assert.deepEqual((await json('threads', 'show', String(a.id))).dispatch.handle, 'h1')
	step('@connector:target starts work elsewhere with the thread and how to answer')

	// The remote agent answers with the CLI; when it goes idle nothing more is posted for it.
	await toucan('--agent', 'Project A', 'threads', 'reply', String(a.id), 'Fixed the legend.')
	setState('h1', { state: 'idle', last: 'Fixed the legend (from status).' })
	await until('thread 1 to stop working', async () => !(await listed(a.id)).working)
	await sleep(600)
	const t1 = await json('threads', 'show', String(a.id))
	assert.deepEqual(t1.messages.map((m) => `${m.author.kind}:${m.author.name}`), ['person:Marc', 'agent:Project A'], 'its own answer, once')
	step('an answer posted with the CLI is the reply')

	// A follow-up is told to the same conversation, with only what's new to it.
	setState('h1', { state: 'working' })
	await toucan('threads', 'reply', String(a.id), 'make it bigger', '--ask', '--as', 'Marc')
	const tell = await until('the tell', () => told().find((c) => c.verb === 'tell'))
	assert.equal(tell.ref, 'h1')
	assert.match(tell.input.text, /Marc: make it bigger/)
	assert.ok(!tell.input.text.includes('fix the legend') && !tell.input.text.includes('Fixed the legend.'), 'not what it heard or said before')
	step('a follow-up goes to the same conversation, with only what is new')

	// One that never answers here: what the connector last saw it say is posted for it, and a question is marked as one.
	setState('h1', { state: 'needs-input', last: 'Bigger how: 2x or 3x?' })
	await until('thread 1 to ask', async () => (await json('threads', 'show', String(a.id))).messages.at(-1).outcome === 'needs-input')
	assert.equal((await json('threads', 'show', String(a.id))).messages.at(-1).text, 'Bigger how: 2x or 3x?')
	step('no answer here: the connector\'s last word is posted, as a question when it is one')

	// Dispatching an existing thread by command, with a start; then stop; then a conversation that went away.
	const b = await json('threads', 'new', 'check the numbers', '--on', 'k2', '--as', 'Marc')
	assert.equal(b.dispatch, undefined)
	const moved = await json('threads', 'dispatch', String(b.id), 'fake', 'proj:b', '--ask')
	assert.equal(moved.dispatch.name, 'Project B')
	await until('the second start', () => told().filter((c) => c.verb === 'start').length === 2)
	await until('thread 2 to work', async () => (await listed(b.id)).working)
	await toucan('threads', 'stop', String(b.id))
	assert.ok(told().some((c) => c.verb === 'stop' && c.ref === 'h2'))
	assert.equal((await json('threads', 'show', String(b.id))).messages.at(-1).outcome, 'stopped')
	setState('h2', { state: 'gone' })
	await toucan('threads', 'reply', String(b.id), 'try again', '--ask', '--as', 'Marc')
	await until('thread 2 to fail', async () => (await json('threads', 'show', String(b.id))).messages.at(-1).text.includes('is gone'))
	step('threads dispatch N CONNECTOR TARGET --ask, stop, and a conversation that is gone')

	await assert.rejects(toucan('threads', 'dispatch', String(b.id), 'nosuch', 'x'), /no dispatch connector nosuch/)
	await assert.rejects(toucan('threads', 'dispatch', String(b.id), 'fake', '-x'), /dispatch/)
	step('an unknown connector or a target like an option is refused')

	// Agents are first-class: they post under their names, start threads that go elsewhere, and wake a thread's agent.
	setState('h3', { state: 'working' })
	const c = await json('--agent', 'Bram', 'threads', 'new', 'can someone in A look? @fake:proj:a', '--on', 'k3', '--ask')
	assert.deepEqual([c.messages[0].author, c.dispatch.name], [{ kind: 'agent', name: 'Bram' }, 'Project A'])
	await until('the third start', () => told().filter((cl) => cl.verb === 'start').length === 3)
	const before = told().filter((cl) => cl.verb === 'tell').length
	await toucan('--agent', 'Bram', 'threads', 'ask', String(c.id))
	await until('the ask', () => told().filter((cl) => cl.verb === 'tell').length > before)
	assert.equal((await json('threads', 'show', String(c.id))).messages.length, 1, 'asking adds nothing to the thread')
	step('agents post under their names, dispatch, and wake a thread\'s agent with threads ask')

	// Agents asking agents: at most MAX_RELAYS times in a row without a person.
	for (let i = 0; i < 4; i++) await toucan('--agent', 'Bram', 'threads', 'reply', String(c.id), `again ${i}`, '--ask')
	await assert.rejects(toucan('--agent', 'Bram', 'threads', 'reply', String(c.id), 'and again', '--ask'), /a person needs to answer/)
	await assert.rejects(toucan('--agent', 'Bram', 'threads', 'ask', String(c.id)), /a person needs to answer/)
	await toucan('--agent', 'Bram', 'threads', 'reply', String(c.id), 'a note, no ask')
	await toucan('threads', 'reply', String(c.id), 'ok, go on', '--as', 'Marc')
	await toucan('--agent', 'Bram', 'threads', 'reply', String(c.id), 'going on', '--ask')
	step('agents can\'t keep each other going without a person; a person\'s word resets it')

	// The chat agent's brief says where each thread went.
	const notes = await json('threads')
	assert.ok(notes.every((t) => t.dispatch), 'all three are dispatched')
	console.log('ok  dispatch')
} finally {
	server.kill()
	rmSync(tmp, { recursive: true, force: true })
}
