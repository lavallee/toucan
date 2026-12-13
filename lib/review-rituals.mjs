// Pure, deterministic, browser-safe state primitives for async architecture review rituals:
//   - FigJam-style voting dots & reaction stamps (`createVoteStore`)
//   - Quick review timer state machine (`createReviewTimer`)

/** @typedef {'dot' | 'ship' | 'question' | 'risk'} StampKind */
/** @typedef {'human' | 'agent'} ActorKind */
/** @typedef {'2m' | '5m' | '10m' | '15m'} TimerPresetId */
/** @typedef {'idle' | 'running' | 'paused' | 'done'} TimerStatus */

/**
 * @typedef {{
 *   id: string,
 *   actor: string,
 *   actorKind: ActorKind,
 *   targetKey: string,
 *   stamp: StampKind,
 *   seq: number,
 * }} VoteRecord
 */

/**
 * @typedef {{
 *   targetKey: string,
 *   total: number,
 *   byStamp: Record<StampKind, number>,
 *   byActor: Record<string, number>,
 *   byActorKind: Record<ActorKind, number>,
 *   voters: string[],
 *   votes: VoteRecord[],
 * }} TargetTally
 */

/**
 * @typedef {{
 *   targetKey: string,
 *   total: number,
 *   byStamp: Record<StampKind, number>,
 *   byActorKind: Record<ActorKind, number>,
 *   voters: string[],
 * }} LeaderboardEntry
 */

/**
 * @typedef {{
 *   version: 1,
 *   maxVotesPerActor: number,
 *   nextSeq: number,
 *   votes: VoteRecord[],
 * }} SerializedVoteStore
 */

/**
 * @typedef {{
 *   status: TimerStatus,
 *   durationMs: number,
 *   remainingMs: number,
 *   elapsedMs: number,
 *   expired: boolean,
 *   progress: number,
 *   formatted: string,
 *   preset: TimerPresetId | null,
 *   now: number,
 * }} TimerSnapshot
 */

export const DEFAULT_MAX_VOTES_PER_ACTOR = 5

/** @type {readonly StampKind[]} */
export const STAMP_KINDS = Object.freeze(['dot', 'ship', 'question', 'risk'])

/** @type {Readonly<Record<StampKind, Readonly<{ id: StampKind, label: string, glyph: string, tone: string }>>>} */
export const STAMP_PALETTE = Object.freeze({
	dot: Object.freeze({ id: 'dot', label: 'Dot', glyph: '●', tone: 'blue' }),
	ship: Object.freeze({ id: 'ship', label: 'Ship', glyph: '✓', tone: 'emerald' }),
	question: Object.freeze({ id: 'question', label: 'Question', glyph: '?', tone: 'amber' }),
	risk: Object.freeze({ id: 'risk', label: 'Risk', glyph: '!', tone: 'rose' }),
})

/** @type {readonly Readonly<{ id: TimerPresetId, label: string, durationMs: number }>[]} */
export const TIMER_PRESETS = Object.freeze([
	Object.freeze({ id: '2m', label: '2m', durationMs: 2 * 60_000 }),
	Object.freeze({ id: '5m', label: '5m', durationMs: 5 * 60_000 }),
	Object.freeze({ id: '10m', label: '10m', durationMs: 10 * 60_000 }),
	Object.freeze({ id: '15m', label: '15m', durationMs: 15 * 60_000 }),
])

/** @type {Readonly<Record<TimerPresetId, number>>} */
export const TIMER_PRESET_MS = Object.freeze({
	'2m': 2 * 60_000,
	'5m': 5 * 60_000,
	'10m': 10 * 60_000,
	'15m': 15 * 60_000,
})

const compareLex = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** @param {unknown} value @returns {value is StampKind} */
export function isStampKind(value) {
	return typeof value === 'string' && Object.prototype.hasOwnProperty.call(STAMP_PALETTE, value)
}

