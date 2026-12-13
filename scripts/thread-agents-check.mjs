// Several agents on one canvas (server/threads.mjs, server/codex.mjs): a comment thread that names an agent ("@kiefer")
// is worked by that agent, in a conversation of its own, at the same time as others; replies come back under its name;
// a person's "@edie" hands a thread over mid-turn; and binding the canvas to another agent leaves those threads alone.
// A real server with a stand-in for `codex app-server`, and local profiles. No browser.
//
//   node scripts/thread-agents-check.mjs

import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tmp = mkdtempSync(join(tmpdir(), 'toucan-thread-agents-'))
const home = join(tmp, 'home'), data = join(tmp, 'data'), bin = join(tmp, 'bin'), said = join(tmp, 'codex.jsonl')
for (const d of [home, join(data, '_profiles'), bin]) mkdirSync(d, { recursive: true })

// Three agents, each with a folder of its own.
for (const [id, name] of [['kiefer', 'Kiefer'], ['edie', 'Edie'], ['sloan', 'Sloan']]) {
	const work = join(tmp, 'agents', id)
	mkdirSync(work, { recursive: true })
	writeFileSync(join(work, 'AGENTS.md'), `# ${name}\n`)
	writeFileSync(join(data, '_profiles', `${id}.json`), JSON.stringify({ name, description: `${name}'s work`, workdir: work, context: ['AGENTS.md'] }))
}

// A stand-in for `codex app-server`. It writes down every conversation started and every turn, and answers as whoever its
// instructions say it is. A turn whose newest message says "slow" runs until it's interrupted.
writeFileSync(
	join(bin, 'codex'),
	`#!${process.execPath}
const { appendFileSync } = require('node:fs')
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const log = (m) => appendFileSync(${JSON.stringify(said)}, JSON.stringify(m) + '\\n')
const who = new Map()
let n = 0
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
	const m = JSON.parse(line)
	const p = m.params ?? {}
	if (m.method === 'initialize') send({ id: m.id, result: {} })
	else if (m.method === 'model/list') send({ id: m.id, result: { data: [] } })
	else if (m.method === 'thread/resume') send({ id: m.id, error: { message: 'no such thread' } })
	else if (m.method === 'thread/start') {
		const id = 'th-' + ++n
		const name = p.developerInstructions.match(/You are (\\w+), not a general-purpose/)?.[1] ?? 'Codex'
		who.set(id, name)
		log({ method: m.method, thread: id, name, comment: p.developerInstructions.match(/comment thread #(\\d+)/)?.[1] ?? null, agentFlag: p.developerInstructions.match(/--agent "(\\w+)"/)?.[1] ?? null })
		send({ id: m.id, result: { thread: { id } } })
	} else if (m.method === 'turn/start') {
		const text = p.input.map((i) => i.text).join('\\n')
		const turn = 'tu-' + ++n
		log({ method: m.method, thread: p.threadId, name: who.get(p.threadId), text })
		send({ id: m.id, result: { turn: { id: turn, status: 'inProgress' } } })
		send({ method: 'turn/started', params: { threadId: p.threadId, turn: { id: turn } } })
		// Only when the newest message says so: an agent handed a thread hears the older ones too.
		if (/slow[^\\n]*\\n\\nIf you need a person/.test(text)) return
		setTimeout(() => {
			send({ method: 'item/completed', params: { threadId: p.threadId, item: { type: 'agentMessage', id: 'r' + ++n, text: who.get(p.threadId) + ' did it.' } } })
			send({ method: 'turn/completed', params: { threadId: p.threadId, turn: { id: turn, status: 'completed' } } })
		}, 600)
	} else if (m.method === 'turn/interrupt') {
		log({ method: m.method, thread: p.threadId, name: who.get(p.threadId) })
		send({ id: m.id, result: {} })
		send({ method: 'turn/completed', params: { threadId: p.threadId, turn: { id: p.turnId, status: 'interrupted' } } })
	} else if (m.id !== undefined) send({ id: m.id, result: {} })
})
`,
)
chmodSync(join(bin, 'codex'), 0o755)

const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
})
const env = { ...process.env, HOME: home, PATH: `${bin}${delimiter}${process.env.PATH}` }
for (const k of ['TOUCAN_URL', 'TOUCAN_CANVAS', 'TOUCAN_AGENT', 'TOUCAN_CONFIG_DIR', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'TOUCAN_PLUGIN_PATH']) delete env[k]
const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))

