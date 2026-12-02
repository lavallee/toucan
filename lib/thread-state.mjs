/** @typedef {'finished' | 'inactive'} BulkCloseMode */
/** @typedef {{ status: string, working?: boolean, approval?: unknown, messages: { author: { kind: string }, outcome?: 'finished' | 'needs-input' | 'failed' | 'stopped' }[] }} ThreadState */

/** @param {ThreadState} thread */
export function stateOf(thread) {
	if (thread.status === 'closed') return 'closed'
	if (thread.approval) return 'needs-input'
	if (thread.working) return 'working'
	const last = thread.messages.at(-1)
	if (last?.outcome) return last.outcome
	return last?.author.kind === 'agent' && thread.messages.length > 1 ? 'replied' : 'open'
}

/** @param {ThreadState} thread @param {BulkCloseMode} mode */
export function canBulkClose(thread, mode) {
	const state = stateOf(thread)
	if (mode === 'finished') return state === 'finished'
	return mode === 'inactive' && state !== 'closed' && state !== 'working' && state !== 'needs-input'
}