/** @param {string} actor @returns {ActorKind} */
export function classifyActor(actor) {
	return actor.startsWith('@') ? 'agent' : 'human'
}

/** @param {string} value @param {string} label */
function requireNonEmptyString(value, label) {
	if (typeof value !== 'string' || !value.trim()) {
		throw new Error(`${label} must be a non-empty string`)
	}
	return value.trim()
}

/** @param {number} max */
function validateMaxVotes(max) {
	if (!Number.isInteger(max) || max < 1) {
		throw new RangeError(`maxVotesPerActor must be a positive integer, got ${max}`)
	}
	return max
}

/** @returns {Record<StampKind, number>} */
function emptyStampCounts() {
	return { dot: 0, ship: 0, question: 0, risk: 0 }
}

/** @param {TimerPresetId | number} durationOrPreset */
export function resolvePresetDuration(durationOrPreset) {
	if (typeof durationOrPreset === 'string') {
		if (!Object.prototype.hasOwnProperty.call(TIMER_PRESET_MS, durationOrPreset)) {
			throw new RangeError(`Unknown timer preset "${durationOrPreset}" (expected 2m, 5m, 10m, or 15m)`)
		}
		return {
			durationMs: TIMER_PRESET_MS[/** @type {TimerPresetId} */ (durationOrPreset)],
			preset: /** @type {TimerPresetId} */ (durationOrPreset),
		}
	}
	if (typeof durationOrPreset !== 'number' || !Number.isFinite(durationOrPreset) || durationOrPreset < 1) {
		throw new RangeError(`durationMs must be a finite number >= 1, got ${durationOrPreset}`)
	}
	const rounded = Math.round(durationOrPreset)
	const matched = TIMER_PRESETS.find((p) => p.durationMs === rounded)
	return {
		durationMs: rounded,
		preset: matched ? matched.id : null,
	}
}

