// Checks for server/threads.mjs: the life of a thread, what it says it's attached to, and bringing notes in.
//   node scripts/threads-check.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as threads from '../server/threads.mjs'

const dir = mkdtempSync(join(tmpdir(), 'toucan-threads-'))
const marc = { kind: 'person', name: 'Marc' }
const tg = {
	groups: [{ key: 'core', label: 'Core', box: { x: 0, y: 0, w: 500, h: 300 } }],
	nodes: [
		{ key: 'orders', text: 'Orders', box: { x: 10, y: 10, w: 100, h: 50 } },
		{ key: 'db', text: 'Postgres', box: { x: 400, y: 10, w: 100, h: 50 } },
	],
	edges: [{ key: 'edge:orders->db', from: 'orders', to: 'db' }],
}
try {
	assert.deepEqual(threads.list(dir, 'c'), [], 'no threads yet')
	assert.throws(() => threads.create(dir, 'c', { anchor: {}, author: marc, text: 'hi' }), threads.Invalid)
	assert.throws(() => threads.create(dir, 'c', { anchor: { region: { x: 0, y: 0, w: 'big', h: 1 } }, author: marc, text: 'hi' }), threads.Invalid)
	assert.throws(() => threads.create(dir, 'c', { anchor: { shapes: ['a'] }, author: marc, text: '  ' }), threads.Invalid, 'something must be said')

	const one = threads.create(dir, 'c', { anchor: { shapes: ['orders'], box: { x: 10, y: 10, w: 100, h: 50 } }, author: marc, text: 'why this?' })
	assert.deepEqual([one.id, one.status, one.messages[0].author.name], [1, 'open', 'Marc'])
	const back = threads.reply(dir, 'c', 1, { author: { kind: 'agent' }, text: 'Because.' })
	assert.deepEqual(back.messages.map((m) => m.author.kind), ['person', 'agent'])
	assert.equal(back.messages[1].author.name, 'Agent')

	const closed = threads.close(dir, 'c', 1, { by: marc })
	assert.deepEqual([closed.status, closed.closed.by.name], ['closed', 'Marc'])
	const again = threads.reply(dir, 'c', 1, { author: marc, text: 'one more thing' })
	assert.equal(again.status, 'open', 'saying something in a closed thread opens it again')
	assert.equal(again.closed, undefined)
	assert.equal(threads.close(dir, 'c', 1, { by: { kind: 'agent' }, reply: 'Done.' }).messages.at(-1).text, 'Done.', 'a closing word')
	assert.equal(threads.reopen(dir, 'c', 1).status, 'open')
	assert.throws(() => threads.reply(dir, 'c', 99, { author: marc, text: 'x' }), threads.NotFound)

	// What it's attached to.
	assert.equal(threads.anchorLine(one, tg), 'on orders ("Orders")')
	assert.match(threads.anchorLine({ anchor: { shapes: ['q'] } }, { nodes: [{ key: 'q', text: 'Q', meta: { detail: 'the passage' } }] }), /its detail reads: the passage/, 'an agent is told the detail behind a box')
	assert.match(threads.anchorLine({ anchor: { shapes: ['img'], box: { x: 5, y: 6, w: 1, h: 1 } } }, tg), /it was at 5,6/)
	assert.equal(threads.anchorLine({ anchor: { shapes: ['gone', 'edge:orders->db'] } }, tg), 'on gone (not listed: a drawing or image, or since removed), the arrow orders -> db')
	const region = threads.create(dir, 'c', { anchor: { region: { x: 380, y: 0, w: 200, h: 100 } }, author: marc, text: 'too crowded' })
	assert.equal(region.id, 2)
	const d = threads.describeAnchor(region, tg)
	assert.deepEqual(d.inside.map((s) => s.key), ['db'], 'a region knows what is in it, and not the frame around it')
	assert.match(threads.anchorLine(region, tg), /^on the region 380,0 200x100, around db \("Postgres"\)$/)
	assert.match(threads.anchorLine({ anchor: { region: { x: 900, y: 900, w: 10, h: 10 } } }, tg), /nothing in it yet/)

	// A thread's conversation is told only what it hasn't been told, whoever said it.
	const fresh = threads.create(dir, 'p', { anchor: { shapes: ['orders'] }, author: marc, text: 'first' })
	assert.ok(threads.promptFor(fresh, tg).includes('Marc: first'))
	threads.markSeen(dir, 'p', fresh.id)
	const steer = threads.reply(dir, 'p', fresh.id, { author: marc, text: 'and also' })
	const steered = threads.promptFor(steer, tg)
	assert.ok(steered.includes('Marc: and also') && !steered.includes('first'), 'a steer does not repeat what it already has')
	threads.markSeen(dir, 'p', fresh.id)
	assert.ok(threads.promptFor(threads.agentAnswered(dir, 'p', fresh.id, 'Done it.'), tg).includes('Nothing new'), 'its own words count as seen')
	assert.deepEqual(threads.agentOutcome('Fixed.'), { text: 'Fixed.', outcome: 'finished' })
	assert.deepEqual(threads.agentOutcome('Which option?\n\n[needs-human-input]\n'), { text: 'Which option?', outcome: 'needs-input' })
	assert.deepEqual(threads.agentOutcome('[needs-human-input]'), { text: '', outcome: 'finished' })
	const asked = threads.agentOutcome('Which option?\n[needs-human-input]')
	threads.agentAnswered(dir, 'p', fresh.id, asked.text, 'Agent', asked.outcome)
	assert.equal(threads.get(dir, 'p', fresh.id).messages.at(-1).outcome, 'needs-input', 'the outcome survives a fresh read')
	const askedByCli = threads.reply(dir, 'p', fresh.id, { author: { kind: 'agent' }, text: 'Which one?', needsInput: true })
	assert.equal(askedByCli.messages.at(-1).outcome, 'needs-input')
	const fromChat = threads.reply(dir, 'p', fresh.id, { author: { kind: 'agent' }, text: 'The main chat renamed it.' })
	assert.ok(threads.promptFor(threads.reply(dir, 'p', fresh.id, { author: marc, text: 'yes, do that' }), tg).includes('Agent: The main chat renamed it.\nMarc: yes'), 'what another agent said in the thread reaches it')
	assert.ok(threads.promptFor(fromChat, tg).includes('The main chat renamed it'))
	const cliAsk = threads.create(dir, 'p', { anchor: { shapes: ['orders'] }, author: { kind: 'agent' }, text: 'check this' })
	assert.ok(threads.promptFor(cliAsk, tg).includes('Agent: check this'), 'a request from an agent is still a request')

	// A turn ending doesn't reopen what was closed while it ran.
	const during = threads.create(dir, 'p', { anchor: { shapes: ['orders'] }, author: marc, text: 'fix and close' })
	threads.close(dir, 'p', during.id, { by: { kind: 'agent' } })
	assert.equal(threads.agentAnswered(dir, 'p', during.id, 'Fixed.').status, 'closed')

	// Bulk close uses the current work and message count. A retry cannot close any additional thread.
	const add = (text) => threads.create(dir, 'bulk', { anchor: { shapes: ['orders'] }, author: marc, text })
	const complete = threads.agentAnswered(dir, 'bulk', add('finish').id, 'Done.')
	const idle = add('idle')
	const working = threads.agentAnswered(dir, 'bulk', add('continue').id, 'Done before.')
	const approval = add('approval')
	const question = threads.agentAnswered(dir, 'bulk', add('question').id, 'Which option?', 'Agent', 'needs-input')
	const changed = add('new replies')
	const targets = threads.list(dir, 'bulk').map((t) => ({ id: t.id, messages: t.messages.length }))
	threads.reply(dir, 'bulk', changed.id, { author: marc, text: 'New information.' })
	const withWork = (t) => ({ ...t, working: t.id === working.id, approval: t.id === approval.id })
	const closeMany = (mode) => threads.closeMany(dir, 'bulk', { by: marc, mode, targets }, withWork)
	assert.throws(() => closeMany('all'), threads.Invalid)
	assert.equal(closeMany('finished'), 1)
	assert.equal(threads.get(dir, 'bulk', complete.id).closed.by.name, 'Marc')
	assert.equal(closeMany('inactive'), 1)
	assert.equal(closeMany('inactive'), 0)
	assert.deepEqual(threads.list(dir, 'bulk').filter((t) => t.status === 'open').map((t) => t.id), [working.id, approval.id, question.id, changed.id])
	assert.equal(threads.reopen(dir, 'bulk', idle.id).messages[0].text, 'idle')

	// Notes come in once: open ones open, resolved ones closed with their reply.
	const withNotes = {
		nodes: [
			...tg.nodes,
			{ key: 'n1', text: 'look here', style: { geo: 'note' }, box: { x: 0, y: 0, w: 200, h: 200 } },
			{ key: 'n2', text: 'old\n↳ done', style: { geo: 'note' }, box: { x: 300, y: 0, w: 200, h: 200 }, meta: { noteText: 'old', reply: 'done', resolved: '2026-11-02T00:00:00Z' } },
		],
	}
	assert.deepEqual(threads.adoptableNotes(dir, 'n', withNotes).map((n) => n.key), ['n1', 'n2'])
	const adopted = threads.adoptNotes(dir, 'n', withNotes)
	assert.deepEqual(adopted.map((t) => t.status), ['open', 'closed'])
	assert.deepEqual(adopted[1].messages.map((m) => m.author.kind), ['person', 'agent'], 'a person wrote the note, the agent replied')
	assert.deepEqual(adopted[1].messages.map((m) => m.text), ['old', 'done'], 'the note text without its reply, then the reply')
	assert.deepEqual(threads.adoptNotes(dir, 'n', withNotes), [], 'only once')
	assert.equal(threads.transcript(adopted[1]), 'Sticky note: old\nAgent: done')

	// Several agents on one canvas: "@name" picks a thread's own agent; a later one hands it over.
	const roster = [
		{ ref: 'agog/kiefer', id: 'kiefer', name: 'Kiefer' },
		{ ref: 'agog/sloan', id: 'sloan', name: 'Sloan', color: 'blue' },
		{ ref: 'agog/edie', id: 'edie', name: 'Edie' },
		{ ref: 'local/twin', id: 'twin', name: 'Twin' },
		{ ref: 'agog/twin', id: 'twin', name: 'Twin' },
	]
	const who = (text) => threads.mentionedAgent(text, roster)?.ref ?? null
	assert.equal(who('get the pickups report to david\n@kiefer'), 'agog/kiefer', 'on its own line')
	assert.equal(who('something useful @Sloan'), 'agog/sloan', 'by name, any case')
	assert.deepEqual(threads.mentionedAgent('@sloan', roster), { ref: 'agog/sloan', name: 'Sloan', color: 'blue' })
	assert.equal(who('(@edie) and @kiefer'), 'agog/edie', 'the first one named')
	assert.equal(who('@calvin please, then @edie'), 'agog/edie', 'a handle nobody has is passed over')
	assert.equal(who('mail marc@kiefer.com or see a/@kiefer'), null, 'not an address or a path')
	assert.equal(who('@twin'), null, 'two sources share it: not guessed')
	assert.equal(who('@agog/twin'), 'agog/twin', 'a whole ref settles it')
	assert.equal(who('nobody here'), null)
	assert.throws(() => threads.create(dir, 'a', { anchor: { shapes: ['orders'] }, author: marc, text: 'x', agent: { ref: '../x' } }), threads.Invalid)

	const mine = threads.create(dir, 'a', { anchor: { shapes: ['orders'] }, author: marc, text: 'report @kiefer', agent: threads.mentionedAgent('report @kiefer', roster) })
	assert.deepEqual(mine.agent, { ref: 'agog/kiefer', name: 'Kiefer' })
	threads.markSeen(dir, 'a', mine.id)
	threads.agentAnswered(dir, 'a', mine.id, 'Drafted it.', 'Kiefer')
	assert.equal(threads.get(dir, 'a', mine.id).messages.at(-1).author.name, 'Kiefer')
	assert.equal(threads.assign(dir, 'a', mine.id, { ref: 'agog/kiefer', name: 'Kiefer' }).seen, 2, 'the same agent again changes nothing')
	const handed = threads.assign(dir, 'a', mine.id, { ref: 'agog/edie', name: 'Edie' })
	assert.deepEqual([handed.agent.name, handed.seen], ['Edie', 0], 'a new agent hears the whole thread')
	assert.ok(threads.promptFor(handed, tg).includes('Marc: report @kiefer\nKiefer: Drafted it.'))
	assert.equal(threads.assign(dir, 'a', mine.id, null).agent, undefined, 'back to the canvas\'s agent')

	const tagged = { nodes: [{ key: 't1', text: 'testing data\n@edie', style: { geo: 'note' }, box: { x: 0, y: 0, w: 200, h: 200 } }, { key: 't2', text: 'untagged', style: { geo: 'note' }, box: { x: 300, y: 0, w: 200, h: 200 } }] }
	const brought = threads.adoptNotes(dir, 'tagged', tagged, undefined, (text) => threads.mentionedAgent(text, roster))
	assert.deepEqual(brought.map((t) => t.agent?.name ?? null), ['Edie', null], 'a note that names an agent comes in as its thread')
	console.log('ok  threads')
} finally {
	rmSync(dir, { recursive: true, force: true })
}
