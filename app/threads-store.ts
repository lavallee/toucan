// Comment threads as this tab knows them (the server pushes the whole list over /ws/canvas whenever any
// change), plus what the tab is doing with them. Lives outside React because the app bar, the panel and the layer
// over the canvas all need it, and they don't share a parent that knows the engine.

import { useSyncExternalStore } from 'react'
import { api, canvasName } from './net'
import type { BulkCloseMode } from '../lib/thread-state.mjs'

export type Box = { x: number; y: number; w: number; h: number }
export type Anchor = { shapes?: string[]; box?: Box; region?: Box; page?: string }
export type Author = { kind: 'person' | 'agent'; name: string }
export type Message = { author: Author; text: string; t: string; outcome?: 'finished' | 'needs-input' | 'failed' | 'stopped' }
export type Thread = {
	id: number
	anchor: Anchor
	status: 'open' | 'closed'
	created: string
	closed?: { by: Author; t: string }
	messages: Message[]
	working?: boolean
	approval?: { key: string; command?: string; reason?: string; kind?: string }
	source?: { note?: string }
	/** The thread's own agent, when it isn't the canvas's ("@kiefer" in it, or picked in its header). */
	agent?: { ref: string; name: string; color?: string }
	/** Where its work went instead: an agent elsewhere, through a dispatch connector (server/dispatch.mjs). */
	dispatch?: { connector: string; target: string; name?: string; handle?: string; title?: string; url?: string }
}
/** Who works on a thread, by the name people see: its own agent, the agent it was dispatched to, or none of its own. */
export const workerOf = (t: Thread) => t.agent?.name ?? (t.dispatch ? t.dispatch.name || `${t.dispatch.target} (${t.dispatch.connector})` : undefined)
export type Ask = 'none' | 'agent' | 'chat'

type State = { threads: Thread[]; active: number | null; placing: boolean; panel: boolean; showClosed: boolean; draft: Anchor | null }
let state: State = { threads: [], active: null, placing: false, panel: false, showClosed: false, draft: null }
const listeners = new Set<() => void>()
export function update(patch: Partial<State>) {
	state = { ...state, ...patch }
	listeners.forEach((f) => f())
}
export const setThreads = (threads: Thread[]) => update({ threads })
export const getThreads = () => state
export const useThreads = () => useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), getThreads)

// The layer over the canvas registers how to reach a thread on this engine; the panel just asks.
let reveal: (t: Thread) => void = () => {}
export const onReveal = (f: (t: Thread) => void) => (reveal = f)
export function openThread(t: Thread) {
	update({ active: t.id, draft: null, placing: false })
	reveal(t)
}

type CommentTarget = {
	selection: () => { here: { key: string }[] }
	boundsOf: (keys: string[]) => Box | null
	pageId?: () => string
}

/** Start a draft on the selection, or let the toolbar button toggle comment placement. */
export function startComment(toucan: CommentTarget | undefined, source: 'button' | 'shortcut') {
	if (state.placing || state.draft) {
		if (source === 'button') update({ placing: false, draft: null })
		return false
	}
	const keys = toucan?.selection().here.map((s) => s.key) ?? []
	if (toucan && keys.length) update({ draft: { shapes: keys, box: toucan.boundsOf(keys) ?? undefined, page: toucan.pageId?.() }, active: null })
	else if (source === 'button') update({ placing: true, active: null })
	else return false
	return true
}

// Who's speaking, kept per browser and shared with tldraw's own presence name.
export const myName = () => localStorage.getItem('toucan.name') || ''
export const me = (): Author => ({ kind: 'person', name: myName() || 'Someone' })
export const setMyName = (name: string) => localStorage.setItem('toucan.name', name)

// Where a message goes: people only, this thread's own agent, or the main chat. Remembered per browser.
export const lastAsk = (): Ask => {
	const v = localStorage.getItem('toucan.threadAsk')
	return v === 'none' || v === 'chat' ? v : 'agent'
}
export const rememberAsk = (ask: Ask) => localStorage.setItem('toucan.threadAsk', ask)
const mode = () => (localStorage.getItem('toucan.chatMode') === 'thorough' ? 'thorough' : 'fast')

const base = `/api/canvases/${encodeURIComponent(canvasName)}/threads`
const post = (path: string, body: object = {}) => api(`${base}${path}`, { method: 'POST', body: JSON.stringify({ author: me(), ...body }) })
export const createThread = (anchor: Anchor, text: string, ask: Ask) => post('', { anchor, text, ask, mode: mode() })
export const replyTo = (id: number, text: string, ask: Ask) => post(`/${id}/messages`, { text, ask, mode: mode() })
export const closeThread = (id: number) => post(`/${id}/close`)
export const closeThreads = (mode: BulkCloseMode, threads: Thread[]): Promise<{ closed: number }> =>
	post('/close', { mode, targets: threads.map((t) => ({ id: t.id, messages: t.messages.length })) })
export const reopenThread = (id: number) => post(`/${id}/reopen`)
export const stopThread = (id: number) => post(`/${id}/stop`)
export const routeThread = (id: number, ask: Ask) => post(`/${id}/route`, { ask, mode: mode() })
export const answerApproval = (id: number, key: string, decision: 'accept' | 'decline') => post(`/${id}/approve`, { key, decision })
export const assignAgent = (id: number, ref: string) => post(`/${id}/agent`, { agent: ref })
export const dispatchThread = (id: number, connector: string, target: string, name: string) => post(`/${id}/dispatch`, { connector, target, name })
export const adoptNotes = () => post('/adopt-notes', { mode: mode() })
export const notesToAdopt = () => api(base).then((r) => r.notes as number)
