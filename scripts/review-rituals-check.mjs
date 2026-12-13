// Deterministic regression checks for lib/review-rituals.mjs:
//   - voting dots & reaction stamps (per-actor caps for human + @agents, tally, leaderboard, JSON round-trip)
//   - quick review timer state machine (presets, injectable clock, start/pause/resume/addTime/expire/reset)
//   node scripts/review-rituals-check.mjs
import assert from 'node:assert/strict'
import {
	DEFAULT_MAX_VOTES_PER_ACTOR,
	STAMP_KINDS,
	STAMP_PALETTE,
	TIMER_PRESETS,
	TIMER_PRESET_MS,
	createReviewTimer,
	createVoteStore,
	formatRemaining,
	hydrateVoteStore,
} from '../lib/review-rituals.mjs'

// 1. Palette & defaults determinism
assert.equal(DEFAULT_MAX_VOTES_PER_ACTOR, 5)
assert.deepEqual([...STAMP_KINDS], ['dot', 'ship', 'question', 'risk'])
for (const kind of STAMP_KINDS) {
	assert.equal(STAMP_PALETTE[kind].id, kind)
	assert.ok(STAMP_PALETTE[kind].glyph.length > 0)
}
assert.deepEqual(
	TIMER_PRESETS.map((p) => [p.id, p.durationMs]),
	[
		['2m', 120_000],
		['5m', 300_000],
		['10m', 600_000],
		['15m', 900_000],
	],
)
assert.equal(TIMER_PRESET_MS['5m'], 300_000)

// 2. Per-actor vote caps (human and multi-agent actors)
{
	const store = createVoteStore({ maxVotesPerActor: 3 })
	assert.equal(store.maxVotesPerActor, 3)

	// Human casts 3 votes across targets
	const h1 = store.castVote({ actor: 'human', targetKey: 'frame:auth', stamp: 'dot' })
	const h2 = store.castVote({ actor: 'human', targetKey: 'frame:auth', stamp: 'ship' })
	const h3 = store.castVote({ actor: 'human', targetKey: 'frame:billing', stamp: 'question' })
	assert.equal(h1.ok, true)
	assert.equal(h1.vote.actorKind, 'human')
	assert.equal(h1.remaining, 2)
	assert.equal(h2.remaining, 1)
	assert.equal(h3.remaining, 0)

	// 4th human vote hits cap
	const h4 = store.castVote({ actor: 'human', targetKey: 'frame:cache', stamp: 'risk' })
	assert.equal(h4.ok, false)
	assert.equal(h4.reason, 'vote-cap-reached')
	assert.equal(h4.remaining, 0)
	assert.equal(h4.vote, null)

	// Independent @agent actors each get their own full cap
	for (const agent of ['@architect', '@security']) {
		for (let i = 0; i < 3; i++) {
			const r = store.castVote({ actor: agent, targetKey: `frame:svc-${i}`, stamp: i === 2 ? 'risk' : 'dot' })
			assert.equal(r.ok, true)
			assert.equal(r.vote.actorKind, 'agent')
			assert.equal(r.remaining, 2 - i)
		}
		const over = store.castVote({ actor: agent, targetKey: 'frame:extra', stamp: 'dot' })
		assert.equal(over.ok, false)
		assert.equal(over.reason, 'vote-cap-reached')
	}

	// Removing a vote frees capacity for that actor only
	const removed = store.removeVote({ actor: 'human', targetKey: 'frame:auth', stamp: 'ship' })
	assert.equal(removed.ok, true)
	assert.equal(removed.removed.id, h2.vote.id)
	assert.equal(removed.remaining, 1)

	const h5 = store.castVote({ actor: 'human', targetKey: 'frame:cache', stamp: 'risk' })
	assert.equal(h5.ok, true)
	assert.equal(h5.remaining, 0)

	// Remove by exact vote id
	const removedById = store.removeVote({ id: h5.vote.id })
	assert.equal(removedById.ok, true)
	assert.equal(removedById.removed.targetKey, 'frame:cache')
	assert.equal(store.removeVote({ id: 'vote:9999' }).ok, false)

	// Validation errors
	assert.throws(() => createVoteStore({ maxVotesPerActor: 0 }), RangeError)
	assert.throws(() => store.castVote({ actor: '', targetKey: 'frame:a', stamp: 'dot' }), /actor/)
	assert.throws(() => store.castVote({ actor: 'human', targetKey: '   ', stamp: 'dot' }), /targetKey/)
	assert.throws(() => store.castVote({ actor: 'human', targetKey: 'frame:a', stamp: 'bogus' }), RangeError)
}

