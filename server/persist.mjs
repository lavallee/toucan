// Bounded, debounced disk writer that coalesces rapid bursts and skips identical writes.
import { createHash } from 'node:crypto'

export const payloadDigest = (data) => createHash('sha256').update(data).digest('hex')

/**
 * Coalesces rapid `schedule()` calls into a single write after `debounceMs` of quiet,
 * bounded by `maxWaitMs` so sustained bursts still checkpoint to disk.
 * Compares SHA-256 of the serialized payload against the last written digest and skips
 * redundant disk writes when content is unchanged.
 */
export function createDebouncedWriter({
	serialize,
	write,
	debounceMs = 1000,
	maxWaitMs = 5000,
	initialPayload = null,
	now = () => Date.now(),
	setTimer = setTimeout,
	clearTimer = clearTimeout,
}) {
	let timer = null
	let dirty = false
	let firstDirtyAt = null
	let lastDigest = initialPayload !== null && initialPayload !== undefined ? payloadDigest(initialPayload) : null
	const counts = {
		scheduled: 0,
		flushes: 0,
		writes: 0,
		skippedIdentical: 0,
		skippedClean: 0,
	}

	function cancel() {
		if (timer !== null) {
			clearTimer(timer)
			timer = null
		}
	}

	function flush({ force = false } = {}) {
		cancel()
		const wasDirty = dirty
		dirty = false
		firstDirtyAt = null
		if (!wasDirty && !force) {
			counts.skippedClean++
			return false
		}
		counts.flushes++
		const payload = serialize()
		if (payload === null || payload === undefined) {
			counts.skippedClean++
			return false
		}
		const digest = payloadDigest(payload)
		if (digest === lastDigest) {
			counts.skippedIdentical++
			return false
		}
		try {
			write(payload)
			lastDigest = digest
			counts.writes++
			return true
		} catch (err) {
			dirty = true
			throw err
		}
	}

	function schedule() {
		counts.scheduled++
		const t = now()
		if (!dirty) {
			dirty = true
			firstDirtyAt = t
		} else if (firstDirtyAt === null) {
			firstDirtyAt = t
		}
		cancel()
		const elapsed = t - firstDirtyAt
		const remainingMax = maxWaitMs > 0 ? Math.max(0, maxWaitMs - elapsed) : debounceMs
		const delay = Math.min(debounceMs, remainingMax)
		timer = setTimer(() => {
			timer = null
			flush()
		}, delay)
	}

	return {
		schedule,
		flush,
		cancel,
		pending: () => dirty || timer !== null,
		lastDigest: () => lastDigest,
		stats: () => ({ ...counts }),
	}
}