/** @param {number} remainingMs */
export function formatRemaining(remainingMs) {
	const clamped = Math.max(0, Number.isFinite(remainingMs) ? remainingMs : 0)
	const totalSeconds = clamped === 0 ? 0 : Math.ceil(clamped / 1000)
	const minutes = Math.floor(totalSeconds / 60)
	const seconds = totalSeconds % 60
	return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

/**
 * Create a deterministic voting dot & reaction stamp store.
 * @param {{ maxVotesPerActor?: number, initialState?: SerializedVoteStore | string }} [options]
 */
export function createVoteStore(options = {}) {
	let maxVotesPerActor = validateMaxVotes(options.maxVotesPerActor ?? DEFAULT_MAX_VOTES_PER_ACTOR)
	/** @type {VoteRecord[]} */
	let votes = []
	let nextSeq = 1

	/** @param {string} actor */
	function countForActor(actor) {
		let count = 0
		for (const v of votes) if (v.actor === actor) count++
		return count
	}

	/** @param {string} targetKey @returns {TargetTally} */
	function buildTargetTally(targetKey) {
		const byStamp = emptyStampCounts()
		/** @type {Map<string, number>} */
		const byActorRaw = new Map()
		/** @type {Record<ActorKind, number>} */
		const byActorKind = { human: 0, agent: 0 }
		/** @type {VoteRecord[]} */
		const matched = []

		for (const v of votes) {
			if (v.targetKey !== targetKey) continue
			matched.push({ ...v })
			byStamp[v.stamp]++
			byActorRaw.set(v.actor, (byActorRaw.get(v.actor) ?? 0) + 1)
			byActorKind[v.actorKind]++
		}

		const voters = [...byActorRaw.keys()].sort(compareLex)
		/** @type {Record<string, number>} */
		const byActor = Object.create(null)
		for (const actor of voters) byActor[actor] = /** @type {number} */ (byActorRaw.get(actor))

		return {
			targetKey,
			total: matched.length,
			byStamp,
			byActor,
			byActorKind,
			voters,
			votes: matched,
		}
	}

	/**
	 * Hydrate store state from a JSON string or serialized object.
	 * @param {SerializedVoteStore | string} input
	 */
	function hydrate(input) {
		const parsed = typeof input === 'string' ? JSON.parse(input) : input
		if (!parsed || typeof parsed !== 'object') {
			throw new Error('Serialized vote store must be an object or JSON string')
		}
		if (parsed.version !== 1) {
			throw new Error(`Unsupported vote store version: ${parsed.version}`)
		}
		const nextMax = validateMaxVotes(parsed.maxVotesPerActor ?? maxVotesPerActor)
		if (!Array.isArray(parsed.votes)) {
			throw new Error('Serialized vote store must include a votes array')
		}

		/** @type {VoteRecord[]} */
		const restored = []
		/** @type {Map<string, number>} */
		const perActor = new Map()
		let highestSeq = 0

		for (const raw of parsed.votes) {
			if (!raw || typeof raw !== 'object') throw new Error('Invalid vote record in serialized store')
			const actor = requireNonEmptyString(raw.actor, 'vote.actor')
			const targetKey = requireNonEmptyString(raw.targetKey, 'vote.targetKey')
			const stamp = raw.stamp ?? 'dot'
			if (!isStampKind(stamp)) throw new Error(`Invalid stamp "${stamp}" in serialized store`)
			const seq = Number.isInteger(raw.seq) && raw.seq > 0 ? raw.seq : highestSeq + 1
			const used = perActor.get(actor) ?? 0
			if (used >= nextMax) {
				throw new Error(`Serialized vote store exceeds maxVotesPerActor (${nextMax}) for actor "${actor}"`)
			}
			perActor.set(actor, used + 1)
			if (seq > highestSeq) highestSeq = seq
			restored.push({
				id: typeof raw.id === 'string' && raw.id ? raw.id : `vote:${seq}`,
				actor,
				actorKind: classifyActor(actor),
				targetKey,
				stamp,
				seq,
			})
		}

		restored.sort((a, b) => a.seq - b.seq)
		maxVotesPerActor = nextMax
		votes = restored
		const parsedNextSeq = Number.isInteger(parsed.nextSeq) ? parsed.nextSeq : 0
		nextSeq = Math.max(highestSeq + 1, parsedNextSeq, 1)
		return store
	}

	const store = {
		get maxVotesPerActor() {
			return maxVotesPerActor
		},

		/**
		 * Cast a voting dot or reaction stamp on a target key.
		 * @param {{ actor: string, targetKey: string, stamp?: StampKind }} params
		 */
		castVote({ actor: rawActor, targetKey: rawTargetKey, stamp = 'dot' }) {
			const actor = requireNonEmptyString(rawActor, 'actor')
			const targetKey = requireNonEmptyString(rawTargetKey, 'targetKey')
			if (!isStampKind(stamp)) {
				throw new RangeError(`Invalid stamp "${stamp}" (expected ${STAMP_KINDS.join(', ')})`)
			}
			const used = countForActor(actor)
			if (used >= maxVotesPerActor) {
				return {
					ok: false,
					reason: 'vote-cap-reached',
					actor,
					remaining: 0,
					maxVotesPerActor,
					vote: null,
				}
			}
			const seq = nextSeq++
			/** @type {VoteRecord} */
			const vote = {
				id: `vote:${seq}`,
				actor,
				actorKind: classifyActor(actor),
				targetKey,
				stamp,
				seq,
			}
			votes.push(vote)
			return {
				ok: true,
				vote: { ...vote },
				remaining: maxVotesPerActor - (used + 1),
				maxVotesPerActor,
			}
		},

		/**
		 * Remove a vote by id or the most recent vote matching actor/targetKey/stamp.
		 * @param {{ id?: string, actor?: string, targetKey?: string, stamp?: StampKind }} [filter]
		 */
		removeVote(filter = {}) {
			const { id, actor: rawActor, targetKey: rawTargetKey, stamp } = filter
			const hasFilter = id !== undefined || rawActor !== undefined || rawTargetKey !== undefined || stamp !== undefined
			if (!hasFilter) {
				return { ok: false, reason: 'missing-filter', removed: null }
			}
			const actor = rawActor !== undefined ? requireNonEmptyString(rawActor, 'actor') : undefined
			const targetKey = rawTargetKey !== undefined ? requireNonEmptyString(rawTargetKey, 'targetKey') : undefined
			if (stamp !== undefined && !isStampKind(stamp)) {
				throw new RangeError(`Invalid stamp "${stamp}" (expected ${STAMP_KINDS.join(', ')})`)
			}

			let index = -1
			for (let i = votes.length - 1; i >= 0; i--) {
				const v = votes[i]
				if (id !== undefined && v.id !== id) continue
				if (actor !== undefined && v.actor !== actor) continue
				if (targetKey !== undefined && v.targetKey !== targetKey) continue
				if (stamp !== undefined && v.stamp !== stamp) continue
				index = i
				break
			}

			if (index === -1) {
				return { ok: false, reason: 'not-found', removed: null }
			}
			const [removed] = votes.splice(index, 1)
			return {
				ok: true,
				removed: { ...removed },
				remaining: maxVotesPerActor - countForActor(removed.actor),
				maxVotesPerActor,
			}
		},

		/**
		 * Inspect vote budget and cast votes for a single actor.
		 * @param {string} rawActor
		 */
		votesForActor(rawActor) {
			const actor = requireNonEmptyString(rawActor, 'actor')
			const actorVotes = votes.filter((v) => v.actor === actor).map((v) => ({ ...v }))
			return {
				actor,
				actorKind: classifyActor(actor),
				used: actorVotes.length,
				remaining: maxVotesPerActor - actorVotes.length,
				maxVotesPerActor,
				votes: actorVotes,
			}
		},

		/**
		 * Tally votes for one targetKey or across all targets.
		 * @param {{ targetKey?: string }} [options]
		 */
		tally(options = {}) {
			if (options && options.targetKey !== undefined) {
				const targetKey = requireNonEmptyString(options.targetKey, 'targetKey')
				return buildTargetTally(targetKey)
			}
			const byStamp = emptyStampCounts()
			/** @type {Record<ActorKind, number>} */
			const byActorKind = { human: 0, agent: 0 }
			const keys = new Set()
			for (const v of votes) {
				byStamp[v.stamp]++
				byActorKind[v.actorKind]++
				keys.add(v.targetKey)
			}
			const sortedKeys = [...keys].sort(compareLex)
			/** @type {Record<string, TargetTally>} */
			const targets = Object.create(null)
			for (const key of sortedKeys) targets[key] = buildTargetTally(key)
			return {
				total: votes.length,
				byStamp,
				byActorKind,
				targets,
			}
		},

		/**
		 * Deterministic leaderboard ordered by total votes, then dot/ship counts, unique voters, and targetKey.
		 * @param {{ stamp?: StampKind, limit?: number }} [options]
		 * @returns {LeaderboardEntry[]}
		 */
		leaderboard(options = {}) {
			const { stamp, limit } = options
			if (stamp !== undefined && !isStampKind(stamp)) {
				throw new RangeError(`Invalid stamp "${stamp}" (expected ${STAMP_KINDS.join(', ')})`)
			}
			if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
				throw new RangeError(`limit must be a positive integer, got ${limit}`)
			}

			/** @type {Map<string, { total: number, byStamp: Record<StampKind, number>, byActorKind: Record<ActorKind, number>, voters: Set<string> }>} */
			const buckets = new Map()
			for (const v of votes) {
				if (stamp !== undefined && v.stamp !== stamp) continue
				let bucket = buckets.get(v.targetKey)
				if (!bucket) {
					bucket = {
						total: 0,
						byStamp: emptyStampCounts(),
						byActorKind: { human: 0, agent: 0 },
						voters: new Set(),
					}
					buckets.set(v.targetKey, bucket)
				}
				bucket.total++
				bucket.byStamp[v.stamp]++
				bucket.byActorKind[v.actorKind]++
				bucket.voters.add(v.actor)
			}

			/** @type {LeaderboardEntry[]} */
			const entries = []
			for (const [targetKey, bucket] of buckets.entries()) {
				entries.push({
					targetKey,
					total: bucket.total,
					byStamp: bucket.byStamp,
					byActorKind: bucket.byActorKind,
					voters: [...bucket.voters].sort(compareLex),
				})
			}

			entries.sort((a, b) => {
				if (b.total !== a.total) return b.total - a.total
				if (b.byStamp.dot !== a.byStamp.dot) return b.byStamp.dot - a.byStamp.dot
				if (b.byStamp.ship !== a.byStamp.ship) return b.byStamp.ship - a.byStamp.ship
				if (b.voters.length !== a.voters.length) return b.voters.length - a.voters.length
				return compareLex(a.targetKey, b.targetKey)
			})

			return limit !== undefined ? entries.slice(0, limit) : entries
		},

		/**
		 * Clear all votes, or only votes matching targetKey and/or actor.
		 * @param {{ targetKey?: string, actor?: string }} [filter]
		 */
		clear(filter = {}) {
			const before = votes.length
			const actor = filter.actor !== undefined ? requireNonEmptyString(filter.actor, 'actor') : undefined
			const targetKey = filter.targetKey !== undefined ? requireNonEmptyString(filter.targetKey, 'targetKey') : undefined
			if (actor === undefined && targetKey === undefined) {
				votes = []
				return before
			}
			votes = votes.filter((v) => {
				if (actor !== undefined && v.actor !== actor) return true
				if (targetKey !== undefined && v.targetKey !== targetKey) return true
				return false
			})
			return before - votes.length
		},

		/** @returns {SerializedVoteStore} */
		toJSON() {
			return {
				version: 1,
				maxVotesPerActor,
				nextSeq,
				votes: votes.map((v) => ({ ...v })),
			}
		},

		serialize() {
			return JSON.stringify(store.toJSON())
		},

		hydrate,
	}

	if (options.initialState !== undefined) {
		hydrate(options.initialState)
	}

	return store
}