// 3. Tallying & deterministic leaderboard ordering
{
	const store = createVoteStore() // default maxVotesPerActor = 5

	// frame:beta -> 3 votes (2 dot, 1 ship) from 2 actors
	store.castVote({ actor: 'human', targetKey: 'frame:beta', stamp: 'dot' })
	store.castVote({ actor: '@architect', targetKey: 'frame:beta', stamp: 'dot' })
	store.castVote({ actor: '@architect', targetKey: 'frame:beta', stamp: 'ship' })

	// frame:alpha -> 3 votes (1 dot, 2 ship) from 3 actors (loses tie to beta on dot count)
	store.castVote({ actor: 'human', targetKey: 'frame:alpha', stamp: 'dot' })
	store.castVote({ actor: '@architect', targetKey: 'frame:alpha', stamp: 'ship' })
	store.castVote({ actor: '@security', targetKey: 'frame:alpha', stamp: 'ship' })

	// frame:delta -> 2 votes (1 dot, 1 risk) from 2 actors
	store.castVote({ actor: 'human', targetKey: 'frame:delta', stamp: 'dot' })
	store.castVote({ actor: '@security', targetKey: 'frame:delta', stamp: 'risk' })

	// frame:gamma -> 2 votes (1 dot, 1 risk) from 1 actor (loses tie to delta on unique voter count)
	store.castVote({ actor: '@reviewer', targetKey: 'frame:gamma', stamp: 'dot' })
	store.castVote({ actor: '@reviewer', targetKey: 'frame:gamma', stamp: 'risk' })

	// frame:zeta and frame:aardvark -> identical 1 dot from 1 actor (lexicographic tie-break)
	store.castVote({ actor: '@reviewer', targetKey: 'frame:zeta', stamp: 'dot' })
	store.castVote({ actor: '@reviewer', targetKey: 'frame:aardvark', stamp: 'dot' })

	const betaTally = store.tally({ targetKey: 'frame:beta' })
	assert.equal(betaTally.total, 3)
	assert.deepEqual(betaTally.byStamp, { dot: 2, ship: 1, question: 0, risk: 0 })
	assert.deepEqual(betaTally.byActor, Object.assign(Object.create(null), { '@architect': 2, human: 1 }))
	assert.deepEqual(betaTally.byActorKind, { human: 1, agent: 2 })
	assert.deepEqual(betaTally.voters, ['@architect', 'human'])

	const allTally = store.tally()
	assert.equal(allTally.total, 12)
	assert.equal(allTally.byActorKind.human, 3)
	assert.equal(allTally.byActorKind.agent, 9)
	assert.equal(Object.keys(allTally.targets).length, 6)

	const board = store.leaderboard()
	assert.deepEqual(
		board.map((e) => e.targetKey),
		['frame:beta', 'frame:alpha', 'frame:delta', 'frame:gamma', 'frame:aardvark', 'frame:zeta'],
	)

	// Stamp-filtered + limited leaderboard
	const shipBoard = store.leaderboard({ stamp: 'ship', limit: 1 })
	assert.equal(shipBoard.length, 1)
	assert.equal(shipBoard[0].targetKey, 'frame:alpha')
	assert.equal(shipBoard[0].total, 2)

	// 4. JSON serialization & hydration round-trip
	const json = store.serialize()
	const restored = hydrateVoteStore(json)
	assert.deepEqual(restored.toJSON(), store.toJSON())
	assert.deepEqual(restored.leaderboard(), store.leaderboard())
	assert.deepEqual(restored.tally({ targetKey: 'frame:beta' }), betaTally)

	// Continuing to cast after hydration keeps monotonic unique IDs and enforces remaining budget
	const next = restored.castVote({ actor: 'human', targetKey: 'frame:beta', stamp: 'question' })
	assert.equal(next.ok, true)
	assert.equal(next.vote.seq, 13)
	assert.equal(next.vote.id, 'vote:13')
	assert.equal(next.remaining, 1)

	// Reject malformed or cap-violating serialized state
	assert.throws(() => hydrateVoteStore(JSON.stringify({ version: 99, maxVotesPerActor: 5, votes: [] })), /version/)
	assert.throws(
		() =>
			hydrateVoteStore({
				version: 1,
				maxVotesPerActor: 1,
				nextSeq: 3,
				votes: [
					{ id: 'vote:1', actor: 'human', actorKind: 'human', targetKey: 'a', stamp: 'dot', seq: 1 },
					{ id: 'vote:2', actor: 'human', actorKind: 'human', targetKey: 'b', stamp: 'dot', seq: 2 },
				],
			}),
		/exceeds maxVotesPerActor/,
	)
}

