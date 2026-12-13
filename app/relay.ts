// Engine-neutral plumbing every canvas tab runs: the exec relay (agent code → this tab), canvas
// scripts, and the index thumbnail. Each engine hands in its own scope: `editor` (the engine's API),
// `tl` (the engine's module) and `toucan` (helpers with the same core: summary, graph, applyGraph,
// screenshot, zoomTo, get, remove).

import { wsUrl, canvasName, token, headless } from './net'
import { getThreads, setThreads, myName } from './threads-store'
import { setFormatId } from './formats'
import { setCanvasPalette } from './theme'
import { loadKits } from './kits'
import { setPlan } from './plan-store'
import { setReflexes } from './reflexes-store'
import { openReference } from './references-store'
import { activity, agentEdited, pulse, say, turn, setRunning } from './pulses'
import { heardBuild } from './update-store'
import { createThumbnailController } from '../lib/thumb-delta.mjs'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

// `ready`: settles once the canvas holds what it should (a template's seed has been drawn); code waits for it.
export type Scope = { editor: any; tl: any; toucan: any; ready?: Promise<unknown> }

/** Connects to /ws/canvas: runs exec requests and (re)installs canvas scripts. Returns a cleanup. */
export function connectRelay(scope: Scope, setStatus: (s: string) => void) {
	let ws: WebSocket | undefined,
		closed = false
	const cleanups = new Map<string, (() => void) | null>()

	function runScripts(scripts: { name: string; code: string }[]) {
		for (const [, cleanup] of cleanups) try { cleanup?.() } catch {}
		cleanups.clear()
		for (const s of scripts) {
			try {
				const cleanup = new Function('editor', 'tl', 'toucan', s.code)(scope.editor, scope.tl, scope.toucan)
				cleanups.set(s.name, typeof cleanup === 'function' ? cleanup : null)
			} catch (e) {
				console.error(`canvas script ${s.name} failed`, e)
			}
		}
	}

	function connect() {
		ws = new WebSocket(wsUrl('/ws/canvas') + (headless && `&headless=${headless}`))
		const sock = ws
		sock.onopen = () => {
			busy = '' // a new socket: the server takes this tab as idle until told otherwise
			selected = '\u0000' // and knows nothing of what it has selected
			setStatus('live')
		}
		sock.onclose = () => {
			setStatus('offline')
			if (!closed) setTimeout(connect, 1500)
		}
		sock.onmessage = async (ev) => {
			const msg = JSON.parse(ev.data)
			// After an upgrade the server serves a newer page than this tab loaded: say so (and tell the server, so an agent's
			// error from this tab says why). `toucan reload` makes every tab reload at once.
			if (msg.type === 'build') {
				if (heardBuild(msg.id)) sock.send(JSON.stringify({ type: 'stale' }))
				return
			}
			if (msg.type === 'reload') return location.reload()
			if (msg.type === 'scripts') return runScripts(msg.scripts)
			if (msg.type === 'threads') return setThreads(msg.threads)
			if (msg.type === 'format') return setFormatId(msg.format)
			if (msg.type === 'palette') return setCanvasPalette(msg.palette)
			if (msg.type === 'kits') return loadKits()
			if (msg.type === 'plan') return setPlan(msg.plan)
			if (msg.type === 'reflexes') return setReflexes(msg.reflexes)
			// An agent ran `toucan show`: open it for people to read.
			if (msg.type === 'show') return headless ? undefined : openReference(msg.ref, msg.agent)
			// Another tab ran agent code: glow what it added or changed (agent presence, app/pulses.tsx).
			if (msg.type === 'agent-edit') return markEdit(msg.ids, msg.agent)
			// An agent is at work on this canvas: what it is doing, saying, and pointing at.
			if (msg.type === 'agent-activity') return activity(msg)
			if (msg.type === 'agent-turn') return turn(msg)
			if (msg.type === 'agent-say') {
				say({ agent: msg.agent, text: msg.text })
				return msg.keys?.length && scope.toucan.pulse?.(msg.keys, msg.agent)
			}
			if (msg.type !== 'exec') return
			sock.send(JSON.stringify({ type: 'ack', id: msg.id }))
			// A canvas just made from a template is drawn by its first tab: a command that arrives first waits, or it would see nothing
			// (and the template's shapes would be counted as its own).
			await scope.ready?.catch(() => {})
			const toucan = commandHelpers(msg)
			// Code that only looks (a picture for the MCP App's view, server/index.mjs) stays out of the person's undo history.
			if (msg.read) {
				try {
					const result = await new AsyncFunction('editor', 'tl', 'toucan', msg.code)(scope.editor, scope.tl, toucan)
					sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: true, result: JSON.parse(JSON.stringify(result ?? null)) }))
				} catch (e: any) {
					sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: false, error: `${e.name}: ${e.message}` }))
				}
				return
			}
			// One undo step per run, and a record of which shapes it added, changed or removed.
			const done = scope.toucan._track?.()
			setRunning(msg.agent)
			const finish = (quiet = false) => {
				const changes = done?.()
				const ids = changes ? [...changes.added, ...changes.updated].map((c: any) => c.id) : []
				if (ids.length) markEdit(ids, msg.agent)
				setRunning()
				// Don't move the canvas under someone reading or writing in a thread.
				const { active, draft } = getThreads()
				if (!msg.background && !quiet && changes?.added.length && active === null && !draft) scope.toucan.reveal?.(changes.added.map((c: any) => c.id))
				return changes
			}
			try {
				const fn = new AsyncFunction('editor', 'tl', 'toucan', msg.code)
				const result = await fn(scope.editor, scope.tl, toucan)
				sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: true, result: JSON.parse(JSON.stringify(result ?? null)), changes: finish(result?._quiet === true) }))
			} catch (e: any) {
				sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: false, error: `${e.name}: ${e.message}`, changes: finish() }))
			}
		}
	}
	function markEdit(ids: string[], agent: string) {
		// The edit event can reach a collaborating tab before the shapes sync to it.
		pulse(ids, agent)
		agentEdited(agent, ids)
	}
	function commandHelpers(msg: { background?: boolean; selection?: { page?: string; here: string[]; others: { user: string; keys: string[] }[] } }) {
		const { toucan } = scope
		const view = msg.selection
		if (headless && view) {
			if (view.page) toucan.goToPage?.(view.page)
			const selection = () => ({
				here: toucan.selection(view.here).here,
				others: view.others.map(({ user, keys }) => ({ user, shapes: toucan.selection(keys).here })).filter((other) => other.shapes.length),
			})
			return {
				...toucan,
				selection,
				summary: (options: unknown) => {
					const { selected, ...summary } = toucan.summary(options)
					const keys = selection().here.map((s: { key: string }) => s.key)
					return { ...summary, ...(keys.length && { selected: keys }) }
				},
			}
		}
		if (!headless && msg.background) {
			const stay = () => {}
			return { ...toucan, zoomTo: stay, scene: Object.create(toucan.scene, { fit: { value: stay } }) }
		}
		return toucan
	}
	connect()
	// A plan's sync (server/plan.mjs) leaves alone what someone is dragging or typing in, in any tab: say which shapes those
	// are when that changes, and again every couple of seconds while it lasts, since the server forgets a claim that isn't renewed.
	let busy = '', said = 0
	const watchBusy = setInterval(() => {
		let keys: string[] = []
		try {
			keys = scope.toucan._busyKeys?.() ?? []
		} catch {}
		const now = keys.join('\n')
		if (ws?.readyState !== 1 || (now === busy && (!now || Date.now() - said < 2000))) return
		busy = now
		said = Date.now()
		ws.send(JSON.stringify({ type: 'busy', keys }))
	}, 200)
	// What this tab's person has selected, as it changes: agents at work hear it (server/activity.mjs), and "this" in a
	// message sent mid-turn means what is selected then. The name is the one they comment under, if they gave one.
	let selected = '\u0000'
	const watchSelection = setInterval(() => {
		if (headless || ws?.readyState !== 1) return
		let keys: string[] = []
		try {
			keys = (scope.toucan.selection?.().here ?? []).map((r: any) => r.key)
		} catch {}
		const user = myName() || (scope.editor?.user?.getName?.() ?? '')
		const page = scope.toucan.pageId?.()
		const now = JSON.stringify([user, page, keys])
		if (now === selected) return
		selected = now
		ws.send(JSON.stringify({ type: 'presence', user, page, selected: keys }))
	}, 500)
	const onFocus = () => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'focus' }))
	window.addEventListener('focus', onFocus)
	return () => {
		closed = true
		clearInterval(watchBusy)
		clearInterval(watchSelection)
		ws?.close()
		window.removeEventListener('focus', onFocus)
		for (const [, cleanup] of cleanups) try { cleanup?.() } catch {}
	}
}