/**
 * Convenience helper to construct a vote store directly from serialized JSON or object.
 * @param {SerializedVoteStore | string} input
 */
export function hydrateVoteStore(input) {
	return createVoteStore({ initialState: input })
}

/**
 * Create a deterministic quick review timer state machine with injectable clock.
 * @param {{ now?: () => number, defaultDurationMs?: number }} [options]
 */
export function createReviewTimer(options = {}) {
	const clock = options.now ?? (() => Date.now())
	const defaultDurationMs = options.defaultDurationMs ?? TIMER_PRESET_MS['5m']

	/** @type {TimerStatus} */
	let status = 'idle'
	let durationMs = 0
	let remainingMs = 0
	/** @type {number | null} */
	let startedAt = null
	/** @type {number | null} */
	let endAt = null
	/** @type {TimerPresetId | null} */
	let preset = null

	/** @param {number} [atNow] */
	function readClock(atNow) {
		const t = atNow === undefined ? clock() : atNow
		if (typeof t !== 'number' || !Number.isFinite(t)) {
			throw new RangeError(`Timer clock must return a finite number, got ${t}`)
		}
		return t
	}

	/** @param {number} atNow */
	function sync(atNow) {
		if (status === 'running' && endAt !== null) {
			const rem = Math.min(durationMs, Math.max(0, endAt - atNow))
			remainingMs = rem
			if (rem === 0) {
				status = 'done'
				endAt = null
			}
		}
	}

	/**
	 * Compute the current deterministic timer snapshot at `atNow` (or injectable clock).
	 * @param {number} [atNow]
	 * @returns {TimerSnapshot}
	 */
	function snapshot(atNow) {
		const t = readClock(atNow)
		sync(t)
		const rem = status === 'done' ? 0 : Math.min(durationMs, Math.max(0, remainingMs))
		const elapsedMs = durationMs > 0 ? Math.max(0, Math.min(durationMs, durationMs - rem)) : 0
		const progress = durationMs > 0 ? Math.min(1, Math.max(0, elapsedMs / durationMs)) : 0
		return {
			status,
			durationMs,
			remainingMs: rem,
			elapsedMs,
			expired: status === 'done' && rem === 0,
			progress,
			formatted: formatRemaining(rem),
			preset,
			now: t,
		}
	}

	return {
		/**
		 * Start (or restart) the timer with a preset ('2m' | '5m' | '10m' | '15m') or durationMs.
		 * @param {TimerPresetId | number} [durationOrPreset]
		 * @param {number} [atNow]
		 */
		start(durationOrPreset = defaultDurationMs, atNow) {
			const t = readClock(atNow)
			const resolved = resolvePresetDuration(durationOrPreset)
			status = 'running'
			durationMs = resolved.durationMs
			remainingMs = resolved.durationMs
			startedAt = t
			endAt = t + resolved.durationMs
			preset = resolved.preset
			return snapshot(t)
		},

		/**
		 * Pause a running timer. If it already expired by `atNow`, transitions to 'done'.
		 * @param {number} [atNow]
		 */
		pause(atNow) {
			const t = readClock(atNow)
			sync(t)
			if (status === 'running') {
				status = 'paused'
				endAt = null
			}
			return snapshot(t)
		},

		/**
		 * Resume a paused timer.
		 * @param {number} [atNow]
		 */
		resume(atNow) {
			const t = readClock(atNow)
			if (status === 'paused' && remainingMs > 0) {
				status = 'running'
				startedAt = t
				endAt = t + remainingMs
			}
			return snapshot(t)
		},

		/**
		 * Add (or subtract) milliseconds. Adding positive time to a 'done' timer resumes it.
		 * @param {number} deltaMs
		 * @param {number} [atNow]
		 */
		addTime(deltaMs, atNow) {
			if (typeof deltaMs !== 'number' || !Number.isFinite(deltaMs)) {
				throw new RangeError(`deltaMs must be a finite number, got ${deltaMs}`)
			}
			const t = readClock(atNow)
			sync(t)
			const delta = Math.round(deltaMs)
			if (status === 'running') {
				const nextRem = Math.max(0, remainingMs + delta)
				durationMs = Math.max(nextRem, durationMs + delta)
				if (nextRem === 0) {
					status = 'done'
					remainingMs = 0
					endAt = null
				} else {
					remainingMs = nextRem
					endAt = t + nextRem
				}
			} else if (status === 'paused') {
				const nextRem = Math.max(0, remainingMs + delta)
				durationMs = Math.max(nextRem, durationMs + delta)
				if (nextRem === 0) {
					status = 'done'
					remainingMs = 0
				} else {
					remainingMs = nextRem
				}
			} else if (status === 'done') {
				if (delta > 0) {
					status = 'running'
					remainingMs = delta
					durationMs += delta
					startedAt = t
					endAt = t + delta
				}
			} else if (status === 'idle') {
				const nextDur = Math.max(0, durationMs + delta)
				durationMs = nextDur
				remainingMs = nextDur
			}
			return snapshot(t)
		},

		/**
		 * Reset the timer back to 'idle' (optionally primed with a preset or durationMs).
		 * @param {TimerPresetId | number} [nextDurationOrPreset]
		 * @param {number} [atNow]
		 */
		reset(nextDurationOrPreset, atNow) {
			const t = readClock(atNow)
			status = 'idle'
			startedAt = null
			endAt = null
			if (nextDurationOrPreset !== undefined) {
				const resolved = resolvePresetDuration(nextDurationOrPreset)
				durationMs = resolved.durationMs
				remainingMs = resolved.durationMs
				preset = resolved.preset
			} else {
				durationMs = 0
				remainingMs = 0
				preset = null
			}
			return snapshot(t)
		},

		snapshot,
	}
}