// 5. Quick review timer state machine (injectable clock)
{
	let now = 1_000_000
	const timer = createReviewTimer({ now: () => now })

	// Initial idle snapshot
	const s0 = timer.snapshot()
	assert.equal(s0.status, 'idle')
	assert.equal(s0.remainingMs, 0)
	assert.equal(s0.expired, false)
	assert.equal(s0.formatted, '00:00')

	// Start with preset '2m' (120_000 ms)
	const s1 = timer.start('2m')
	assert.equal(s1.status, 'running')
	assert.equal(s1.preset, '2m')
	assert.equal(s1.durationMs, 120_000)
	assert.equal(s1.remainingMs, 120_000)
	assert.equal(s1.formatted, '02:00')

	// Advance 30s
	now += 30_000
	const s2 = timer.snapshot()
	assert.equal(s2.status, 'running')
	assert.equal(s2.remainingMs, 90_000)
	assert.equal(s2.elapsedMs, 30_000)
	assert.equal(s2.formatted, '01:30')

	// Pause and advance clock 60s -> remainingMs must not change
	const s3 = timer.pause()
	assert.equal(s3.status, 'paused')
	assert.equal(s3.remainingMs, 90_000)
	now += 60_000
	const s4 = timer.snapshot()
	assert.equal(s4.status, 'paused')
	assert.equal(s4.remainingMs, 90_000)
	assert.equal(s4.expired, false)

	// Add 30s while paused -> 120_000 ms remaining
	const s5 = timer.addTime(30_000)
	assert.equal(s5.status, 'paused')
	assert.equal(s5.remainingMs, 120_000)
	assert.equal(s5.formatted, '02:00')

	// Resume and advance 119.5s -> 500ms left, formatted '00:01', not expired
	const s6 = timer.resume()
	assert.equal(s6.status, 'running')
	now += 119_500
	const s7 = timer.snapshot()
	assert.equal(s7.status, 'running')
	assert.equal(s7.remainingMs, 500)
	assert.equal(s7.expired, false)
	assert.equal(s7.formatted, '00:01')

	// Advance past end -> expires to 'done'
	now += 1_000
	const s8 = timer.snapshot()
	assert.equal(s8.status, 'done')
	assert.equal(s8.remainingMs, 0)
	assert.equal(s8.expired, true)
	assert.equal(s8.progress, 1)
	assert.equal(s8.formatted, '00:00')

	// Adding time to an expired timer revives it into 'running'
	const s9 = timer.addTime(60_000)
	assert.equal(s9.status, 'running')
	assert.equal(s9.remainingMs, 60_000)
	assert.equal(s9.expired, false)
	assert.equal(s9.formatted, '01:00')

	// Calling pause() after the clock has already passed end transitions to 'done'
	now += 70_000
	const s10 = timer.pause()
	assert.equal(s10.status, 'done')
	assert.equal(s10.remainingMs, 0)
	assert.equal(s10.expired, true)

	// Reset back to idle (blank and primed with '10m')
	const s11 = timer.reset()
	assert.equal(s11.status, 'idle')
	assert.equal(s11.remainingMs, 0)
	assert.equal(s11.durationMs, 0)
	assert.equal(s11.preset, null)

	const s12 = timer.reset('10m')
	assert.equal(s12.status, 'idle')
	assert.equal(s12.preset, '10m')
	assert.equal(s12.durationMs, 600_000)
	assert.equal(s12.remainingMs, 600_000)
	assert.equal(s12.formatted, '10:00')

	// Direct snapshot(explicitNow) without mutating clock
	const t2 = createReviewTimer({ now: () => 0 })
	t2.start('15m', 1000)
	assert.equal(t2.snapshot(1000 + 900_000).status, 'done')
	assert.equal(formatRemaining(0), '00:00')
	assert.equal(formatRemaining(1), '00:01')
	assert.equal(formatRemaining(61_000), '01:01')
	assert.throws(() => t2.start('99m'), RangeError)
	assert.throws(() => t2.start(0), RangeError)
	assert.throws(() => t2.start(0.4), RangeError)

	// Backward clock jump clamps remainingMs to [0, durationMs]
	let jumpNow = 10_000
	const jumpTimer = createReviewTimer({ now: () => jumpNow })
	jumpTimer.start(60_000)
	jumpNow = 5_000 // backward jump by 5s
	const backSnap = jumpTimer.snapshot()
	assert.equal(backSnap.remainingMs, 60_000, 'backward clock jump must clamp remainingMs to durationMs')
	assert.equal(backSnap.elapsedMs, 0)
	assert.equal(backSnap.progress, 0)
}

// 6. Prototype-safe tally() for actor: 'toString' and targetKey: '__proto__'
{
	const store = createVoteStore()
	const r1 = store.castVote({ actor: 'toString', targetKey: '__proto__', stamp: 'dot' })
	const r2 = store.castVote({ actor: 'toString', targetKey: '__proto__', stamp: 'ship' })
	assert.equal(r1.ok, true)
	assert.equal(r2.ok, true)

	const targetTally = store.tally({ targetKey: '__proto__' })
	assert.equal(Object.getPrototypeOf(targetTally.byActor), null, 'byActor must have null prototype')
	assert.equal(targetTally.byActor.toString, 2, 'actor "toString" must tally as integer 2, not function string')
	assert.equal(typeof targetTally.byActor.toString, 'number')

	const all = store.tally()
	assert.equal(Object.getPrototypeOf(all.targets), null, 'targets must have null prototype')
	assert.equal(Object.hasOwn(all.targets, '__proto__'), true, '"__proto__" must be stored as an own property')
	assert.equal(all.targets['__proto__'].total, 2)
	assert.equal(all.targets['__proto__'].byActor.toString, 2)
	assert.equal(({}).total, undefined, 'Object.prototype must remain unpolluted')
}

console.log('ok  review-rituals')