const run = promisify(execFile)
const toucan = async (...args) => (await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), '--canvas', 'today', ...args], { env })).stdout.trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, test, ms = 10000) => {
	for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
		const v = await test()
		if (v) return v
	}
	throw new Error(`timed out waiting for ${what}\n${serverLog.slice(-2000)}\n${process.env.DEBUG ? JSON.stringify(codex().map((e) => ({ ...e, text: e.text?.slice(-300) })), null, 1) : ""}`)
}
const codex = () => (existsSync(said) ? readFileSync(said, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const thread = async (id) => JSON.parse(await toucan('threads', 'show', String(id)))
const replied = (id, n) => until(`thread ${id} to have ${n} messages`, async () => ((await thread(id)).messages.length >= n ? thread(id) : null))
const step = (msg) => console.log(`ok  ${msg}`)

try {
	await until('the server', () => serverLog.includes('listening'))
	await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), 'new', 'today'], { env })
	await toucan('meta', '--profile', 'local/sloan')
	const ask = (text) => toucan('threads', 'new', text, '--on', 'note1', '--ask', '--as', 'Marc').then(JSON.parse)

	// Two threads, two agents, at once.
	const [a, b] = await Promise.all([ask('get the pickups report to david\n@kiefer'), ask('new school testing data @edie')])
	assert.deepEqual([a.agent?.name, b.agent?.name], ['Kiefer', 'Edie'], 'the @name picks the thread\'s agent')
	const [ra, rb] = await Promise.all([replied(a.id, 2), replied(b.id, 2)])
	assert.deepEqual([ra.messages[1].author.name, ra.messages[1].text], ['Kiefer', 'Kiefer did it.'])
	assert.deepEqual([rb.messages[1].author.name, rb.messages[1].text], ['Edie', 'Edie did it.'])
	const starts = codex().filter((e) => e.method === 'thread/start')
	assert.deepEqual(starts.map((e) => `${e.comment}:${e.name}:${e.agentFlag}`).sort(), [`${a.id}:Kiefer:Kiefer`, `${b.id}:Edie:Edie`].sort(), 'each in its own conversation, as itself, its edits under its own name')
	step('two threads, two agents, each as itself')

	// A thread with nobody named is the canvas's agent's.
	const c = await ask('what does success look like?')
	assert.equal(c.agent, undefined)
	assert.equal((await replied(c.id, 2)).messages[1].author.name, 'Sloan')
	step('an unnamed thread goes to the canvas\'s agent')

	// A handle nobody has, and an address, change nothing.
	const d = await ask('sign up for the summit @calvin, or mail x@kiefer.com')
	assert.equal(d.agent, undefined)
	await replied(d.id, 2)
	step('an @ that names no profile leaves the canvas\'s agent')

	// Handing a thread over mid-turn: Kiefer stops, Edie hears the whole thread.
	await toucan('threads', 'reply', String(a.id), 'one more pass, slow', '--ask', '--as', 'Marc')
	await until('Kiefer to start the slow turn', () => codex().some((e) => e.method === 'turn/start' && e.name === 'Kiefer' && e.text.includes('slow')))
	await toucan('threads', 'reply', String(a.id), '@edie can you take this instead?', '--ask', '--as', 'Marc')
	const handed = await until('Edie to answer in the handed-over thread', async () => {
		const t = await thread(a.id)
		return t.messages.at(-1).author.name === 'Edie' ? t : null
	})
	assert.equal(handed.agent.name, 'Edie')
	assert.ok(codex().some((e) => e.method === 'turn/interrupt' && e.name === 'Kiefer'), 'what Kiefer was doing stops')
	assert.ok(handed.messages.some((m) => m.author.name === 'Kiefer' && m.text === 'Stopped.'), 'and says so, as Kiefer')
	const edieTurn = codex().filter((e) => e.method === 'turn/start' && e.name === 'Edie').at(-1)
	assert.ok(edieTurn.text.includes('get the pickups report') && edieTurn.text.includes('Kiefer: Kiefer did it.') && edieTurn.text.includes('@edie can you take this'), 'Edie hears the whole thread')
	step('@edie hands a thread over mid-turn, with the whole thread')

	// Picking an agent by ref, and back to the canvas's.
	assert.equal(JSON.parse(await toucan('threads', 'agent', String(b.id), 'local/kiefer')).agent.name, 'Kiefer')
	assert.equal(JSON.parse(await toucan('threads', 'agent', String(b.id), 'none')).agent, undefined)
	await assert.rejects(toucan('threads', 'agent', String(b.id), 'local/nobody'), /nobody/)
	step('threads agent N REF | none')

	// Rebinding the canvas leaves a thread with its own agent alone, and changes the canvas's.
	await toucan('threads', 'reply', String(a.id), 'and a slow follow-up', '--ask', '--as', 'Marc')
	await until('Edie to start', () => codex().some((e) => e.method === 'turn/start' && e.name === 'Edie' && e.text.includes('slow follow-up')))
	const before = codex().filter((e) => e.method === 'turn/interrupt').length
	await toucan('meta', '--profile', 'local/kiefer')
	await sleep(500)
	assert.equal(codex().filter((e) => e.method === 'turn/interrupt').length, before, 'Edie keeps working')
	assert.equal(JSON.parse(await toucan('threads')).find((t) => t.id === a.id).working, true)
	const e = await ask('who has this now?')
	assert.equal((await replied(e.id, 2)).messages[1].author.name, 'Kiefer', 'the canvas\'s new agent takes unnamed threads')
	step('a new canvas agent leaves threads with their own agent working')

	// What the canvas's chat agent is told about the threads: whose each one is.
	const list = JSON.parse(await toucan('threads'))
	assert.equal(list.find((t) => t.id === a.id).agent.name, 'Edie')
	console.log('ok  thread agents')
} finally {
	server.kill()
	rmSync(tmp, { recursive: true, force: true })
}