/**
 * Keeps a small PNG of the canvas on the server for the index. Debounced, delta-gated by visual
 * signature, and only from a visible tab, so a canvas open in several tabs or under rapid agent
 * loops doesn't render or upload unchanged thumbnails.
 * `render` returns null while there is nothing (yet) to draw.
 */
export function keepThumbnail(
	render: () => Promise<Blob | null>,
	subscribe: (onChange: () => void) => () => void,
	getSignature?: () => string | null,
) {
	const controller = createThumbnailController({
		getSignature,
		render,
		upload: async (blob: Blob) => {
			const res = await fetch(`/api/canvases/${encodeURIComponent(canvasName)}/thumb`, {
				method: 'PUT',
				headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' },
				body: blob,
			})
			if (!res.ok) throw new Error(`HTTP ${res.status}`)
		},
		subscribe,
		isVisible: () => document.visibilityState === 'visible',
		onError: (e: unknown) => console.warn('thumbnail upload failed', e),
	})
	const onVisibility = () => controller.onVisible()
	document.addEventListener('visibilitychange', onVisibility)
	return () => {
		document.removeEventListener('visibilitychange', onVisibility)
		controller.stop()
	}
}

/**
 * A canvas created from another one (`toucan new X --from Y`) carries a seed graph that the first
 * tab applies; tldraw needs a live editor for that (text measurement, layout).
 */
export async function applySeed(toucan: any) {
	const res = await fetch(`/api/canvases/${encodeURIComponent(canvasName)}/seed`, { headers: { authorization: `Bearer ${token}` } })
	if (res.status !== 200) return
	const tg = await res.json()
	await fetch(`/api/canvases/${encodeURIComponent(canvasName)}/seed`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
	const result = await toucan.applyGraph(tg, { move: true })
	toucan.zoomTo()
	console.info('applied seed graph', result)
}

export const blobToBase64 = async (blob: Blob) => {
	const buf = new Uint8Array(await blob.arrayBuffer())
	let s = ''
	for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
	return btoa(s)
}
