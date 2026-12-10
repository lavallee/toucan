// Dispatch: handing a comment thread's work to an agent that runs somewhere else (another agent manager, a job queue, a
// colleague's machine) and conversing with it there. toucan knows nothing about any of them; a connector speaks for one.
//
// A connector is a program on PATH named `toucan-dispatch-NAME`, found and trusted like every plugin (server/plugins.mjs):
//
//   toucan-dispatch-NAME targets [--query Q]       -> {"targets": [{"ref", "title", "description"?, "kind"?: "new"|"existing"}]}
//   toucan-dispatch-NAME start -- TARGET  < {text, title?, canvas, thread}
//                                                   -> {"handle", "title"?, "url"?}     work starts: a new conversation there
//   toucan-dispatch-NAME tell -- HANDLE   < {text, canvas, thread}
//                                                   -> {"handle"?, "title"?, "url"?}    a follow-up to a conversation under way
//   toucan-dispatch-NAME status -- HANDLE           -> {"state": "working"|"idle"|"needs-input"|"failed"|"gone",
//                                                       "last"?: its latest answer, "title"?, "url"?}
//   toucan-dispatch-NAME stop -- HANDLE             -> {}
//
// A TARGET is where new work can go ("project:toucan"); a HANDLE is the conversation it became ("thread:thr_abc"). Both are
// the connector's own text. `targets` may list conversations already under way too: `start` on one of those is up to the
// connector (it may simply tell it). The agent there answers in the thread with the toucan CLI, which the text it is given
// says how to do; when it finishes without having answered, toucan posts the `last` that `status` reports instead.
//
// Like a plan source's ref, a target or handle is never read as an option: it is the one argument after `--`, and one that
// starts with `-` is refused before anything runs.

import { KINDS } from './plugins.mjs'

const TIMEOUT = { targets: 15000, start: 60000, tell: 30000, status: 10000, stop: 15000 }
export const STATES = ['working', 'idle', 'needs-input', 'failed', 'gone']

export class DispatchError extends Error {
	constructor(code, message) {
		super(message)
		this.code = code
	}
}

const str = (v, max = 400) => (typeof v === 'string' && v ? v.slice(0, max) : undefined)
function checkRef(ref, what) {
	if (typeof ref !== 'string' || !ref) throw new DispatchError('invalid', `${what}: the connector's text for it`)
	if (ref.startsWith('-')) throw new DispatchError('invalid', `${what} can't start with "-" (a program would read it as an option): got ${JSON.stringify(ref)}`)
	return ref.slice(0, 400)
}

export function createDispatch({ plugins }) {
	const find = (name) => {
		const p = plugins.get('dispatch', String(name ?? ''))
		if (!p) throw new DispatchError('not_found', `no dispatch connector ${name}: ${plugins.whyNot('dispatch', name)}`)
		return p
	}
	const call = (name, verb, args, input) =>
		plugins.call(find(name), [verb, ...args], { input: input && JSON.stringify(input), timeout: TIMEOUT[verb] }).catch((e) => {
			throw e instanceof DispatchError ? e : new DispatchError(e.code ?? 'unavailable', e.message)
		})
	const where = (r) => ({ ...(str(r?.title, 120) && { title: str(r.title, 120) }), ...(str(r?.url, 500) && { url: str(r.url, 500) }) })
	return {
		/** The connectors on this machine, with what each says about itself. */
		async connectors() {
			return Promise.all(
				plugins.of('dispatch', { fresh: true }).map(async (p) => {
					const { name: title, ...said } = (await plugins.describe(p)) ?? {}
					return { name: p.id, ...(title && { title }), ...said }
				}),
			)
		},
		async targets(name, query) {
			const r = await call(name, 'targets', query ? ['--query', String(query).slice(0, 200)] : [])
			return (Array.isArray(r?.targets) ? r.targets : []).filter((t) => typeof t?.ref === 'string' && !t.ref.startsWith('-')).slice(0, 500).map((t) => ({ ref: t.ref, title: str(t.title, 120) ?? t.ref, ...(str(t.description) && { description: str(t.description) }), kind: t.kind === 'existing' ? 'existing' : 'new' }))
		},
		async start(name, target, input) {
			const r = await call(name, 'start', ['--', checkRef(target, 'a target')], input)
			if (typeof r?.handle !== 'string' || !r.handle || r.handle.startsWith('-')) throw new DispatchError('invalid', `${KINDS.dispatch.prefix}${name} start: answered without a handle`)
			return { handle: r.handle.slice(0, 400), ...where(r) }
		},
		async tell(name, handle, input) {
			const r = await call(name, 'tell', ['--', checkRef(handle, 'a handle')], input)
			return { ...(typeof r?.handle === 'string' && r.handle && !r.handle.startsWith('-') && { handle: r.handle.slice(0, 400) }), ...where(r) }
		},
		async status(name, handle) {
			const r = await call(name, 'status', ['--', checkRef(handle, 'a handle')])
			return { state: STATES.includes(r?.state) ? r.state : 'working', ...(str(r?.last, 20000) && { last: str(r.last, 20000) }), ...where(r) }
		},
		stop: (name, handle) => call(name, 'stop', ['--', checkRef(handle, 'a handle')]),
	}
}
