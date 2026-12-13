// toucan server: serves the canvas app, relays code from agents to the live editor,
// persists canvases and their scripts, and hosts a Codex app-server chat.
//
//   node server/index.mjs [--host 0.0.0.0] [--port 8893] [--data DIR] [--dev] [--headless]
//
// Canvases live in --data / TOUCAN_DATA (default: the platform's data directory; see lib/paths.mjs).
//
// Every HTTP/WS request needs the token from ~/.config/toucan/server.json — the exec
// relay runs arbitrary JS in the canvas and the chat drives an agent with a shell, so
// nothing here is safe to expose unauthenticated, even on a private network.

import { paletteGuide } from '../lib/palettes.mjs'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync, renameSync, statSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname, join, resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { WebSocketServer } from 'ws'
import { TLSocketRoom } from '@tldraw/sync-core'
import { GeoShapeGeoStyle, createTLSchema, defaultBindingSchemas, defaultShapeSchemas } from '@tldraw/tlschema'
import { EXTRA_GEO } from '../lib/looks.mjs'
import { KIT_SHAPE, kitShapeProps } from '../lib/kit-schema.mjs'
import { createKits, KitError } from './kits.mjs'
import { CodexChat } from './codex.mjs'
import { createActivity, tldrawRows, excalidrawRows, describe as describeActivity, format as formatActivity } from './activity.mjs'
import { createHeadless } from './headless.mjs'
import { createPictureCache, renderGraphSvg } from './picture-svg.mjs'
import { buildSpatialContext, parseViewportParam } from '../lib/spatial-context.mjs'
import { createDebouncedWriter, payloadDigest } from './persist.mjs'
import * as trail from './trail.mjs'
import * as versions from './versions.mjs'
import * as renditions from './renditions.mjs'
import { createRoutines, KINDS as ROUTINE_KINDS } from './routines.mjs'
import * as worklog from './worklog.mjs'
import { formatBrief, parseDirect } from './brief.mjs'
import * as threads from './threads.mjs'
import { ReviewError, reviewDir, reviewImage, reviewMatrixGet, reviewMatrixPut, reviewView, reviewWrite } from './review.mjs'
import * as refs from './references.mjs'
import { createProfiles, makeLocalProfile, profileInstructions, ProfileError } from './profiles.mjs'
import { createSources } from './sources.mjs'
import { createDiagrams, DiagramError } from './diagrams.mjs'
import { createPlugins } from './plugins.mjs'
import { createDispatch, DispatchError } from './dispatch.mjs'
import { createPlans, sidecarPath as planPath } from './plan.mjs'
import { createReflexes, reflexesPath, ReflexError } from './reflexes.mjs'
import { PlanError, catalogText, itemsText, KINDS as PLAN_KINDS } from '../lib/plan.mjs'
import { hostCheck, parsePublicUrl, refusal } from '../lib/hosts.mjs'
import { FORMATS as CANVAS_FORMATS, formatList } from './formats.mjs'
import { compose, layOut, placeBeside } from '../lib/layouts.mjs'
import { GROUPS as TEMPLATE_GROUPS, starterById, templateById, templateList } from '../templates/index.mjs'
import { FORMATS, fromTldraw, fromExcalidraw, toExcalidrawElements } from '../lib/tg.mjs'
import { CONFIG, ensureToken, readJson, resolveData, writeConfig } from '../lib/paths.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
/** Which build of the page this server serves: a tab that hears a different one after reconnecting is running old code. */
const buildId = () => {
	if (process.env.TOUCAN_BUILD_ID) return process.env.TOUCAN_BUILD_ID // tests stand in for an upgrade with this
	try {
		return createHash('sha256').update(readFileSync(join(DIST, 'index.html'))).digest('hex').slice(0, 12)
	} catch {
		return null
	}
}
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version

// Read just the tldraw key from the install's .env. The server environment takes precedence.
const licenseFrom = (env) => env.TLDRAW_LICENSE_KEY?.trim() || env.TLDRAW_LICENSE?.trim() || env.VITE_TLDRAW_LICENSE_KEY?.trim()
const envFile = join(ROOT, '.env')
const tldrawLicenseKey = licenseFrom(process.env) ?? (existsSync(envFile) ? licenseFrom(parseEnv(readFileSync(envFile, 'utf8'))) : undefined)

const args = Object.fromEntries(
	process.argv.slice(2).map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? true : all[i + 1]] : null)).filter(Boolean),
)
const CANVASES = resolveData({ flag: args.data, root: ROOT }).dir
mkdirSync(CANVASES, { recursive: true, mode: 0o700 }) // documents: a new directory is private to its owner
const HOST = args.host ?? process.env.TOUCAN_HOST ?? '127.0.0.1'
const PORT = Number(args.port ?? process.env.TOUCAN_PORT ?? 8893)
const MANAGED = process.env.TOUCAN_MANAGED === '1' // started by `toucan start`, so `toucan stop` may stop it
delete process.env.TOUCAN_MANAGED // nothing this server starts was started by toucan start
const NAME = /^[a-z0-9][a-z0-9-_]{0,63}$/i
// The host printed in links: a loopback-bound server is only reachable as itself.
const PUBLIC_HOST = process.env.TOUCAN_PUBLIC_HOST || (HOST === '0.0.0.0' || HOST === '::' ? hostname() : HOST)
// Where people reach it, if not that: a name behind a proxy (lib/hosts.mjs). Links and sign-in use it.
const PUBLIC_URL = parsePublicUrl(args['public-url'] ?? process.env.TOUCAN_PUBLIC_URL) ?? `http://${PUBLIC_HOST}:${PORT}`
const HOSTS = String(args['allow-host'] ?? process.env.TOUCAN_HOSTS ?? '').split(',')
const hostOk = hostCheck({ hosts: HOSTS, publicUrl: PUBLIC_URL, publicHost: PUBLIC_HOST, machine: hostname() })

// ---- token -----------------------------------------------------------------
/** Say where this server is, once it has the port: until then another server may own the address. */
function advertise() {
	writeConfig({ ...readJson(CONFIG), port: PORT, url: `http://127.0.0.1:${PORT}`, public: PUBLIC_URL, pid: process.pid, managed: MANAGED, data: CANVASES })
}
const TOKEN = ensureToken()
const tokenOk = (t) => {
	if (typeof t !== 'string') return false
	const a = Buffer.from(t), b = Buffer.from(TOKEN)
	return a.length === b.length && timingSafeEqual(a, b)
}
const authed = (req, url) =>
	tokenOk((req.headers.authorization ?? '').replace(/^Bearer /, '')) || tokenOk(url.searchParams.get('token'))

// ---- canvas connections ------------------------------------------------------
// Tabs on a canvas share one synced document, so any of them can run agent code.
// Try the most recently focused tab first; a tab that does not ack quickly (asleep,
// crashed, stale build) is skipped for the next one. People's tabs always come first;
// with --headless, the server's own headless page (server/headless.mjs) is the last resort.
const tabs = new Map() // canvas -> [ws...] (most recently focused last)
const unlanded = new Map() // canvas -> { sentAt, changes } of its last run that changed something, whose changes reach this server through sync
const EDIT_SYNC_MS = 3500
const pending = new Map() // exec id -> {resolve, reject, timer, acked}
const agentWork = new Map() // canvas -> { n: agent calls running, at: when one last started or ended }
let execSeq = 0
const ACK_MS = 2500
const HEADLESS_ACK_MS = 30000 // a page the server just opened is still loading, and on a slow machine that takes a while; a person's silent tab gets skipped quickly
const headless = createHeadless({ enabled: !!(args.headless ?? /^(1|true|yes)$/i.test(process.env.TOUCAN_HEADLESS ?? '')), port: PORT, token: TOKEN })
const pictureCache = createPictureCache()

/**
 * Agent at work: tell every tab on the canvas that an agent's call started and when it ends, so people
 * see who is busy and on what (app/pulses.tsx). `who` = { agent, doing } from the CLI.
 */
function exec(canvas, code, timeoutMs, label, who = {}) {
	const agent = speaker(canvas, who.agent)
	broadcast(canvas, { type: 'agent-activity', phase: 'start', agent, doing: String(who.doing || label || 'working on the canvas').slice(0, 120) })
	// Reflexes wait while an agent is at work here (its own runs and the plan's redraws aside), and a moment after.
	const working = !who.internal && agent !== 'Reflex'
	if (working) agentWork.set(canvas, { n: (agentWork.get(canvas)?.n ?? 0) + 1, at: Date.now() })
	const end = () => {
		if (working) agentWork.set(canvas, { n: Math.max(0, (agentWork.get(canvas)?.n ?? 1) - 1), at: Date.now() })
		broadcast(canvas, { type: 'agent-activity', phase: 'end', agent })
	}
	return run(canvas, code, { timeoutMs, label, agent, internal: who.internal, background: who.background ?? Boolean(who.agent || who.internal) }).finally(end)
}

// `read`: code that only looks (a picture for a view elsewhere): the tab runs it outside its edit tracking, so it adds no undo step.
const backgroundRuns = new Map()
function run(canvas, code, options = {}) {
	if (!options.background || !headless.enabled) return runInTab(canvas, code, options)
	// Each isolated editor has one page and one edit tracker. Give each command its own turn in it.
	const previous = backgroundRuns.get(canvas) ?? Promise.resolve()
	const next = previous.catch(() => {}).then(() => runInTab(canvas, code, { ...options, isolated: true }))
	backgroundRuns.set(canvas, next)
	return next.finally(() => {
		if (backgroundRuns.get(canvas) === next) backgroundRuns.delete(canvas)
	})
}
function runInTab(canvas, code, { timeoutMs = 30000, label, agent, internal = false, read = false, background = false, isolated = false }) {
	// So the person's edits and the agent's stay separate steps, note the unsaved state before a run; it's
	// saved only if the run turns out to change something, so reads (summary, notes) cost nothing.
	// (A previous run still reaching the server's copy waits its turn: quick runs share one version.)
	const pendingEdits = unsaved.get(canvas)
	const before = pendingEdits && !pendingEdits.label ? currentDocument(canvas) : null
	const live = [...(tabs.get(canvas) ?? [])].reverse().filter((w) => w.readyState === 1)
	const people = live.filter((w) => !w.headless)
	const candidates = [...(isolated ? [] : people), ...live.filter((w) => w.headless)]
	if (!candidates.length && !headless.enabled) return Promise.reject(new Error(`no browser tab has canvas "${canvas}" open — open it with \`toucan open ${canvas}\`, or ask the person to open ${publicUrl(canvas)}`))
	return new Promise((resolve, reject) => {
		const send = (ws, next) => {
			const id = ++execSeq
			const done = (f) => (v) => (ws.headless && headless.touch(canvas, false), f(v))
			const p = { resolve: done(resolve), reject: done(reject), acked: false, ws, canvas, code, label, before, sentAt: Date.now(), agent, next, internal }
			if (ws.headless) headless.touch(canvas, true)
			p.timer = setTimeout(() => {
				pending.delete(id)
				p.acked ? p.reject(new Error('exec timed out')) : (ws.headless && headless.touch(canvas, false), next())
			}, ws.headless ? HEADLESS_ACK_MS : ACK_MS)
			p.extend = () => {
				clearTimeout(p.timer)
				p.timer = setTimeout(() => (pending.delete(id), p.reject(new Error('exec timed out'))), timeoutMs)
			}
			pending.set(id, p)
			const view = isolated && people[0]?.view
			const selection = view && {
				page: view.page,
				here: view.keys,
				others: people.slice(1).map((w) => w.view).filter((v) => v?.page && v.page === view.page && v.keys.length)
					.map(({ user, keys }) => ({ user, keys })),
			}
			ws.send(JSON.stringify({ type: 'exec', id, code, agent, background, ...(selection && { selection }), ...(read && { read: true }) }))
		}
		const tryTab = (i) => {
			if (i < candidates.length) return send(candidates[i], () => tryTab(i + 1))
			if (!headless.enabled || candidates.some((w) => w.headless)) return reject(new Error(`no open tab on "${canvas}" responded`))
			headless.ensure(canvas).then((ws) => send(ws, () => reject(new Error(`the headless page on "${canvas}" did not respond`))), reject)
		}
		tryTab(0)
	})
}

// ---- sync rooms (one authoritative document per canvas) ---------------------------
const PERSIST_DEBOUNCE_MS = Number(process.env.TOUCAN_PERSIST_DEBOUNCE_MS ?? 1000)
const PERSIST_MAX_WAIT_MS = Number(process.env.TOUCAN_PERSIST_MAX_WAIT_MS ?? 5000)
const rooms = new Map() // canvas -> { room, writer, persist, changed }
// Toucan's own geo types (lib/looks.mjs) and kit shapes (lib/kits.mjs): known to the schema every room checks shapes against,
// as they are in the app. Built once the geo values are in, so the geo style it holds knows them.
GeoShapeGeoStyle.addValues(...EXTRA_GEO)
const schema = createTLSchema({ shapes: { ...defaultShapeSchemas, [KIT_SHAPE]: { props: kitShapeProps } }, bindings: defaultBindingSchemas })

function getRoom(canvas) {
	if (rooms.has(canvas)) return rooms.get(canvas).room
	let initialSnapshot, initialRaw = null
	if (existsSync(docPath(canvas))) {
		initialRaw = readFileSync(docPath(canvas), 'utf8')
		const saved = JSON.parse(initialRaw)
		initialSnapshot = saved.room ?? saved.document // .document: pre-sync snapshot format
	}
	const entry = { changed: 0 }
	const writer = createDebouncedWriter({
		serialize: () => JSON.stringify({ room: entry.room.getCurrentSnapshot() }),
		write: (data) => writeFileSync(docPath(canvas), data),
		debounceMs: PERSIST_DEBOUNCE_MS,
		maxWaitMs: PERSIST_MAX_WAIT_MS,
		initialPayload: initialRaw,
	})
	entry.writer = writer
	entry.persist = () => writer.flush({ force: true })
	entry.room = new TLSocketRoom({
		schema,
		initialSnapshot,
		onDataChange: () => {
			entry.changed = Date.now()
			pictureCache.invalidate(canvas)
			writer.schedule()
			snapshotSoon(canvas)
			plans.touched(canvas)
			reflexes.touched(canvas)
			activity.touched(canvas)
		},
		onSessionRemoved: (room, { numSessionsRemaining }) => {
			if (numSessionsRemaining > 0) return
			activity.close(canvas)
			writer.flush()
			snapshotNow(canvas)
			room.close()
			rooms.delete(canvas)
		},
	})
	rooms.set(canvas, entry)
	activity.open(canvas)
	snapshotNow(canvas) // anything from before this server ran, and a first version for an older canvas
	return entry.room
}

// ---- Excalidraw scenes (one authoritative element list per canvas) ------------------------
// Tabs send the elements they changed; the server keeps, per element id, the higher `version`
// (ties: the lower `versionNonce`, Excalidraw's own rule), persists, and forwards what it kept to the
// other tabs, which merge it with reconcileElements. Deletions are elements with isDeleted.
const scenes = new Map() // canvas -> { elements: Map, sockets: Set, timer, changed }

// ---- activity: what people do while an agent works, so it notices (server/activity.mjs) -------------------------------
const activity = createActivity({
	rowsOf: (n) => (scenes.has(n) ? excalidrawRows([...scenes.get(n).elements.values()]) : rooms.has(n) ? tldrawRows((rooms.get(n).room.getCurrentSnapshot().documents ?? []).map((d) => d.state)) : null),
	busy: (n) => [...pending.values()].some((p) => p.canvas === n),
})
/** Who did what wasn't said: the person at the canvas, if there's only one and they gave a name. */
function personAt(canvas) {
	const names = new Set(activity.selections(canvas).map((s) => s.user).filter(Boolean))
	return names.size === 1 ? [...names][0] : undefined
}
/**
 * What's new on a canvas for one reader, as the block it reads, and how to mark it told; null when there's nothing.
 * `mine(actor)`: the reader's own edits; `skip(event)`: what it hears some other way.
 */
function activityFor(key, canvas, { mine, skip, intro } = {}) {
	const { events, upto, reader } = activity.pending(key, canvas, { mine, skip })
	const ack = () => activity.ack(key, upto, events)
	const text = events.length ? formatActivity(describeActivity(events, { person: personAt(canvas), seen: reader?.seen }), { canvas, intro }) : null
	if (!text) ack() // nothing worth saying, but the place moves on past it
	return text ? { text, ack } : null
}
/** What a chat conversation (the panel's, or a comment thread's: "name#3") hasn't heard yet. Its own edits are Codex's. */
function chatActivity(key, intro) {
	const [canvas, thread] = key.split('#')
	const own = new Set(['Codex', speaker(canvas, 'Codex')])
	return activityFor(`chat:${key}`, canvas, { intro, mine: (a) => a?.kind === 'agent' && own.has(a.name), skip: (e) => thread !== undefined && e.thread === Number(thread) })
}
/** The selection to resolve "this" by, as a line for the agent: the most recent report from a person's tab. */
function selectionLine(canvas) {
	const [s] = activity.selections(canvas)
	if (!s) return null
	return s.keys.length ? `Selected now${s.user ? ` by ${s.user}` : ''} ("this", "these"): ${s.keys.join(', ')}` : `Nothing is selected in ${s.user ? `${s.user}'s` : 'their'} tab now.`
}
function getScene(canvas) {
	if (scenes.has(canvas)) return scenes.get(canvas)
	const initialRaw = existsSync(scenePath(canvas)) ? readFileSync(scenePath(canvas), 'utf8') : null
	const saved = initialRaw ? JSON.parse(initialRaw) : { elements: [] }
	const scene = { elements: new Map(saved.elements.map((e) => [e.id, e])), sockets: new Set(), changed: 0 }
	const writer = createDebouncedWriter({
		serialize: () => JSON.stringify({ type: 'excalidraw', version: 2, source: 'toucan', elements: [...scene.elements.values()], appState: {}, files: {} }),
		write: (data) => writeFileSync(scenePath(canvas), data),
		debounceMs: PERSIST_DEBOUNCE_MS,
		maxWaitMs: PERSIST_MAX_WAIT_MS,
		initialPayload: initialRaw,
	})
	scene.writer = writer
	scene.persist = () => writer.flush({ force: true })
	scenes.set(canvas, scene)
	activity.open(canvas)
	snapshotNow(canvas)
	return scene
}
const sceneElements = (n) => (scenes.has(n) ? [...scenes.get(n).elements.values()] : existsSync(scenePath(n)) ? JSON.parse(readFileSync(scenePath(n), 'utf8')).elements : [])
const newer = (a, b) => !b || a.version > b.version || (a.version === b.version && a.versionNonce < b.versionNonce)

function onScene(ws, canvas) {
	if (!NAME.test(canvas ?? '') || engineOf(canvas) !== 'excalidraw') return ws.close()
	const scene = getScene(canvas)
	scene.sockets.add(ws)
	ws.send(JSON.stringify({ type: 'scene', elements: [...scene.elements.values()] }))
	ws.on('message', (raw) => {
		const msg = JSON.parse(raw)
		if (msg.type !== 'update' || !Array.isArray(msg.elements)) return
		const kept = msg.elements.filter((e) => e?.id && newer(e, scene.elements.get(e.id)))
		if (!kept.length) return
		for (const e of kept) scene.elements.set(e.id, e)
		scene.changed = Date.now()
		pictureCache.invalidate(canvas)
		for (const other of scene.sockets) if (other !== ws && other.readyState === 1) other.send(JSON.stringify({ type: 'update', elements: kept }))
		scene.writer.schedule()
		snapshotSoon(canvas)
		plans.touched(canvas)
		reflexes.touched(canvas)
		activity.touched(canvas)
	})
	ws.on('close', () => {
		scene.sockets.delete(ws)
		if (scene.sockets.size) return
		activity.close(canvas)
		scene.writer.flush()
		snapshotNow(canvas)
		scenes.delete(canvas)
	})
}

// ---- storage ---------------------------------------------------------------
mkdirSync(CANVASES, { recursive: true })
const docPath = (n) => join(CANVASES, `${n}.json`)
const scriptsDir = (n) => join(CANVASES, `${n}.scripts`)
function listScripts(n) {
	const dir = scriptsDir(n)
	if (!existsSync(dir)) return []
	return readdirSync(dir).filter((f) => f.endsWith('.js')).sort().map((f) => ({ name: f.slice(0, -3), code: readFileSync(join(dir, f), 'utf8') }))
}
const thumbPath = (n) => join(CANVASES, `${n}.thumb.png`)
const thumbDigests = new Map()
const scenePath = (n) => join(CANVASES, `${n}.excalidraw`) // Excalidraw canvases: an .excalidraw file
const seedPath = (n) => join(CANVASES, `${n}.seed.json`) // a TG a tldraw canvas's first tab applies
const ENGINES = ['tldraw', 'excalidraw']
const engineOf = (n) => readIndex()[n]?.engine ?? (existsSync(scenePath(n)) ? 'excalidraw' : 'tldraw')
const ARCHIVE = join(CANVASES, '.archive')
// What agents write for a canvas (research, helper scripts) goes here, not in the checkout they run from.
const filesDir = (n) => join(CANVASES, `${n}.files`)
const listFiles = (n) => {
	const walk = (dir, prefix = '') => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]))
	return existsSync(filesDir(n)) ? walk(filesDir(n)).sort() : []
}

// canvases/_index.json (a name no canvas can take) holds what the files can't: a title and a description per canvas.
const INDEX = join(CANVASES, '_index.json')
const readIndex = () => (existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : {})
const writeIndex = (idx) => writeFileSync(INDEX, JSON.stringify(idx, null, 2) + '\n')
const canvasNames = () => {
	const names = new Set(Object.keys(readIndex()))
	for (const f of readdirSync(CANVASES)) {
		const m = /^(.+)\.(json|excalidraw)$/.exec(f)
		if (m && NAME.test(m[1])) names.add(m[1])
	}
	return [...names].sort()
}
/** The canvas as a toucan graph (lib/tg.mjs), read from the server's copy — no tab needed. */
function graphOf(n, opts) {
	if (engineOf(n) === 'excalidraw') return fromExcalidraw(sceneElements(n))
	const snapshot = rooms.has(n) ? rooms.get(n).room.getCurrentSnapshot() : existsSync(docPath(n)) ? JSON.parse(readFileSync(docPath(n), 'utf8')).room : null
	return fromTldraw((snapshot?.documents ?? []).map((d) => d.state), opts)
}

/** The relay can acknowledge an edit before the separate document socket delivers it. */
async function waitForGraphEdits(canvas) {
	const deadline = Date.now() + EDIT_SYNC_MS
	for (;;) {
		const run = unlanded.get(canvas)
		if (!run || Date.now() - run.reportedAt > 30000 || landed(canvas, run)) return true
		if (Date.now() >= deadline) return false
		await new Promise((resolve) => setTimeout(resolve, 25))
	}
}
/** Palettes a tldraw canvas can be drawn in (app/canvas-palettes.ts). */
const CANVAS_PALETTES = ['default', 'press', 'admiralty', 'diagram']

function describe(n, idx) {
	const engine = engineOf(n)
	const mtime = (f) => (existsSync(f) ? statSync(f).mtimeMs : 0)
	let shapes = 0, pages = 1
	if (engine === 'excalidraw') shapes = sceneElements(n).filter((e) => !e.isDeleted && !e.containerId).length
	else {
		const snapshot = rooms.has(n) ? rooms.get(n).room.getCurrentSnapshot() : existsSync(docPath(n)) ? JSON.parse(readFileSync(docPath(n), 'utf8')).room : null
		const records = (snapshot?.documents ?? []).map((d) => d.state)
		shapes = records.filter((r) => r.typeName === 'shape').length
		pages = records.filter((r) => r.typeName === 'page').length
	}
	return {
		engine,
		name: n,
		title: idx[n]?.title ?? n,
		description: idx[n]?.description ?? '',
		created: idx[n]?.created ?? null,
		updated: Math.round(Math.max(mtime(docPath(n)), mtime(scenePath(n)), rooms.get(n)?.changed ?? 0, scenes.get(n)?.changed ?? 0)) || null,
		shapes,
		pages,
		seeded: existsSync(seedPath(n)),
		scripts: listScripts(n).map((s) => s.name),
		openThreads: threads.list(CANVASES, n).filter((t) => t.status === 'open').length,
		format: idx[n]?.format ?? null,
		palette: idx[n]?.palette ?? null,
		profile: idx[n]?.profile ? { ref: idx[n].profile, name: bound.get(n)?.name ?? idx[n].profile.split('/')[1] } : null,
		plan: plans.has(n) ? plans.status(n).source ?? null : null,
		open: (tabs.get(n) ?? []).filter((w) => !w.headless).length,
		headless: headless.has(n),
		thumb: existsSync(thumbPath(n)) ? Math.round(mtime(thumbPath(n))) : null,
	}
}

function broadcast(canvas, msg) {
	for (const ws of tabs.get(canvas) ?? []) if (ws.readyState === 1) ws.send(JSON.stringify(msg))
}

// ---- versions: the evolution of a canvas (server/versions.mjs) ---------------------------------
// A version is saved once edits go quiet (or every few minutes during a long session), after each agent
// run that changed something, when the last tab leaves, and whenever someone names one.
const QUIET_MS = Number(process.env.TOUCAN_VERSION_QUIET ?? 30) * 1000
const MAX_WAIT_MS = Number(process.env.TOUCAN_VERSION_MAX_WAIT ?? 300) * 1000
const AFTER_AGENT_MS = 1500 // the tab's edit reaches the server's copy just after its result does
const unsaved = new Map() // canvas -> { timer, since, label }

function currentDocument(n) {
	if (engineOf(n) === 'excalidraw') {
		const elements = sceneElements(n)
		return { data: { elements }, shapes: excalidrawShapes(elements) }
	}
	const room = rooms.has(n) ? rooms.get(n).room.getCurrentSnapshot() : existsSync(docPath(n)) ? JSON.parse(readFileSync(docPath(n), 'utf8')).room : null
	return room ? { data: { room }, shapes: tldrawShapes(room) } : null
}
// A tab joining writes a `user` record into the document; that isn't an edit to the canvas.
const tldrawShapes = (room) => Object.fromEntries((room.documents ?? []).filter((d) => d.state.typeName !== 'user').map(({ state: r }) => [r.typeName === 'shape' ? r.meta?.key ?? r.id.replace(/^shape:/, '') : `~${r.id}`, JSON.stringify(r)]))
// Excalidraw's bookkeeping changes on every save, and deleted elements are still in the list. A box's
// label is a separate element here, so it counts as part of the box.
function excalidrawShapes(elements) {
	const out = {}
	const live = elements.filter((e) => !e.isDeleted)
	const keyOf = (e) => e.customData?.key ?? e.id
	const clean = ({ version, versionNonce, updated, seed, ...e }) => JSON.stringify(e)
	const byId = new Map(live.map((e) => [e.id, e]))
	for (const e of live) if (!(e.containerId && byId.has(e.containerId))) out[keyOf(e)] = clean(e)
	for (const e of live) if (e.containerId && byId.has(e.containerId)) out[keyOf(byId.get(e.containerId))] += clean(e)
	return out
}

function saveDocument(n, doc, opts = {}) {
	if (!opts.named && !Object.keys(doc.shapes).some((k) => !k.startsWith('~')) && !versions.list(CANVASES, n).length) return null // never edited
	return versions.save(CANVASES, n, { ...doc, ...opts })
}
function saveVersion(n, opts = {}) {
	const doc = currentDocument(n)
	if (!doc) return null
	return saveDocument(n, doc, opts)
}
function snapshotNow(n, opts) {
	const due = unsaved.get(n)
	if (due) clearTimeout(due.timer)
	unsaved.delete(n)
	try {
		return saveVersion(n, { ...(due?.label && { label: due.label, source: 'agent' }), ...opts })
	} catch (e) {
		console.error(`version of ${n} failed: ${e.message}`) // never let history get in the way of an edit
		return null
	}
}
/** The unsaved state from before an agent run that changed something. */
function saveBefore(n, doc) {
	try {
		saveDocument(n, doc)
	} catch (e) {
		console.error(`version of ${n} failed: ${e.message}`)
	}
}
function snapshotSoon(n, { label, delay = QUIET_MS } = {}) {
	const due = unsaved.get(n) ?? { since: Date.now() }
	clearTimeout(due.timer)
	if (label) due.label = label
	const wait = Math.min(due.label ? AFTER_AGENT_MS : delay, Math.max(0, due.since + MAX_WAIT_MS - Date.now()))
	due.timer = setTimeout(() => snapshotNow(n), wait)
	unsaved.set(n, due)
}

// ---- renditions: named, published pictures of part of a canvas (server/renditions.mjs) ----------
/** Every shape on the canvas with its key, what it sits in and its record, from the server's copy. */
function shapeTree(n) {
	if (engineOf(n) === 'excalidraw') return renditions.treeFromExcalidraw(sceneElements(n))
	const room = rooms.has(n) ? rooms.get(n).room.getCurrentSnapshot() : existsSync(docPath(n)) ? JSON.parse(readFileSync(docPath(n), 'utf8')).room : null
	return renditions.treeFromTldraw((room?.documents ?? []).map((d) => d.state))
}
/** A rendition as `rendition list` shows it: its manifest, whether it is current, and where its picture is. */
function renditionRow(n, def, tree = shapeTree(n)) {
	let shapes = null
	try {
		shapes = renditions.shapesHash(tree, renditions.pick(tree, def.select))
	} catch {} // what it shows is gone
	const picture = renditions.picturePath(CANVASES, n, def.name, def.format)
	return { ...def, ...renditions.status(def, shapes), picture: def.published && existsSync(picture) ? picture : null, catalogue: renditions.entryName(n, def.name) }
}
/**
 * Draws a rendition now, in a tab (a person's, or the headless page), the way `toucan export` draws a picture: an SVG
 * with its title and what it shows in words, or a PNG. Writes it beside its definition, with the manifest, and puts it
 * in the include catalogue unless asked not to. Only ever on request.
 */
async function publishRendition(n, name, { catalogue = true, agent } = {}) {
	const def = renditions.get(CANVASES, n, name)
	if (!def) throw new renditions.RenditionError(404, `no rendition ${name} on ${n}: define it with \`rendition set ${name}\``)
	const tree = shapeTree(n)
	const keys = renditions.pick(tree, def.select)
	if (!keys.size) throw new renditions.RenditionError(400, 'the canvas is empty: nothing to draw')
	// So the version number names the state the picture is drawn from (a version is saved only if something changed).
	snapshotNow(n)
	const version = { n: versions.list(CANVASES, n)[0]?.n ?? null, shapes: renditions.shapesHash(tree, keys) }
	const drawKeys = def.select.all ? null : def.select.frame ? [def.select.frame] : def.select.keys
	const who = { agent, doing: `publishing the rendition ${name}` }
	let bytes
	if (def.format === 'svg') {
		const title = def.title ?? readIndex()[n]?.title ?? n
		const tg = graphOf(n)
		const desc = FORMATS.text.export(def.select.all ? tg : renditions.subGraph(tg, keys), { title: readIndex()[n]?.title })
		const r = await exec(n, `return toucan.svg(${JSON.stringify({ keys: drawKeys, title, desc })})`, 120000, undefined, who)
		if (!r?.svg) throw new renditions.RenditionError(400, 'nothing to draw: the shapes it shows are not on the page')
		bytes = Buffer.from(renditions.stableIds(r.svg, name))
	} else {
		const b64 = await exec(n, `return toucan.screenshot(${JSON.stringify({ keys: drawKeys, max: 1800 })})`, 120000, undefined, who)
		if (!b64) throw new renditions.RenditionError(400, 'nothing to draw: the shapes it shows are not on the page')
		bytes = Buffer.from(b64, 'base64')
	}
	const out = renditions.publish(CANVASES, n, name, { bytes, version })
	let registered = { skipped: true }
	if (catalogue) {
		try {
			registered = renditions.register(out.rendition, out.picture)
		} catch (e) {
			registered = { error: e.message, file: renditions.cataloguePath() }
		}
	}
	return { ...out, rendition: renditionRow(n, out.rendition), catalogue: registered }
}

/** Puts a version's document back. Every tab follows; what was there is saved first, and this is a version too. */
function restoreVersion(n, version) {
	const before = currentDocument(n)
	// This one must succeed: it is what makes a restore safe. Unlike other saves, a failure stops here.
	const due = unsaved.get(n)
	if (due) clearTimeout(due.timer)
	unsaved.delete(n)
	saveVersion(n, { label: due?.label ?? `Before restoring v${version.n}`, source: due?.label ? 'agent' : 'edit' })
	const undo = versions.list(CANVASES, n)[0]?.n ?? null
	const label = `Restored v${version.n}${version.label ? ` (${version.label})` : ''}`
	// On a canvas that shows a plan, the old version's views are old drawings, not edits: nothing of them is written upstream.
	plans.reset(n)
	activity.settle(n) // what people did before the restore is theirs; what the restore changes is the restore's
	if (engineOf(n) === 'excalidraw') restoreScene(n, version.data.elements)
	else if (rooms.has(n)) rooms.get(n).room.loadSnapshot(version.data.room)
	else writeFileSync(docPath(n), JSON.stringify({ room: version.data.room }))
	activity.settle(n, { actor: { kind: 'canvas', name: 'restore' } })
	activity.note(n, { actor: null, text: `The canvas was restored to ${label.replace(/^Restored /, '')}: run \`summary\` before going on.` })
	const saved = snapshotNow(n, { label, source: 'restore' })
	if (!saved) return { ...version, data: undefined, unchanged: true } // it already looked like that
	// A version from when the canvas showed a plan, restored on a canvas that no longer does: its plan views are just shapes now.
	const orphaned = !plans.has(n) && [...(planGraph(n).nodes ?? []), ...(planGraph(n).groups ?? [])].filter((x) => x.meta?.plan).length
	// Nobody may be watching this one land.
	const after = currentDocument(n)
	if (!(tabs.get(n) ?? []).some((w) => !w.headless) && before && after) trail.record(CANVASES, n, { source: 'restore', label, changes: versions.diffShapes(before.shapes, after.shapes) })
	return { ...saved, undo, ...(orphaned && { plan: `This version has ${orphaned} shapes drawn from a plan, and the canvas is no longer bound to one: they are ordinary shapes now. \`plan bind SOURCE REF\` takes them up again.` }) }
}
/** Excalidraw merges by element version, so restored elements must outrank what tabs hold now. */
function restoreScene(n, target) {
	const open = scenes.get(n)
	const current = open ? open.elements : new Map(sceneElements(n).map((e) => [e.id, e]))
	const wanted = new Map(target.map((e) => [e.id, e]))
	const next = []
	for (const id of new Set([...current.keys(), ...wanted.keys()])) {
		const was = current.get(id), e = wanted.get(id)
		const version = Math.max(was?.version ?? 0, e?.version ?? 0) + 1
		next.push({ ...(e ?? was), ...(!e && { isDeleted: true }), version, versionNonce: randomBytes(4).readUInt32LE() })
	}
	if (!open) return writeFileSync(scenePath(n), JSON.stringify({ type: 'excalidraw', version: 2, source: 'toucan', elements: next, appState: {}, files: {} }))
	for (const e of next) open.elements.set(e.id, e)
	open.changed = Date.now()
	open.persist()
	for (const ws of open.sockets) if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'update', elements: next }))
}

// ---- routines: chores banked once, run on any canvas (server/routines.mjs) ---------------------
const routines = createRoutines({ shipped: join(ROOT, 'routines'), data: CANVASES })
const routineRow = ({ code, ...r }) => r

// ---- http ------------------------------------------------------------------
const MIME = { '.html': 'text/html', '.ttf': 'font/ttf', '.woff': 'font/woff', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' }
const publicUrl = (canvas) => `${PUBLIC_URL}/${canvas ? `?canvas=${canvas}` : ''}`

async function rawBody(req, limit = 8 << 20) {
	const chunks = []
	let size = 0
	for await (const c of req) {
		if ((size += c.length) > limit) throw new Error('body too large')
		chunks.push(c)
	}
	return Buffer.concat(chunks)
}
const body = async (req) => (await rawBody(req)).toString('utf8')
const json = (res, status, data) => {
	res.writeHead(status, { 'content-type': 'application/json' })
	res.end(JSON.stringify(data))
}

const server = createServer(async (req, res) => {
	const url = new URL(req.url, 'http://x')
	if (!hostOk(req.headers.host)) {
		res.writeHead(421, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' })
		return res.end(refusal(req.headers.host))
	}
	try {
		if (!url.pathname.startsWith('/api/')) return serveStatic(url, res)
		if (!authed(req, url)) return json(res, 401, { error: 'missing or bad token' })
		if (url.pathname === '/api/tldraw-license' && req.method === 'GET') {
			res.setHeader('Cache-Control', 'no-store')
			return json(res, 200, { licenseKey: tldrawLicenseKey })
		}
		const [, , route, canvas, sub, subName] = url.pathname.split('/')
		if (route === 'health' && !canvas) return json(res, 200, { ok: true, version: VERSION, pid: process.pid, managed: MANAGED, data: CANVASES, headless: headless.enabled, headlessPool: headless.stats() })
		if (route === 'canvases' && !canvas && req.method === 'GET') {
			const idx = readIndex()
			return json(res, 200, { canvases: canvasNames().map((n) => describe(n, idx)) })
		}
		if (route === 'canvases' && !canvas && req.method === 'POST') {
			const { name, title, description, engine = 'tldraw', from, graph, format, template, palette } = JSON.parse(await body(req))
			// A block (one diagram) or a starter (several, on one subject).
			const starter = template ? templateById(template) ?? starterById(template) : null
			if (template && !starter) return json(res, 400, { error: `no template ${template}: see toucan templates` })
			if (format && !Object.hasOwn(CANVAS_FORMATS, format)) return json(res, 400, { error: `format: one of ${Object.keys(CANVAS_FORMATS).join(', ')}` })
			if (!NAME.test(name ?? '')) return json(res, 400, { error: 'name: letters, digits, - and _, up to 64' })
			if (!ENGINES.includes(engine)) return json(res, 400, { error: `engine: one of ${ENGINES.join(', ')}` })
			if (palette && !CANVAS_PALETTES.includes(palette)) return json(res, 400, { error: `palette: one of ${CANVAS_PALETTES.join(', ')}` })
			if (canvasNames().includes(name)) return json(res, 409, { error: `${name} already exists` })
			if (from && !canvasNames().includes(from)) return json(res, 404, { error: `no canvas ${from} to copy from` })
			// Seeding goes through the graph, so it works across engines: tldraw → TG → Excalidraw, and back.
			const seed = starter ? await (starter.parts ? compose(starter) : layOut(starter)) : graph ?? (from ? graphOf(from) : null)
			const idx = readIndex()
			idx[name] = { title: title || starter?.title || name, description: description ?? starter?.use ?? '', engine, created: new Date().toISOString(), ...(from && { from }), ...((format ?? starter?.format ?? readIndex()[from]?.format) && { format: format ?? starter?.format ?? readIndex()[from]?.format }), ...(engine === 'tldraw' && (palette ?? readIndex()[from]?.palette) && (palette ?? readIndex()[from]?.palette) !== 'default' && { palette: palette ?? readIndex()[from]?.palette }) }
			writeIndex(idx)
			if (engine === 'excalidraw') writeFileSync(scenePath(name), JSON.stringify({ type: 'excalidraw', version: 2, source: 'toucan', elements: seed ? toExcalidrawElements(seed) : [], appState: {}, files: {} }))
			else if (seed) writeFileSync(seedPath(name), JSON.stringify(seed))
			return json(res, 201, describe(name, idx))
		}
		if (route === 'formats') return json(res, 200, { formats: formatList() })
		// Reload the page in every open tab (or one canvas's), headless pages too: after an upgrade, so they run the new code.
		if (route === 'reload' && req.method === 'POST') {
			if (canvas && !NAME.test(canvas)) return json(res, 400, { error: `bad canvas name ${canvas}` })
			let n = 0
			for (const [name, list] of tabs) if (!canvas || name === canvas) for (const w of list) if (w.readyState === 1) w.send(JSON.stringify({ type: 'reload' })), n++
			return json(res, 200, { reloaded: n, ...(canvas && { canvas }) })
		}
		// Every plugin on PATH, by kind, and the ones found but not trusted, with why (server/plugins.mjs).
		if (route === 'plugins' && req.method === 'GET') return json(res, 200, await plugins.list())
		// Plan sources (server/sources.mjs) and the catalog of views (lib/plan.mjs).
		if (route === 'sources' && req.method === 'GET') {
			const of = url.searchParams.get('canvas')
			return json(res, 200, { sources: await planSources.list(of && NAME.test(of) && canvasNames().includes(of) ? of : null) })
		}
		if (route === 'plan' && canvas === 'catalog') return json(res, 200, { kinds: Object.fromEntries(Object.entries(PLAN_KINDS).map(([k, v]) => [k, { title: v.title, about: v.about }])), text: catalogText() })
		if (route === 'profiles' && !canvas && req.method === 'GET') return json(res, 200, await profiles.list())
		// Dispatch connectors (server/dispatch.mjs): which there are, and where each can send work.
		if (route === 'dispatch' && req.method === 'GET') {
			try {
				if (!canvas) return json(res, 200, { connectors: await dispatch.connectors() })
				if (url.pathname.split('/')[4] === 'targets') return json(res, 200, { targets: await dispatch.targets(canvas, url.searchParams.get('query')) })
				return json(res, 404, { error: 'not found' })
			} catch (e) {
				return json(res, e.code === 'not_found' ? 404 : e.code === 'invalid' ? 400 : 502, { error: String(e.message ?? e) })
			}
		}
		if (route === 'profiles' && !canvas && req.method === 'POST') {
			try {
				const p = makeLocalProfile({ data: CANVASES, ...JSON.parse(await body(req)) })
				return json(res, 200, { ref: p.ref, name: p.name, file: p.file, workdir: p.workdir, context: p.context.map(({ text, ...c }) => c), problems: p.problems })
			} catch (e) {
				return json(res, e instanceof ProfileError ? 400 : 500, { error: String(e.message ?? e) })
			}
		}
		if (route === 'templates' && canvas) {
			const spec = templateById(canvas) ?? starterById(canvas)
			return spec ? json(res, 200, spec) : json(res, 404, { error: `no template ${canvas}` })
		}
		if (route === 'templates') return json(res, 200, { groups: TEMPLATE_GROUPS, templates: templateList() })
		if (route === 'routines') {
			const name = canvas // /api/routines/<name>
			if (!name && req.method === 'GET') {
				const kind = url.searchParams.get('kind'), engine = url.searchParams.get('engine')
				const list = routines.list().filter((r) => (!kind || r.kind === kind) && (!engine || r.engines.includes(engine)))
				return json(res, 200, { kinds: ROUTINE_KINDS, routines: list.map((r) => (url.searchParams.has('code') ? r : routineRow(r))) })
			}
			// Learning from work (server/worklog.mjs): chores agents keep doing by hand, and how routines are used.
			if (name === 'suggestions' && req.method === 'GET') {
				const min = Math.max(2, Number(url.searchParams.get('min')) || 3)
				return json(res, 200, { since: url.searchParams.get('since') ?? 'all', suggestions: worklog.suggest(worklog.read(CANVASES, url.searchParams.get('since')), { routines: routines.list(), min }) })
			}
			if (name === 'learn' && req.method === 'POST') {
				const { entries } = JSON.parse(String(await rawBody(req, 64 << 20)))
				return json(res, 200, { added: worklog.importEntries(CANVASES, entries, { engineOf, exists: (c) => canvasNames().includes(c) }) })
			}
			if (name === 'stats' && req.method === 'GET') return json(res, 200, worklog.stats(worklog.read(CANVASES, url.searchParams.get('since')), routines.list()))
			if (!NAME.test(name ?? '')) return json(res, 404, { error: 'not found' })
			if (req.method === 'GET') {
				const r = routines.get(name)
				return r ? json(res, 200, r) : json(res, 404, { error: `no routine ${name}` })
			}
			if (req.method === 'PUT') {
				const { code, title, description, engines, kind, when, args } = JSON.parse(await body(req))
				if (typeof code !== 'string' || !code.trim()) return json(res, 400, { error: 'code: the routine to bank' })
				if (['suggestions', 'stats', 'learn'].includes(name)) return json(res, 400, { error: `${name} is reserved; choose another name` })
				if (kind && !ROUTINE_KINDS.some((k) => k.id === kind)) return json(res, 400, { error: `kind: one of ${ROUTINE_KINDS.map((k) => k.id).join(', ')}` })
				return json(res, 200, routineRow(routines.save(name, { code, title, description, engines, kind, when, args })))
			}
			if (req.method === 'DELETE') return routines.remove(name) ? json(res, 200, { ok: true, restored: routines.get(name)?.source === 'shipped' }) : json(res, 404, { error: `${name} isn't banked here` })
			return json(res, 405, { error: 'method' })
		}
		if (route !== 'canvases' || !NAME.test(canvas ?? '')) return json(res, 404, { error: 'not found' })
		// A terminal agent hears what people did since its last command along with this one's answer (bin/toucan.mjs).
		// The chat panel's agent hears between its tool calls instead (server/codex.mjs), so not here as well.
		const reading = typeof req.headers['x-toucan-agent'] === 'string' ? req.headers['x-toucan-agent'].slice(0, 40) : null
		if (reading && reading !== 'Codex' && speaker(canvas, reading) === reading && (rooms.has(canvas) || scenes.has(canvas))) {
			const told = activityFor(`cli:${canvas}:${reading}`, canvas, { mine: (a) => a?.kind === 'agent' && a.name === reading })
			if (told) {
				res.setHeader('x-toucan-activity', encodeURIComponent(told.text.slice(0, 6000)))
				told.ack()
			}
		}

		if (sub === 'info' && req.method === 'GET') return json(res, 200, canvasNames().includes(canvas) ? describe(canvas, readIndex()) : { name: canvas, engine: 'tldraw', new: true })
		// The canvas as a picture, for a view of it somewhere else (the MCP App in lib/mcp.mjs): drawn only when it changed
		// since `since`, and drawn quietly, as nobody's edit, so a view that keeps looking doesn't show as an agent at work.
		// SVG-first fast path: serves a cached SVG or lightweight server-side SVG preview when `fast=1` or no live tab is open,
		// avoiding cold Chromium launches while keeping full browser-rendered SVG when a live tab is attached.
		if (sub === 'picture' && req.method === 'GET') {
			if (!canvasNames().includes(canvas)) return json(res, 404, { error: `no canvas ${canvas}` })
			const info = describe(canvas, readIndex())
			const head = { canvas, title: info.title, engine: info.engine, shapes: info.shapes, updated: info.updated, url: publicUrl(canvas) }
			const keysParam = url.searchParams.get('keys') ?? ''
			if (!keysParam && String(info.updated) === url.searchParams.get('since')) return json(res, 200, { ...head, same: true })
			const fast = url.searchParams.get('fast') === '1' || url.searchParams.get('mode') === 'fast'
			const hasLiveTab = (tabs.get(canvas) ?? []).some((w) => w.readyState === 1)
			const useFast = fast || !hasLiveTab
			const cacheKey = `${canvas}:${useFast ? 'fast' : 'live'}:${keysParam}`
			const cached = pictureCache.get(cacheKey, info.updated)
			if (cached) return json(res, 200, { ...head, svg: cached.svg, width: cached.width, height: cached.height, source: cached.source, cached: true })
			const serverPreview = () => {
				if (!info.shapes) return { svg: null, width: 0, height: 0, source: 'server-svg' }
				return renderGraphSvg(graphOf(canvas), { title: info.title, padding: 24, keys: keysParam || null })
			}
			if (useFast) {
				const fastPic = serverPreview()
				if (fastPic.svg || !info.shapes) {
					if (fastPic.svg) pictureCache.set(cacheKey, canvas, info.updated, fastPic)
					return json(res, 200, { ...head, svg: fastPic.svg, width: fastPic.width, height: fastPic.height, source: fastPic.source })
				}
			}
			// The tab draws it, and is ahead of the count here for a moment after an edit, so only it can say the canvas is empty.
			try {
				const svgOpts = { padding: 24, ...(keysParam && { keys: keysParam.split(',').filter(Boolean) }) }
				const r = await run(canvas, `return toucan.svg(${JSON.stringify(svgOpts)})`, { timeoutMs: 20000, agent: 'toucan', internal: true, read: true })
				const result = { svg: r?.svg ?? null, width: r?.width ?? 0, height: r?.height ?? 0, source: 'browser-svg' }
				if (result.svg) pictureCache.set(cacheKey, canvas, info.updated, result)
				return json(res, 200, { ...head, ...result })
			} catch (e) {
				const fallback = serverPreview()
				if (fallback.svg) {
					pictureCache.set(cacheKey, canvas, info.updated, fallback)
					return json(res, 200, { ...head, svg: fallback.svg, width: fallback.width, height: fallback.height, source: fallback.source })
				}
				return json(res, 200, { ...head, svg: null, ...(info.shapes && { error: String(e.message ?? e) }) })
			}
		}
		if (sub === 'spatial-context' && req.method === 'GET') {
			if (!canvasNames().includes(canvas)) return json(res, 404, { error: `no canvas ${canvas}` })
			let viewport = null
			const viewportParam = url.searchParams.get('viewport')
			if (viewportParam !== null && viewportParam !== '') {
				try {
					viewport = parseViewportParam(viewportParam)
				} catch (e) {
					return json(res, 400, { error: String(e.message ?? e) })
				}
			}
			const parseOptionalNum = (name, { integer = false, min = 0, strictMin = false } = {}) => {
				const raw = url.searchParams.get(name)
				if (raw === null || raw === '') return { ok: true, value: undefined }
				const n = Number(raw)
				const valid = Number.isFinite(n) && (!integer || Number.isInteger(n)) && (strictMin ? n > min : n >= min)
				if (!valid) return { ok: false, error: `${name}: expected a ${integer ? 'whole ' : ''}number ${strictMin ? '>' : '>='} ${min}` }
				return { ok: true, value: n }
			}
			const maxInVp = parseOptionalNum('maxInViewport', { integer: true, min: 0 })
			if (!maxInVp.ok) return json(res, 400, { error: maxInVp.error })
			const radius = parseOptionalNum('clusterRadius', { min: 0, strictMin: true })
			if (!radius.ok) return json(res, 400, { error: radius.error })
			const marginOpt = parseOptionalNum('margin', { min: 0 })
			if (!marginOpt.ok) return json(res, 400, { error: marginOpt.error })

			if (!await waitForGraphEdits(canvas)) return json(res, 503, { error: 'The latest canvas edit is still syncing. Try again shortly.' })
			const info = describe(canvas, readIndex())
			const tg = graphOf(canvas)
			const context = buildSpatialContext(tg, {
				viewport,
				maxInViewport: maxInVp.value,
				clusterRadius: radius.value,
				margin: marginOpt.value,
			})
			const includePicture = url.searchParams.get('includePicture') === '1' || url.searchParams.get('includePicture') === 'true'
			let picture = undefined
			if (includePicture) {
				const picKeys = viewport ? context.inViewport.map((s) => s.key) : null
				if (viewport && !picKeys.length) {
					picture = { svg: null, width: 0, height: 0, source: 'server-svg' }
				} else if (!info.shapes && !context.metrics.totalShapes) {
					picture = { svg: null, width: 0, height: 0, source: 'server-svg' }
				} else {
					const picCacheKey = `${canvas}:spatial:${picKeys ? picKeys.join(',') : 'all'}`
					const cached = pictureCache.get(picCacheKey, info.updated)
					if (cached) {
						picture = { svg: cached.svg, width: cached.width, height: cached.height, source: cached.source, cached: true }
					} else {
						const rendered = renderGraphSvg(tg, { title: info.title, padding: 24, keys: picKeys })
						if (rendered.svg) pictureCache.set(picCacheKey, canvas, info.updated, rendered)
						picture = rendered
					}
				}
			}
			return json(res, 200, {
				canvas,
				title: info.title,
				engine: info.engine,
				updated: info.updated,
				...context,
				...(includePicture && { picture }),
			})
		}
		if (sub === 'graph' && req.method === 'GET') {
			const format = url.searchParams.get('format') ?? 'tg'
			if (!FORMATS[format]?.export) return json(res, 400, { error: `format: one of ${Object.keys(FORMATS).join(', ')}` })
			if (!await waitForGraphEdits(canvas)) return json(res, 503, { error: 'The latest canvas edit is still syncing. Try again shortly.' })
			const tg = { ...graphOf(canvas, { raw: url.searchParams.has('raw') }), canvas }
			if (format === 'tg') return json(res, 200, tg)
			res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
			return res.end(FORMATS[format].export(tg, { title: readIndex()[canvas]?.title }))
		}
		if (sub === 'seed' && req.method === 'GET') return existsSync(seedPath(canvas)) ? json(res, 200, JSON.parse(readFileSync(seedPath(canvas), 'utf8'))) : (res.writeHead(204), res.end())
		if (sub === 'seed' && req.method === 'DELETE') {
			rmSync(seedPath(canvas), { force: true })
			return json(res, 200, { ok: true })
		}
		if (sub === 'meta' && req.method === 'PATCH') {
			const patch = JSON.parse(await body(req))
			const idx = readIndex()
			const cur = idx[canvas] ?? { created: null }
			for (const k of ['title', 'description']) if (typeof patch[k] === 'string') cur[k] = patch[k]
			if (typeof patch.format === 'string') {
				if (patch.format && !Object.hasOwn(CANVAS_FORMATS, patch.format)) return json(res, 400, { error: `format: one of ${Object.keys(CANVAS_FORMATS).join(', ')}` })
				if (patch.format) cur.format = patch.format
				else delete cur.format
				broadcast(canvas, { type: 'format', format: cur.format ?? null })
			}
			// The palette everyone sees on a tldraw canvas, unless their browser picks its own (app/theme.ts).
			if (typeof patch.palette === 'string') {
				if (patch.palette && !CANVAS_PALETTES.includes(patch.palette)) return json(res, 400, { error: `palette: one of ${CANVAS_PALETTES.join(', ')}, or "" for the default` })
				if (patch.palette && patch.palette !== 'default') cur.palette = patch.palette
				else delete cur.palette
				broadcast(canvas, { type: 'palette', palette: cur.palette ?? null })
			}
			if (typeof patch.profile === 'string') {
				// Checked before it's kept: a profile that can't load would leave the canvas with no agent at all.
				let loaded = null
				if (patch.profile) {
					try {
						loaded = await profiles.get(patch.profile, { fresh: true })
					} catch (e) {
						return json(res, 400, { error: String(e.message ?? e) })
					}
				}
				if ((cur.profile ?? '') !== patch.profile) {
					if (loaded) (cur.profile = loaded.ref), bound.set(canvas, loaded)
					else delete cur.profile, bound.delete(canvas)
					idx[canvas] = cur
					writeIndex(idx)
					await chat.rebind(canvas, loaded)
				}
			}
			idx[canvas] = cur
			writeIndex(idx)
			return json(res, 200, describe(canvas, idx))
		}
		if (sub === 'thumb' && req.method === 'PUT') {
			const png = await rawBody(req, 4 << 20)
			if (png.subarray(1, 4).toString() !== 'PNG') return json(res, 400, { error: 'expected a PNG' })
			const digest = payloadDigest(png)
			const path = thumbPath(canvas)
			if (existsSync(path) && (thumbDigests.get(canvas) ?? payloadDigest(readFileSync(path))) === digest) {
				thumbDigests.set(canvas, digest)
				return json(res, 200, { ok: true, unchanged: true })
			}
			writeFileSync(path, png)
			thumbDigests.set(canvas, digest)
			return json(res, 200, { ok: true })
		}
		if (sub === 'thumb' && req.method === 'GET') {
			if (!existsSync(thumbPath(canvas))) return json(res, 404, { error: 'no thumbnail yet' })
			res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000, immutable' })
			return res.end(readFileSync(thumbPath(canvas)))
		}
		// Archiving moves the canvas's files aside (canvases/.archive/<name>-<time>/); nothing is deleted.
		if (sub === 'archive' && req.method === 'POST') {
			if ((tabs.get(canvas) ?? []).length || rooms.has(canvas) || scenes.has(canvas)) return json(res, 409, { error: `${canvas} is open in a tab — close it first` })
			const dest = join(ARCHIVE, `${canvas}-${new Date().toISOString().replace(/[:.]/g, '-')}`)
			mkdirSync(dest, { recursive: true })
			plans.forget(canvas)
			reflexes.forget(canvas)
			thumbDigests.delete(canvas)
			pictureCache.invalidate(canvas)
			// Its pictures move with it, so documents mustn't keep pointing at where they were.
			for (const r of renditions.list(CANVASES, canvas)) {
				try {
					renditions.unregister(canvas, r.name)
				} catch (e) {
					console.error(`catalogue entry for ${canvas}/${r.name} not removed: ${e.message}`)
				}
			}
			for (const f of [docPath(canvas), scenePath(canvas), seedPath(canvas), scriptsDir(canvas), thumbPath(canvas), trail.trailPath(CANVASES, canvas), versions.versionsDir(CANVASES, canvas), threads.threadsPath(CANVASES, canvas), planPath(CANVASES, canvas), reflexesPath(CANVASES, canvas), reviewDir(CANVASES, canvas), filesDir(canvas), renditions.renditionsDir(CANVASES, canvas)]) if (existsSync(f)) renameSync(f, join(dest, f.slice(CANVASES.length + 1)))
			chat.forgetThreads(canvas)
			const idx = readIndex()
			if (idx[canvas]) writeFileSync(join(dest, 'index-entry.json'), JSON.stringify(idx[canvas], null, 2) + '\n')
			delete idx[canvas]
			writeIndex(idx)
			return json(res, 200, { ok: true, archivedTo: dest })
		}

		if (!sub && req.method === 'GET') {
			if (engineOf(canvas) === 'excalidraw') return json(res, 200, { type: 'excalidraw', elements: sceneElements(canvas) })
			if (rooms.has(canvas)) return json(res, 200, { room: rooms.get(canvas).room.getCurrentSnapshot() })
			return existsSync(docPath(canvas)) ? json(res, 200, JSON.parse(readFileSync(docPath(canvas), 'utf8'))) : json(res, 404, { error: 'empty' })
		}
		// Reflexes: what the canvas does by itself (server/reflexes.mjs). /reflexes, /reflexes/NAME, /reflexes/NAME/try,
		// /reflexes/asks[/ID/dismiss], /reflexes/wake, /reflexes/suggest.
		if (sub === 'reflexes') {
			const action = url.pathname.split('/')[6]
			const input = ['POST', 'PATCH'].includes(req.method) ? JSON.parse((await body(req)) || '{}') : {}
			try {
				if (!subName && req.method === 'GET') return json(res, 200, { ...reflexes.status(canvas), tree: reflexes.tree(canvas) })
				if (!subName && req.method === 'POST') {
					const by = speaker(canvas, input.agent)
					if (input.starter) return json(res, 200, { added: reflexes.addStarter(canvas, String(input.starter), { status: input.status, by }) })
					return json(res, 200, { added: [reflexes.add(canvas, { ...input.node, by }, { before: input.before })] })
				}
				if (subName === 'asks' && req.method === 'GET') return json(res, 200, { asks: reflexes.asks(canvas, url.searchParams.has('all')) })
				if (subName === 'asks' && action && req.method === 'POST') return json(res, 200, reflexes.closeAsk(canvas, action, url.pathname.split('/')[7] === 'answered' ? 'answered' : 'dismissed'))
				if (subName === 'wake' && req.method === 'POST') return json(res, 200, reflexes.setWake(canvas, input.on))
				if (subName === 'suggest' && req.method === 'GET') return json(res, 200, { suggestions: reflexes.suggest(canvas) })
				if (subName && action === 'try' && req.method === 'POST') return json(res, 200, await reflexes.trial(canvas, subName, typeof input.stage === 'string' ? input.stage : undefined))
				if (subName && req.method === 'PATCH') return json(res, 200, reflexes.setStatus(canvas, subName, input.status))
				if (subName && req.method === 'DELETE') return json(res, 200, { removed: reflexes.remove(canvas, subName) })
				return json(res, 404, { error: 'not found' })
			} catch (e) {
				if (e instanceof ReflexError || e instanceof SyntaxError) return json(res, 400, { error: e.message })
				return json(res, 500, { error: String(e.message ?? e) })
			}
		}
		if (sub === 'exec' && req.method === 'POST') {
			const { code, timeoutMs, label, agent, doing } = JSON.parse(await body(req))
			try {
				return json(res, 200, { ok: true, result: await exec(canvas, code, timeoutMs, label, { agent, doing, background: true }) })
			} catch (e) {
				return json(res, 200, { ok: false, error: String(e.message ?? e) })
			}
		}
		if (sub === 'routines' && NAME.test(subName ?? '') && url.pathname.endsWith('/run') && req.method === 'POST') {
			const routine = routines.get(subName)
			if (!routine) return json(res, 404, { error: `no routine ${subName}` })
			if (!routine.engines.includes(engineOf(canvas))) return json(res, 400, { error: `${routine.title} runs on ${routine.engines.join(', ')}; this canvas runs ${engineOf(canvas)}` })
			// An agent running it names itself; from the Routines menu it's the person's own action, shown as "toucan".
			const { args, agent } = JSON.parse((await body(req)) || '{}')
			try {
				return json(res, 200, { ok: true, result: await exec(canvas, routines.program(routine, args), 120000, `routine ${subName}`, { agent: agent || 'toucan', doing: `running ${routine.title}`, background: Boolean(agent) }) })
			} catch (e) {
				return json(res, 200, { ok: false, error: String(e.message ?? e) })
			}
		}
		if (sub === 'review') {
			const action = url.pathname.split('/')[6]
			const dir = reviewDir(CANVASES, canvas)
			try {
				if (!subName && req.method === 'POST') {
					let input
					try { input = JSON.parse(await body(req)) }
					catch (err) { throw new ReviewError(err instanceof SyntaxError ? 400 : 413, 'expected a JSON review mutation up to 8 MiB') }
					// Recheck after reading the body: the canvas may have been archived meanwhile.
					if (!canvasNames().includes(canvas)) throw new ReviewError(404, 'no such canvas')
					return json(res, 200, reviewWrite(dir, input))
				}
				if (subName === 'matrix' && !action && req.method === 'PUT') {
					let input
					try { input = JSON.parse(await body(req)) }
					catch (err) { throw new ReviewError(err instanceof SyntaxError ? 400 : 413, 'expected a JSON review matrix manifest') }
					if (!canvasNames().includes(canvas)) throw new ReviewError(404, 'no such canvas')
					return json(res, 200, reviewMatrixPut(dir, input, { canvas }))
				}
				if (!canvasNames().includes(canvas)) throw new ReviewError(404, 'no such canvas')
				if (!subName && req.method === 'GET') return json(res, 200, reviewView(dir, url.searchParams.get('producer')))
				if (subName === 'matrix' && !action && req.method === 'GET') return json(res, 200, reviewMatrixGet(dir))
				if (subName && action === 'image' && req.method === 'GET') {
					const { type, bytes } = reviewImage(dir, subName)
					res.writeHead(200, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' })
					return res.end(bytes)
				}
				return json(res, 404, { error: 'unknown review route' })
			} catch (err) {
				if (err instanceof ReviewError) return json(res, err.status, { error: err.message })
				throw err
			}
		}
		if (sub === 'threads') {
			const n = /^\d+$/.test(subName ?? '') ? Number(subName) : null
			const action = url.pathname.split('/')[6]
			const input = req.method === 'POST' ? JSON.parse((await body(req)) || '{}') : {}
			// An agent speaks under its name; the chat panel's, which runs the CLI as "Codex", under the canvas's agent's.
			if (input.author?.kind === 'agent') input.author = { kind: 'agent', name: speaker(canvas, input.author.name || 'agent').replace(/^agent$/, 'Agent') }
			try {
				if (subName === undefined && req.method === 'GET') {
					const all = threadsView(canvas).filter((t) => url.searchParams.has('all') || t.status === 'open')
					const notes = pagesOf(canvas).reduce((n, page) => n + threads.adoptableNotes(CANVASES, canvas, graphOf(canvas, page ? { page } : undefined)).length, 0)
					return json(res, 200, { threads: all.map((t) => ({ ...t, attached: threads.describeAnchor(t, graphForThread(canvas, t)) })), notes })
				}
				if (subName === 'adopt-notes' && req.method === 'POST') {
					const agents = await knownAgents(), connectors = connectorNames()
					const adopted = pagesOf(canvas).flatMap((page) => threads.adoptNotes(CANVASES, canvas, graphOf(canvas, page ? { page } : undefined), page, (text) => whoIn(text, agents, connectors)))
					// A note that names an agent is a request to it: that agent starts on it, each in its own thread.
					const started = adopted.filter((t) => (t.agent || t.dispatch) && t.status === 'open' && input.start !== false)
					for (const t of started) routeThread(canvas, t, 'agent', input.mode)
					announceThreads(canvas)
					return json(res, 200, { adopted: adopted.length, started: started.map((t) => ({ id: t.id, agent: t.agent?.name ?? threads.dispatchName(t.dispatch) })) })
				}
				if (subName === 'close' && !action && req.method === 'POST') {
					const closed = threads.closeMany(CANVASES, canvas, { by: input.author, mode: input.mode, targets: input.targets }, (t) => threadWithWork(canvas, t))
					if (closed) announceThreads(canvas)
					return json(res, 200, { closed })
				}
				if (subName === undefined && req.method === 'POST') {
					// Its agent: one asked for (`threads new --for agog/kiefer`, `--to bb:project:x`), or the first "@…" in what was said.
					let who
					try {
						who = input.dispatch ? { dispatch: await named(input.dispatch) } : input.agent ? profileCard(await profiles.get(String(input.agent), { fresh: true })) : await mentioned(input.text)
						if (who?.dispatch && !who.dispatch.name) who = { dispatch: await named(who.dispatch) }
					} catch (e) {
						return json(res, 400, { error: String(e.message ?? e) })
					}
					const thread = threads.create(CANVASES, canvas, { anchor: input.anchor, author: input.author, text: input.text, ...(who?.dispatch ? { dispatch: who.dispatch } : { agent: who }) })
					commented(canvas, thread, 'started')
					if (asksAgent(input)) threads.relay(CANVASES, canvas, thread.id)
					routeThread(canvas, thread, input.ask, input.mode)
					announceThreads(canvas)
					return json(res, 201, thread)
				}
				if (n === null) return json(res, 404, { error: 'not found' })
				if (!action && req.method === 'GET') return json(res, 200, { ...threads.get(CANVASES, canvas, n), attached: threads.describeAnchor(threads.get(CANVASES, canvas, n), graphForThread(canvas, threads.get(CANVASES, canvas, n))) })
				if (req.method !== 'POST') return json(res, 405, { error: 'method' })
				let thread
				if (action === 'messages') {
					// Naming another agent ("@edie, can you take this?", "@bb:project:edie") hands the thread to it. Agents may too.
					if (asksAgent(input)) threads.relay(CANVASES, canvas, n)
					const who = await mentioned(input.text)
					if (who) await handOver(canvas, n, who)
					thread = threads.reply(CANVASES, canvas, n, { author: input.author, text: input.text, needsInput: input.needsInput })
					commented(canvas, thread, 'replied in')
					routeThread(canvas, thread, input.ask, input.mode)
				} else if (action === 'close') thread = threads.close(CANVASES, canvas, n, { by: input.author, reply: input.text })
				else if (action === 'reopen') thread = threads.reopen(CANVASES, canvas, n)
				else if (action === 'agent') {
					// { agent: "source/id" } gives the thread to that agent; "" or null gives it back to the canvas's.
					let agent = null
					if (input.agent) {
						try {
							agent = profileCard(await profiles.get(String(input.agent), { fresh: true }))
						} catch (e) {
							return json(res, 400, { error: String(e.message ?? e) })
						}
					}
					thread = await handOver(canvas, n, agent)
				} else if (action === 'dispatch') {
					// { connector, target } sends the thread's work to an agent elsewhere; with ask "agent" it starts at once.
					try {
						thread = await handOver(canvas, n, { dispatch: await named(input) })
					} catch (e) {
						if (e instanceof threads.Invalid) throw e
						return json(res, 400, { error: String(e.message ?? e) })
					}
					if (input.ask === 'agent') routeThread(canvas, thread, 'agent', input.mode, true)
				} else if (action === 'route') {
					if (asksAgent(input)) threads.relay(CANVASES, canvas, n)
					thread = threads.get(CANVASES, canvas, n)
					routeThread(canvas, thread, input.ask, input.mode, true)
				} else if (action === 'stop') {
					thread = threads.get(CANVASES, canvas, n)
					const work = workOf(canvas, n)
					if (work.remote) {
						await dispatch.stop(work.remote.connector, work.remote.handle).catch(() => {})
						if (work.working) (work.working = false), threads.agentAnswered(CANVASES, canvas, n, 'Stopped.', work.remote.name, 'stopped')
					} else {
						work.stop = true // if its turn hasn't started yet, it stops as soon as it does
						await chat.stopThread(canvas, n)
					}
				} else if (action === 'approve') {
					thread = threads.get(CANVASES, canvas, n)
					chat.answer(input.key, input.decision)
				} else return json(res, 404, { error: 'not found' })
				announceThreads(canvas)
				return json(res, 200, thread)
			} catch (e) {
				if (e instanceof threads.NotFound) return json(res, 404, { error: e.message })
				if (e instanceof threads.Invalid) return json(res, 400, { error: e.message })
				throw e
			}
		}
		if (sub === 'versions') {
			const n = /^\d+$/.test(subName ?? '') ? Number(subName) : null
			const action = url.pathname.split('/')[6]
			if (subName === undefined && req.method === 'GET') return json(res, 200, { versions: versions.list(CANVASES, canvas), current: (() => { const d = currentDocument(canvas); return !d || versions.isCurrent(CANVASES, canvas, d.shapes) })() })
			if (subName === undefined && req.method === 'POST') {
				const { label, source } = JSON.parse((await body(req)) || '{}')
				if (typeof label !== 'string' || !label.trim()) return json(res, 400, { error: 'label: what to call this version' })
				const saved = snapshotNow(canvas, { label: label.trim(), named: true, source: source === 'agent' ? 'agent' : 'edit' })
				return saved ? json(res, 201, saved) : json(res, 404, { error: 'nothing to save yet' })
			}
			if (n === null) return json(res, 404, { error: 'not found' })
			const version = versions.read(CANVASES, canvas, n)
			if (!version) return json(res, 404, { error: `no version ${n}` })
			if (!action && req.method === 'GET') return json(res, 200, { ...version, engine: engineOf(canvas) })
			if (action === 'graph' && req.method === 'GET') {
				const format = url.searchParams.get('format') ?? 'tg'
				if (!FORMATS[format]?.export) return json(res, 400, { error: `format: one of ${Object.keys(FORMATS).join(', ')}` })
				const tg = { ...(engineOf(canvas) === 'excalidraw' ? fromExcalidraw(version.data.elements) : fromTldraw((version.data.room.documents ?? []).map((d) => d.state))), canvas }
				if (format === 'tg') return json(res, 200, tg)
				res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
				return res.end(FORMATS[format].export(tg, {}))
			}
			if (action === 'restore' && req.method === 'POST') return json(res, 200, restoreVersion(canvas, version))
			return json(res, 405, { error: 'method' })
		}
		// Kits (server/kits.mjs): templates kit shapes are drawn from. `?shared=1` puts or removes one for every canvas.
		if (sub === 'kits') {
			if (!canvasNames().includes(canvas)) return json(res, 404, { error: `no canvas ${canvas}` })
			const shared = url.searchParams.get('shared') === '1'
			try {
				if (!subName && req.method === 'GET') return json(res, 200, { kits: kits.list(canvas) })
				if (!subName && req.method === 'POST') return json(res, 200, kits.reload(canvas))
				if (subName && req.method === 'GET') return json(res, 200, kits.get(canvas, subName))
				if (subName && req.method === 'PUT') return json(res, 200, kits.put(canvas, subName, JSON.parse(await body(req) || '{}'), { shared }))
				if (subName && req.method === 'DELETE') return json(res, 200, kits.remove(canvas, subName, { shared }))
			} catch (e) {
				if (e instanceof KitError) return json(res, e.status, { error: e.message })
				if (e instanceof SyntaxError) return json(res, 400, { error: `not JSON: ${e.message}` })
				throw e
			}
			return json(res, 405, { error: 'method' })
		}
		// Diagrams laid out by a diagram engine (server/diagrams.mjs, lib/diagram.mjs). The answers carry `place`, which the
		// caller puts on the canvas with toucan.diagram.place: the server never draws into a tab on its own.
		if (sub === 'diagrams') {
			if (!canvasNames().includes(canvas)) return json(res, 404, { error: `no canvas ${canvas}` })
			const action = url.pathname.split('/')[6]
			try {
				if (!subName && req.method === 'GET') return json(res, 200, { diagrams: diagrams.list(canvas) })
				if (subName && !action && req.method === 'GET') return json(res, 200, diagrams.get(canvas, subName))
				if (subName && !action && req.method === 'PUT') return json(res, 200, await diagrams.put(canvas, subName, JSON.parse(await body(req) || '{}')))
				if (subName && !action && req.method === 'DELETE') return json(res, 200, diagrams.release(canvas, subName))
				if (subName && action === 'redraw' && req.method === 'POST') return json(res, 200, await diagrams.redraw(canvas, subName))
				if (subName && action === 'sync' && req.method === 'POST') return json(res, 200, await diagrams.sync(canvas, subName, JSON.parse(await body(req) || '{}').now))
			} catch (e) {
				if (e instanceof DiagramError) return json(res, e.status, { error: e.message })
				if (e instanceof SyntaxError) return json(res, 400, { error: `not JSON: ${e.message}` })
				throw e
			}
			return json(res, 405, { error: 'method' })
		}
		if (sub === 'files' && req.method === 'GET' && !canvasNames().includes(canvas)) return json(res, 404, { error: `no canvas ${canvas}` }) // it hands out a place to write
		if (sub === 'files' && req.method === 'GET') return json(res, 200, { dir: filesDir(canvas), files: listFiles(canvas) })
		// The agent this canvas works with (server/profiles.mjs).
		if (sub === 'profile' && req.method === 'GET') {
			const ref = readIndex()[canvas]?.profile
			if (!ref) return json(res, 200, { profile: null })
			try {
				const p = await profileOf(canvas)
				return json(res, 200, { profile: { ...profileCard(p), workdir: p.workdir, context: p.context.map(({ text, ...c }) => c), skills: p.skills, references: p.references, problems: p.problems } })
			} catch (e) {
				return json(res, 200, { profile: { ref, error: String(e.message ?? e) } })
			}
		}
		// A canvas's agent may share folders in References, and this server may not have loaded it since it started.
		if ((sub === 'references' || sub === 'reference' || sub === 'show') && readIndex()[canvas]?.profile && !bound.has(canvas)) await profileOf(canvas).catch(() => null)
		// References: files and pages people read beside the canvas (server/references.mjs).
		if ((sub === 'references' || sub === 'reference' || sub === 'show') && !canvasNames().includes(canvas)) return json(res, 404, { error: `no canvas ${canvas}` })
		if (sub === 'references' && req.method === 'GET') return json(res, 200, await refs.listRefsCached(canvas, refs.rootsOf(canvas, { filesDir, agent: bound.get(canvas)?.references ?? [] })))
		if (sub === 'reference' && req.method === 'GET') {
			const ref = url.searchParams.get('ref') ?? ''
			if (/^https?:\/\//i.test(ref)) {
				let page
				try {
					page = await refs.fetchExternal(ref)
				} catch (e) {
					return json(res, 502, { error: String(e.message ?? e) })
				}
				const kind = refs.kindOfType(page.type, page.url)
				res.writeHead(200, { 'content-type': page.type, 'content-length': page.body.length, 'x-toucan-kind': kind, 'x-toucan-url': encodeURI(page.url), 'x-toucan-status': String(page.status), ...refs.SAFE_HEADERS })
				return res.end(page.body)
			}
			const file = refs.resolveRef(ref, refs.rootsOf(canvas, { filesDir, agent: bound.get(canvas)?.references ?? [] }))
			if (file.error) return json(res, 404, { error: file.error })
			return refs.sendFile(res, file)
		}
		// An agent puts something in front of people: every open tab opens it in the References panel.
		if (sub === 'show' && req.method === 'POST') {
			const { ref: asked = '', path, agent } = JSON.parse(await body(req))
			const roots = refs.rootsOf(canvas, { filesDir, agent: bound.get(canvas)?.references ?? [] })
			const ref = path ? refs.refForPath(path, roots) : String(asked)
			if (!ref) return json(res, 400, { error: `${path} isn't in this canvas's files or its project, so people can't open it. Put it in ${filesDir(canvas)}.` })
			if (!/^https?:\/\//i.test(ref)) {
				const file = refs.resolveRef(ref, roots)
				if (file.error) return json(res, 400, { error: file.error })
			} else {
				try {
					new URL(ref)
				} catch {
					return json(res, 400, { error: `not a web address: ${ref}` })
				}
			}
			broadcast(canvas, { type: 'show', ref, agent: speaker(canvas, agent) })
			return json(res, 200, { ok: true, ref, tabs: (tabs.get(canvas) ?? []).filter((w) => !w.headless).length })
		}
		// A block or a starter, added to the canvas beside what's there: what a canvas *has*, not what it *is*.
		if (sub === 'add' && req.method === 'POST') {
			const { template, agent } = JSON.parse(await body(req))
			const spec = templateById(template) ?? starterById(template)
			if (!spec) return json(res, 404, { error: `no template ${template}: see toucan templates` })
			try {
				const tg = await (spec.parts ? compose(spec) : layOut(spec))
				const here = await exec(canvas, 'const g = toucan.graph(); return { keys: [...g.nodes, ...g.groups].map((n) => n.key), boxes: [...g.nodes, ...g.groups].map((n) => n.box).filter(Boolean) }', 30000, undefined, { agent: agent || 'toucan', doing: `adding ${spec.title}`, background: Boolean(agent) })
				const { prefix } = placeBeside(tg, here)
				const result = await exec(canvas, `return await toucan.applyGraph(${JSON.stringify(tg)})`, 120000, `add ${spec.title}`, { agent: agent || 'toucan', doing: `adding ${spec.title}`, background: Boolean(agent) })
				return json(res, 200, { ok: true, added: spec.title, ...(prefix && { keysPrefixed: prefix }), result })
			} catch (e) {
				return json(res, 200, { ok: false, error: String(e.message ?? e) })
			}
		}
		// The agent says what it is about to do, and optionally points at shapes (keys): every tab shows it.
		if (sub === 'say' && req.method === 'POST') {
			const { agent, text = '', keys = [] } = JSON.parse(await body(req))
			broadcast(canvas, { type: 'agent-say', agent: speaker(canvas, agent), text: String(text).slice(0, 200), keys: [keys].flat().map(String).slice(0, 50) })
			return json(res, 200, { ok: true, tabs: (tabs.get(canvas) ?? []).filter((w) => !w.headless).length })
		}
		// A plan: the system of record this canvas shows views of (server/plan.mjs).
		if (sub === 'plan') {
			const action = subName, id = url.pathname.split('/')[6]
			let input = {}
			try {
				if (['POST', 'PATCH', 'PUT'].includes(req.method)) input = JSON.parse((await body(req)) || '{}')
			} catch (e) {
				return json(res, 400, { error: `the request body isn't JSON: ${e.message}` })
			}
			if (!input || typeof input !== 'object' || Array.isArray(input)) return json(res, 400, { error: 'the request body must be a JSON object' })
			try {
				// Whoever reads the plan from here is told what upstream says now, not what it said when a tab was last open.
				if (req.method === 'GET' && (!action || action === 'items' || action === 'views')) await plans.fresh(canvas)
				if (!action && req.method === 'GET') return json(res, 200, plans.status(canvas))
				if (!canvasNames().includes(canvas)) return json(res, 404, { error: `no canvas ${canvas}` })
				if (action === 'bind' && req.method === 'POST') {
					// A file named by where it is on disk, when that's somewhere this canvas can read.
					const roots = refs.rootsOf(canvas, { filesDir })
					const ref = input.path ? refs.refForPath(input.path, roots) : input.ref
					if (input.path && !ref) return json(res, 400, { error: `${input.path} isn't in this canvas's files folder or its project, so the canvas can't keep reading it. Copy it to ${filesDir(canvas)} (\`plan bind file PATH --copy\` does that).` })
					return json(res, 200, await plans.bind(canvas, { name: input.name, ref, views: input.views ?? [] }))
				}
				if (!action && req.method === 'DELETE') return json(res, 200, await plans.unbind(canvas))
				if (action === 'sync' && req.method === 'POST') return json(res, 200, await plans.sync(canvas))
				if (action === 'items' && req.method === 'GET') {
					const plan = plans.items(canvas)
					return json(res, 200, url.searchParams.has('text') ? { text: itemsText(plan) } : plan)
				}
				if (action === 'views' && !id && req.method === 'GET') return json(res, 200, { views: plans.status(canvas).views ?? [] })
				if (action === 'views' && !id && req.method === 'POST') return json(res, 200, await plans.putView(canvas, input))
				if (action === 'views' && id && req.method === 'PATCH') return json(res, 200, await plans.setView(canvas, decodeURIComponent(id), input))
				if (action === 'views' && id && req.method === 'DELETE') return json(res, 200, await plans.removeView(canvas, decodeURIComponent(id), { keep: url.searchParams.has('keep') }))
				if (action === 'write' && req.method === 'POST') return json(res, 200, await plans.change(canvas, input.changes))
				if (action === 'problems' && req.method === 'DELETE') return json(res, 200, plans.dismiss(canvas, url.searchParams.get('ids')?.split(',').filter(Boolean)))
				return json(res, 404, { error: 'not found' })
			} catch (e) {
				if (e instanceof PlanError) return json(res, { not_found: 404, invalid: 400, conflict: 409, forbidden: 403, unavailable: 502 }[e.code] ?? 500, { error: e.message, code: e.code })
				throw e
			}
		}
		// Renditions (server/renditions.mjs): /renditions, /renditions/NAME (PUT defines, DELETE removes), /renditions/NAME/publish.
		if (sub === 'renditions') {
			const action = url.pathname.split('/')[6]
			try {
				if (!canvasNames().includes(canvas)) throw new renditions.RenditionError(404, `no canvas ${canvas}`)
				if (!subName && req.method === 'GET') {
					const tree = shapeTree(canvas)
					return json(res, 200, { dir: renditions.renditionsDir(CANVASES, canvas), catalogue: renditions.cataloguePath(), renditions: renditions.list(CANVASES, canvas).map((d) => renditionRow(canvas, d, tree)) })
				}
				renditions.checkName(subName)
				if (!action && req.method === 'GET') {
					const def = renditions.get(CANVASES, canvas, subName)
					return def ? json(res, 200, renditionRow(canvas, def)) : json(res, 404, { error: `no rendition ${subName} on ${canvas}` })
				}
				if (!action && req.method === 'PUT') {
					const input = JSON.parse((await body(req)) || '{}')
					const exists = !!renditions.get(CANVASES, canvas, subName)
					// Checked against the canvas now, so a typo is caught when it's made, not when someone publishes.
					if (input.select !== undefined) renditions.pick(shapeTree(canvas), input.select)
					const title = typeof input.title === 'string' ? input.title : exists ? undefined : readIndex()[canvas]?.title ?? canvas
					const made = renditions.define(CANVASES, canvas, subName, { select: input.select, format: input.format, alt: input.alt, title })
					return json(res, made.created ? 201 : 200, { ...renditionRow(canvas, made.rendition), created: made.created })
				}
				if (action === 'publish' && req.method === 'POST') {
					const input = JSON.parse((await body(req)) || '{}')
					return json(res, 200, await publishRendition(canvas, subName, { catalogue: input.catalogue !== false, agent: input.agent }))
				}
				if (!action && req.method === 'DELETE') {
					const gone = renditions.remove(CANVASES, canvas, subName)
					if (!gone) return json(res, 404, { error: `no rendition ${subName} on ${canvas}` })
					let catalogue = { skipped: true }
					if (url.searchParams.get('catalogue') !== '0') {
						try {
							catalogue = renditions.unregister(canvas, subName)
						} catch (e) {
							catalogue = { error: e.message, file: renditions.cataloguePath() }
						}
					}
					return json(res, 200, { removed: subName, catalogue })
				}
				return json(res, 404, { error: 'not found' })
			} catch (e) {
				if (e instanceof renditions.RenditionError) return json(res, e.status, { error: e.message })
				if (e instanceof SyntaxError) return json(res, 400, { error: `the request body isn't JSON: ${e.message}` })
				throw e
			}
		}
		if (sub === 'log' && req.method === 'GET') return json(res, 200, { entries: trail.read(CANVASES, canvas, url.searchParams.get('since')) })
		if (sub === 'scripts' && req.method === 'GET') return json(res, 200, { scripts: listScripts(canvas) })
		if (sub === 'scripts' && NAME.test(subName ?? '')) {
			const file = join(scriptsDir(canvas), `${subName}.js`)
			if (req.method === 'PUT') {
				mkdirSync(scriptsDir(canvas), { recursive: true })
				writeFileSync(file, await body(req))
			} else if (req.method === 'DELETE') {
				rmSync(file, { force: true })
			} else return json(res, 405, { error: 'method' })
			broadcast(canvas, { type: 'scripts', scripts: listScripts(canvas) })
			return json(res, 200, { ok: true })
		}
		return json(res, 404, { error: 'not found' })
	} catch (e) {
		json(res, 500, { error: String(e.message ?? e) })
	}
})

function serveStatic(url, res) {
	let file = join(DIST, url.pathname === '/' ? 'index.html' : url.pathname)
	if (!file.startsWith(DIST) || !existsSync(file)) file = join(DIST, 'index.html')
	if (!existsSync(file)) {
		res.writeHead(503, { 'content-type': 'text/plain' })
		return res.end('app not built: run `npm install && npm run build` in the toucan checkout (or use `npm run dev`)\n')
	}
	res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
	res.end(readFileSync(file))
}

// ---- websockets --------------------------------------------------------------
const wss = new WebSocketServer({ noServer: true })
// ---- agent profiles (server/profiles.mjs) ------------------------------------------------------------
// A canvas can be bound to a named agent: its chat and comment threads become that agent, with its knowledge loaded.
const profiles = createProfiles({ data: CANVASES, exclude: [ROOT] })

// ---- plans: a canvas over a system of record (server/sources.mjs, server/plan.mjs) -------------------------------------
// --plugin-path / TOUCAN_PLUGIN_PATH: folders the operator vouches for, searched as well as PATH (server/plugins.mjs).
// (Set in the environment too: agent profiles look their plugins up through the same variable.)
if (typeof args['plugin-path'] === 'string') process.env.TOUCAN_PLUGIN_PATH = args['plugin-path']
const plugins = createPlugins({ data: CANVASES, exclude: [ROOT], pluginPath: typeof args['plugin-path'] === 'string' ? args['plugin-path'] : process.env.TOUCAN_PLUGIN_PATH ?? '' })
const dispatch = createDispatch({ plugins })
const planSources = createSources({ plugins, roots: (canvas) => refs.rootsOf(canvas, { filesDir }) })
const diagrams = createDiagrams({ data: CANVASES, filesDir, plugins, engineOf })
const kits = createKits({ data: CANVASES, filesDir, broadcast: (canvas, msg) => broadcast(canvas, msg), canvasNames: () => canvasNames() })
const personTabs = (canvas) => (tabs.get(canvas) ?? []).filter((w) => !w.headless && w.readyState === 1)
/** Every page of the canvas as one graph: a plan's views may be on any of them. */
function planGraph(canvas) {
	const out = { tg: 1, groups: [], nodes: [], edges: [] }
	for (const page of pagesOf(canvas)) {
		const tg = graphOf(canvas, page ? { page } : undefined)
		out.groups.push(...tg.groups)
		out.nodes.push(...tg.nodes)
		out.edges.push(...tg.edges)
	}
	return out
}
const plans = createPlans({
	data: CANVASES,
	sources: planSources,
	graphOf: planGraph,
	engineOf,
	exec: (canvas, code, { label, doing }) => exec(canvas, code, 60000, label, { agent: 'toucan', doing, internal: true }),
	people: (canvas) => personTabs(canvas).length,
	canDraw: (canvas) => personTabs(canvas).length > 0 || headless.enabled,
	busy: (canvas) => personTabs(canvas).flatMap((w) => (w.busyKeys?.length && Date.now() - w.busyAt < 6000 ? w.busyKeys : [])),
	changedAt: (canvas) => rooms.get(canvas)?.changed ?? scenes.get(canvas)?.changed ?? 0,
	broadcast,
})
const bound = new Map() // canvas -> its loaded profile, kept so names and folders are at hand without a lookup
async function profileOf(canvas, thread) {
	// A comment thread may have an agent of its own ("@kiefer" in it, or picked in its header).
	if (thread) {
		let own = null
		try {
			own = threads.get(CANVASES, canvas, thread).agent?.ref
		} catch {}
		if (own) return { ...(await profiles.get(own)), own: true }
	}
	const ref = readIndex()[canvas]?.profile
	if (!ref) return bound.delete(canvas), null
	const p = await profiles.get(ref)
	bound.set(canvas, p)
	return p
}
// A turn ends under the name it started with, even if the canvas has changed agents since: otherwise its pill never goes out.
const turnNames = new Map()
function turnAgent(canvas, key, active) {
	if (active) return turnNames.set(key, chat.bound.get(key)?.profile?.name ?? speaker(canvas, 'Codex')).get(key)
	const name = turnNames.get(key) ?? speaker(canvas, 'Codex')
	turnNames.delete(key)
	return name
}
// For "@name" in a comment or a note: the profiles on offer, listed at most once a minute (a source may be a slow program).
let listed = { t: 0, profiles: [] }
async function knownAgents() {
	if (Date.now() - listed.t > 60000) listed = { t: Date.now(), profiles: (await profiles.list().catch(() => ({ profiles: [] }))).profiles }
	return listed.profiles
}
const connectorNames = () => plugins.of('dispatch').map((p) => p.id)
/** Who "@…" in a message asks for: a dispatch ("@bb:project:toucan", for a connector on PATH) or a profile ("@kiefer"). */
const whoIn = (text, agents, connectors) => {
	const d = threads.mentionedDispatch(text, connectors)
	return d ? { dispatch: d } : threads.mentionedAgent(text, agents)
}
const mentioned = async (text) => (/@[a-z0-9]/i.test(String(text ?? '')) ? whoIn(text, await knownAgents(), connectorNames()) : null)
/** A dispatch with the name people will see its agent under: the connector's title for the target, when it lists it. */
async function named({ connector, target, name }) {
	if (name) return { connector, target, name: String(name).slice(0, 60) }
	const listed = await dispatch.targets(connector).catch((e) => {
		if (e.code === 'not_found') throw e
		return []
	})
	const t = listed.find((x) => x.ref === target)
	return { connector, target, ...(t && { name: t.title.slice(0, 60) }) }
}
/** An agent asking for an agent to act: counted, so agents can't keep each other going without a person. */
const asksAgent = (input) => input.author?.kind === 'agent' && (input.ask === 'agent' || input.ask === 'chat')
/** Gives a thread to another agent, here or elsewhere: what the old one is doing here stops, and the new one hears the whole thread next. */
async function handOver(canvas, id, who) {
	const whose = (t) => (t.dispatch ? `dispatch:${t.dispatch.connector}:${t.dispatch.target}` : `agent:${t.agent?.ref ?? ''}`)
	const before = whose(threads.get(CANVASES, canvas, id))
	const thread = who?.dispatch ? threads.dispatchTo(CANVASES, canvas, id, await (who.dispatch.name ? who.dispatch : named(who.dispatch))) : threads.assign(CANVASES, canvas, id, who)
	if (whose(thread) !== before) {
		await chat.releaseThread(canvas, id)
		// A conversation elsewhere carries on there; this thread just stops listening to it.
		const work = workOf(canvas, id)
		if (work.remote) (delete work.remote, (work.working = false))
	}
	return thread
}
const profileCard = (p) => ({ ref: p.ref, name: p.name, description: p.description, ...(p.color && { color: p.color }) })
// The chat panel's agent runs the CLI as "Codex"; on a canvas bound to a profile, people see that agent's name instead.
// Commands it runs inside Codex's sandbox may not carry that name at all, so a nameless call while one of its turns is
// running on the canvas is taken to be it.
function speaker(canvas, agent) {
	const name = String(agent || 'agent').slice(0, 40)
	const chatting = [...chat.turns.keys()].some((k) => k === canvas || k.startsWith(`${canvas}#`))
	if (name !== 'Codex' && !(name === 'agent' && chatting)) return name
	return bound.get(canvas)?.name ?? 'Codex'
}
const chat = new CodexChat({ root: ROOT, port: PORT, engineOf, data: CANVASES, brief: chatBrief, direct: chatDirect, profileOf, profileInstructions, routineIndex: (engine) => routines.list().filter((r) => r.engines.includes(engine)).map((r) => `- ${r.name}, ${r.kind}: ${r.when || r.description}`).join('\n'), onThread: onThreadEvent, activity: chatActivity, selection: selectionLine, onTurn: (canvas, key, active) => broadcast(canvas, { type: 'agent-turn', agent: turnAgent(canvas, key, active), key, active }) })

// ---- reflexes: what a canvas does by itself (server/reflexes.mjs, lib/reflexes.mjs) ----------------------------------------
// The tree is judged in a person's tab (or the headless page, when it's up) with a read-only program, and what acts runs as an
// agent exec named Reflex. Nothing is judged while someone drags or types, or while an agent is at work here.
const reflexes = createReflexes({
	data: CANVASES,
	engineOf,
	routines,
	exec: (canvas, code, timeoutMs, label, who) => exec(canvas, code, timeoutMs, label, who),
	judge: (canvas, code, timeoutMs) => run(canvas, code, { timeoutMs, agent: 'Reflex', internal: true, background: true }),
	busy: (canvas) => personTabs(canvas).some((w) => w.busyKeys?.length && Date.now() - w.busyAt < 6000),
	agentBusy: (canvas) => {
		const w = agentWork.get(canvas)
		const chatting = [...chat.turns.keys()].some((k) => k === canvas || k.startsWith(`${canvas}#`))
		return chatting || (!!w && (w.n > 0 || Date.now() - w.at < 2500))
	},
	live: (canvas) => (tabs.get(canvas) ?? []).some((w) => w.readyState === 1),
	broadcast,
	// The agent may be woken for an ask (when the canvas allows it): as a comment thread on what it's about, for its own agent.
	wake: (canvas, ask, text) => {
		const thread = threads.create(CANVASES, canvas, { anchor: { shapes: ask.on }, author: { kind: 'agent', name: 'Reflexes' }, text, source: { reflex: ask.node, ask: ask.id } })
		announceThreads(canvas)
		routeThread(canvas, thread, 'agent')
	},
	runsOf: (canvas) => worklog.read(CANVASES, '60d').filter((e) => e.canvas === canvas && e.kind === 'routine'),
})

// ---- comment threads (server/threads.mjs) -------------------------------------------------------
// What's in the file is the conversation. What an agent is doing right now isn't worth saving: it lives here, and
// every tab gets it along with the threads.
const threadWork = new Map() // "canvas#id" -> { working, approvals, last, error, stop }
const workOf = (canvas, id) => {
	const key = `${canvas}#${id}`
	if (!threadWork.has(key)) threadWork.set(key, {})
	return threadWork.get(key)
}
function threadWithWork(canvas, t) {
	const { working, approvals } = threadWork.get(`${canvas}#${t.id}`) ?? {}
	return { ...t, ...(working && { working: true }), ...(approvals?.length && { approval: approvals[0] }) }
}
const threadsView = (canvas) => threads.list(CANVASES, canvas).map((t) => threadWithWork(canvas, t))
const announceThreads = (canvas) => broadcast(canvas, { type: 'threads', threads: threadsView(canvas) })

function onThreadEvent(canvas, id, e) {
	const work = workOf(canvas, id)
	// Under the name of the agent that did the work: the thread's own, or the canvas's.
	const say = (text, outcome) => threads.agentAnswered(CANVASES, canvas, id, text, chat.bound.get(`${canvas}#${id}`)?.profile?.name ?? bound.get(canvas)?.name, outcome)
	try {
		if (e.type === 'item' && e.phase === 'completed' && e.item?.type === 'agentMessage' && e.item.text) work.last = e.item.text
		else if (e.type === 'approval') (work.approvals ??= []).push({ key: e.key, command: Array.isArray(e.command) ? e.command.join(' ') : e.command, reason: e.reason, kind: e.kind })
		else if (e.type === 'approved') work.approvals = (work.approvals ?? []).filter((a) => a.key !== e.key)
		else if (e.type === 'error') work.error = e.message // the turn's end reports it, once
		else if (e.type === 'send-failed') {
			work.working = false
			say(`Couldn't start: ${e.message}`, 'failed')
		} else if (e.type === 'direct-done') work.working = false // nothing was running when asked to stop
		else if (e.type === 'turn') {
			work.working = e.status === 'inProgress'
			if (work.working && work.stop) chat.stopThread(canvas, id)
			if (!work.working) {
				delete work.approvals
				delete work.stop
				const said = threads.agentOutcome(work.last)
				const error = e.error || work.error
				delete work.last
				delete work.error
				if (e.status === 'interrupted') say(said.text || 'Stopped.', 'stopped')
				else if (e.status === 'failed' || error) say(error ? `Couldn't finish: ${error}` : "Couldn't finish.", 'failed')
				else say(said.text || 'The agent finished without leaving a reply.', said.outcome)
			}
		} else return
		announceThreads(canvas)
	} catch (err) {
		// The canvas may have been archived mid-turn. That mustn't take the server down.
		if (!(err instanceof threads.NotFound)) console.error(`thread ${canvas}#${id}: ${err.message}`)
	}
}

/** A tldraw thread is about one page; its anchor says which. */
const graphForThread = (canvas, thread) => graphOf(canvas, thread.anchor.page ? { page: thread.anchor.page } : undefined)
function pagesOf(canvas) {
	if (engineOf(canvas) !== 'tldraw') return [undefined]
	const snapshot = rooms.has(canvas) ? rooms.get(canvas).room.getCurrentSnapshot() : existsSync(docPath(canvas)) ? JSON.parse(readFileSync(docPath(canvas), 'utf8')).room : null
	const pages = (snapshot?.documents ?? []).filter((d) => d.state.typeName === 'page').map((d) => d.state.id)
	return pages.length ? pages : [undefined]
}

const openThreadLines = (canvas) =>
	threads.list(CANVASES, canvas).filter((t) => t.status === 'open').map((t) => {
		const last = t.messages.at(-1)
		return `#${t.id}${t.agent ? ` (${t.agent.name}'s)` : t.dispatch ? ` (dispatched to ${threads.dispatchName(t.dispatch)})` : ''} ${threads.anchorLine(t, graphForThread(canvas, t))}: ${last.author.name} said "${last.text.replace(/\s+/g, ' ').slice(0, 120)}"`
	})

/** A person said something in a thread: news for the agents at work elsewhere on the canvas. */
function commented(canvas, thread, how) {
	const said = thread.messages.at(-1)
	if (said?.author?.kind === 'agent') return
	const text = String(said?.text ?? '').replace(/\s+/g, ' ').trim()
	activity.note(canvas, { actor: { kind: 'person', name: said?.author?.name }, thread: thread.id, text: `${how} comment thread #${thread.id} (${threads.anchorLine(thread, graphForThread(canvas, thread))}): "${text.length > 160 ? `${text.slice(0, 159)}…` : text}"` })
}
/** Sends a thread somewhere for an answer. Its own agent by default; the main chat steers whatever's happening there. */
function routeThread(canvas, thread, ask, mode, handover = false) {
	if (ask === 'chat') {
		const said = thread.messages.at(-1)
		const about = `About comment thread #${thread.id}, ${threads.anchorLine(thread, graphForThread(canvas, thread))}.`
		// A new message is the request; handing over a thread with nothing new means the whole conversation is.
		const text = handover ? `${about} Take this thread from here. The conversation so far:\n${threads.transcript(thread)}` : `${about} ${said.author.name} says: ${said.text}`
		chat.enqueue(canvas, text, mode).catch((e) => console.error(`chat: ${e.message}`))
	} else if (ask === 'agent' && thread.dispatch) {
		sendDispatch(canvas, thread).catch((e) => console.error(`dispatch ${canvas}#${thread.id}: ${e.message}`))
	} else if (ask === 'agent') {
		workOf(canvas, thread.id).working = true
		const prompt = threads.promptFor(thread, graphForThread(canvas, thread))
		threads.markSeen(CANVASES, canvas, thread.id)
		chat.askThread(canvas, thread.id, prompt, mode).catch((e) => onThreadEvent(canvas, thread.id, { type: 'send-failed', message: e.message ?? String(e) }))
	}
}

// ---- dispatch: a thread's work done by an agent elsewhere (server/dispatch.mjs) ---------------------------------------------
// The agent there answers in the thread with the CLI. What it's doing is asked of its connector every few seconds while it
// works; when it stops without having answered here, what the connector says it said last is posted for it.
const POLL_MS = Number(process.env.TOUCAN_DISPATCH_POLL_MS) || 5000
async function sendDispatch(canvas, thread) {
	// A dispatch from "@bb:…" in a note doesn't know the target's title yet: ask, once, so its agent has a name.
	if (!thread.dispatch.name) {
		const n = await named(thread.dispatch).catch(() => null)
		if (n?.name) thread = threads.dispatched(CANVASES, canvas, thread.id, { name: n.name })
	}
	const work = workOf(canvas, thread.id), d = thread.dispatch, name = threads.dispatchName(d)
	work.working = true
	announceThreads(canvas)
	const input = { text: threads.dispatchPrompt(thread, graphForThread(canvas, thread), { canvas, url: publicUrl(canvas) }), title: `${readIndex()[canvas]?.title ?? canvas} #${thread.id}: ${thread.messages[0].text.replace(/\s+/g, ' ').slice(0, 60)}`, canvas, thread: thread.id }
	try {
		const r = d.handle ? await dispatch.tell(d.connector, d.handle, input) : await dispatch.start(d.connector, d.target, input)
		threads.markSeen(CANVASES, canvas, thread.id)
		const now = threads.dispatched(CANVASES, canvas, thread.id, { handle: r.handle ?? d.handle, title: r.title, url: r.url })
		work.remote = { connector: d.connector, handle: now.dispatch.handle, name, since: now.messages.length, at: Date.now(), errors: 0 }
		watchDispatches()
	} catch (e) {
		work.working = false
		if (!(e instanceof threads.NotFound)) threads.agentAnswered(CANVASES, canvas, thread.id, `Couldn't reach ${d.connector}: ${e.message ?? e}`, name, 'failed')
	}
	announceThreads(canvas)
}
let watching = null
function watchDispatches() {
	if (watching) return
	watching = setInterval(() => {
		const live = [...threadWork].filter(([, w]) => w.remote && w.working)
		if (!live.length) return clearInterval(watching), (watching = null)
		for (const [key, w] of live) if (!w.polling) pollDispatch(key, w)
	}, POLL_MS)
}
async function pollDispatch(key, w) {
	const i = key.lastIndexOf('#'), canvas = key.slice(0, i), id = Number(key.slice(i + 1)), remote = w.remote
	w.polling = true
	try {
		const s = await dispatch.status(remote.connector, remote.handle)
		remote.errors = 0
		// A message just sent may not have started a turn there yet: idle right after it isn't an answer.
		if (s.state === 'working' || (s.state === 'idle' && Date.now() - remote.at < 3 * POLL_MS)) return
		if (w.remote !== remote || !w.working) return
		w.working = false
		const t = threads.get(CANVASES, canvas, id)
		const answered = t.messages.slice(remote.since).some((m) => m.author.kind === 'agent' && m.author.name === remote.name)
		const outcome = s.state === 'needs-input' ? 'needs-input' : s.state === 'failed' || s.state === 'gone' ? 'failed' : 'finished'
		if (s.state === 'gone') threads.agentAnswered(CANVASES, canvas, id, `The conversation in ${remote.connector} is gone.`, remote.name, 'failed')
		else if (!answered) threads.agentAnswered(CANVASES, canvas, id, s.last || (outcome === 'failed' ? `Couldn't finish in ${remote.connector}.` : `Finished in ${remote.connector} without answering here.`), remote.name, outcome)
		else if (outcome !== 'finished') threads.agentAnswered(CANVASES, canvas, id, outcome === 'failed' ? `It stopped with an error in ${remote.connector}.` : `It's waiting for an answer in ${remote.connector}.`, remote.name, outcome)
		threads.markSeen(CANVASES, canvas, id)
		announceThreads(canvas)
	} catch (e) {
		if (e instanceof threads.NotFound) return (w.working = false)
		if (++remote.errors >= 5 && w.remote === remote) {
			w.working = false
			threads.agentAnswered(CANVASES, canvas, id, `Lost touch with ${remote.connector}: ${e.message ?? e}`, remote.name, 'failed')
			announceThreads(canvas)
		}
	} finally {
		w.polling = false
	}
}

const guideFor = (canvas) => CANVAS_FORMATS[readIndex()[canvas]?.format]?.guide ?? null
/** What the brief says about how this canvas works: its format, its palette's rules, and the plan it shows, if any. */
const briefGuide = (canvas) => [guideFor(canvas), paletteGuide(readIndex()[canvas]?.palette), ...plans.brief(canvas), ...reflexes.brief(canvas)].filter(Boolean).join('\n') || null

/** Selection and notes need a person's tab; with none, or a slow one, the brief goes without them. */
async function chatBrief(canvas) {
	if (!(tabs.get(canvas) ?? []).some((w) => !w.headless)) {
		return formatBrief(graphOf(canvas), null, openThreadLines(canvas), briefGuide(canvas))
	}
	const asked = exec(canvas, `const s = toucan.summary({ limit: 0 }), sel = toucan.selection?.()
return { page: toucan.engine === 'tldraw' ? editor.getCurrentPageId() : undefined, selected: s.selected ?? [], openNotes: s.openNotes, others: (sel?.others ?? []).map((o) => ({ user: o.user, shapes: o.shapes.map((x) => x.key) })) }`, 1000, undefined, { agent: 'Codex', doing: 'reading the canvas', background: false })
	const live = await Promise.race([asked, new Promise((r) => setTimeout(r, 800))]).catch(() => null)
	// The brief describes the page the person is on, not just the first one.
	const tg = graphOf(canvas, live?.page ? { page: live.page } : undefined)
	return formatBrief(tg, live, openThreadLines(canvas), briefGuide(canvas))
}

/** A message that needs no agent: run it, and return what to say. Null: it's for the agent. */
async function chatDirect(canvas, text) {
	const what = parseDirect(text)
	if (!what) return null
	try {
		if (what.routine) {
			const routine = routines.get(what.routine)
			if (!routine) return null // not one of ours: perhaps the agent knows what was meant
			if (!routine.engines.includes(engineOf(canvas))) return `${routine.title} doesn't run on ${engineOf(canvas)}.`
			const result = await exec(canvas, routines.program(routine), 120000, `routine ${what.routine}`, { agent: 'toucan', doing: `running ${routine.title}`, background: false })
			return `**${routine.title}:** ${result?.summary ?? 'done'}`
		}
		const r = await exec(canvas, `return await toucan.applyGraph(${JSON.stringify(what.graph)}, {})`, 120000, 'Mermaid from chat', { agent: 'toucan', doing: 'adding your Mermaid', background: false })
		return `Added ${r?.created ?? 0} and updated ${r?.updated ?? 0} on the canvas.`
	} catch (e) {
		return `Couldn't do that: ${e.message ?? e}`
	}
}

server.on('upgrade', (req, socket, head) => {
	const url = new URL(req.url, 'http://x')
	if (!hostOk(req.headers.host)) return socket.end(`HTTP/1.1 421 Misdirected Request\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\n${refusal(req.headers.host)}`)
	if (!authed(req, url)) return socket.destroy()
	wss.handleUpgrade(req, socket, head, (ws) => {
		wss.emit('connection', ws, req)
		const canvas = url.searchParams.get('canvas')
		if (url.pathname === '/ws/sync' && NAME.test(canvas ?? '') && engineOf(canvas) === 'tldraw') getRoom(canvas).handleSocketConnect({ sessionId: url.searchParams.get('sessionId') ?? randomBytes(8).toString('hex'), socket: ws })
		else if (url.pathname === '/ws/excalidraw') onScene(ws, canvas)
		else if (url.pathname === '/ws/canvas') onCanvas(ws, canvas, url.searchParams.get('headless'))
		else if (url.pathname === '/ws/chat') chat.attach(ws, url.searchParams.get('canvas'))
		else ws.close()
	})
})

let tabSeq = 0
function onCanvas(ws, canvas, nonce) {
	if (!NAME.test(canvas ?? '')) return ws.close()
	headless.claim(canvas, ws, nonce)
	ws.tabId = ++tabSeq
	const list = tabs.get(canvas) ?? []
	list.push(ws)
	tabs.set(canvas, list)
	ws.send(JSON.stringify({ type: 'build', id: buildId() }))
	ws.send(JSON.stringify({ type: 'scripts', scripts: listScripts(canvas) }))
	ws.send(JSON.stringify({ type: 'threads', threads: threadsView(canvas) }))
	// (Bound or not: a tab is told either way, so routines know whether shapes carrying meta.plan are a plan's or just shapes.)
	ws.send(JSON.stringify({ type: 'plan', plan: plans.status(canvas) }))
	ws.send(JSON.stringify({ type: 'reflexes', reflexes: reflexes.status(canvas) }))
	reflexes.touched(canvas)
	if (plans.has(canvas)) {
		// A person opening the canvas is what brings its plan up to date.
		if (!ws.headless) plans.opened(canvas)
	}
	ws.on('message', (raw) => {
		const msg = JSON.parse(raw)
		// The tab heard a newer build than the one it loaded (it reconnected across an upgrade) and runs old code.
		if (msg.type === 'stale') ws.stale = true
		if (msg.type === 'busy') {
			// What this tab's person is dragging or typing in: a plan's sync leaves those shapes alone (server/plan.mjs). A claim
			// lasts a few seconds unless renewed, so a tab that went to sleep mid-edit doesn't hold them for ever.
			ws.busyKeys = Array.isArray(msg.keys) ? msg.keys.filter((k) => typeof k === 'string').slice(0, 2000) : []
			ws.busyAt = Date.now()
		}
		// What this tab's person has selected, and their name if they gave one: what "this" means, as it changes.
		else if (msg.type === 'presence' && !ws.headless) {
			const user = typeof msg.user === 'string' ? msg.user.slice(0, 40) : ''
			const keys = Array.isArray(msg.selected) ? msg.selected.filter((k) => typeof k === 'string').slice(0, 50) : []
			const page = typeof msg.page === 'string' ? msg.page : undefined
			ws.view = { user, keys, page }
			activity.selected(canvas, ws.tabId, user, keys)
		} else if (msg.type === 'focus') {
			const l = tabs.get(canvas).filter((w) => w !== ws)
			l.push(ws)
			tabs.set(canvas, l)
		} else if (msg.type === 'ack' && pending.has(msg.id)) {
			const p = pending.get(msg.id)
			p.acked = true
			p.extend()
		} else if (msg.type === 'result' && pending.has(msg.id)) {
			const p = pending.get(msg.id)
			pending.delete(msg.id)
			clearTimeout(p.timer)
			// What agents and routines do is what routines are learned from (server/worklog.mjs).
			// (Not a plan's own redraws: nobody would bank those.)
			try {
				if (!p.internal) worklog.record(CANVASES, { canvas, engine: engineOf(canvas), agent: p.agent, label: p.label, code: p.code, changes: msg.changes, ok: msg.ok, error: msg.error, ms: Date.now() - p.sentAt })
			} catch (e) {
				console.error(`work log: ${e.message}`)
			}
			// Nobody watched a headless edit land, so it goes on the canvas's trail.
			// (A plan's own redraws aren't an agent's edits: the plan control says when it last synced.)
			if (ws.headless && !p.internal && !personTabs(canvas).length) trail.record(CANVASES, canvas, { source: 'headless', label: p.label, code: p.code, changes: msg.changes, ok: msg.ok, error: msg.error })
			// A box an agent's run put in a plan's board column is an annotation, not a new item (server/plan.mjs).
			if (!p.internal && msg.changes?.added?.length) plans.agentAdded(canvas, msg.changes.added.map((c) => c.key))
			// What this run touched is its own, not a person's, when the edits come through sync (server/activity.mjs).
			activity.ran(canvas, p.internal || p.agent === 'Reflex' ? { kind: 'canvas', name: p.internal ? 'plan' : 'Reflex' } : { kind: 'agent', name: p.agent }, msg.changes)
			if (msg.changes && (msg.changes.added?.length || msg.changes.updated?.length || msg.changes.removed?.length)) {
				unlanded.set(canvas, { sentAt: p.sentAt, reportedAt: Date.now(), changes: msg.changes })
				if (p.before) saveBefore(canvas, p.before)
				snapshotSoon(canvas, { label: p.label ?? 'Agent edit' })
			}
			msg.ok ? p.resolve(msg.result) : p.reject(new Error(ws.stale ? `${msg.error} (the tab that ran this has an older toucan page than the server: reload it, or run \`toucan reload\`)` : msg.error))
			// Agent presence: the other tabs glow what this run added or changed (app/pulses.tsx).
			const ids = msg.changes ? [...(msg.changes.added ?? []), ...(msg.changes.updated ?? [])].map((c) => c.id) : []
			if (ids.length) for (const other of tabs.get(canvas) ?? []) if (other !== ws && other.readyState === 1) other.send(JSON.stringify({ type: 'agent-edit', ids, agent: p.agent }))
		}
	})
	ws.on('close', () => {
		tabs.set(canvas, (tabs.get(canvas) ?? []).filter((w) => w !== ws))
		activity.left(canvas, ws.tabId)
		// A run this tab had taken can't finish now: say so at once rather than at the timeout. The usual cause is the editor
		// reloading because tldraw refused a shape, or the person closing the tab. One it hadn't taken yet goes to the next tab.
		for (const [id, p] of pending) {
			if (p.ws !== ws) continue
			pending.delete(id)
			clearTimeout(p.timer)
			if (!p.acked) p.next()
			else p.reject(new Error(`the tab running this closed before it finished: either the editor reloaded (tldraw does when a shape has a value it doesn't accept, such as an unknown geo or colour) or someone closed the tab. Check the canvas with \`summary\` before running it again.`))
		}
	})
}

// Drop sockets whose browser went away without closing (sleep, network change).
setInterval(() => {
	for (const ws of wss.clients) {
		if (ws.isAlive === false) {
			ws.terminate()
			continue
		}
		ws.isAlive = false
		ws.ping()
	}
}, 20000)
wss.on('connection', (ws) => {
	ws.isAlive = true
	ws.on('pong', () => (ws.isAlive = true))
})

server.on('error', (e) => {
	if (e.code !== 'EADDRINUSE') throw e
	console.error(`toucan: port ${PORT} is already in use. Is a server already running? (\`toucan status\`) Choose another with --port N.`)
	process.exit(1)
})
server.listen(PORT, HOST, () => {
	advertise()
	console.log(`toucan ${VERSION} listening on ${HOST}:${PORT}, canvases in ${CANVASES}`)
	console.log(`open: ${publicUrl()} — \`toucan open\` opens it signed in (the token stays out of logs)`)
	if (args.dev) console.log(`dev: vite serves the app on :5173 and proxies /api and /ws here`)
	if (headless.enabled) console.log(`headless: on — background exec runs in headless Chromium (idle close ${headless.idleMs / 1000}s, at most ${headless.max} pages)`)
})
/** Write what's only in memory: saves wait a second for edits to pause, and a stop shouldn't lose that second. */
function flushAll() {
	for (const [n, entry] of rooms) {
		entry.writer.flush()
		snapshotNow(n)
	}
	for (const [n, scene] of scenes) {
		scene.writer.flush()
		snapshotNow(n)
	}
}
/**
 * A tab reports a run's result before its edits arrive through sync, so a run that just ended may still be on its way.
 * What it added and removed can be checked by id. An update can't, so any change since the run has to do for those.
 */
function landed(n, { sentAt, changes }) {
	const room = rooms.get(n), scene = scenes.get(n)
	if (!room && !scene) return true // the last tab left, which saved it
	const has = (id) => (room ? !!room.room.getRecord(id) : scene.elements.has(id) && !scene.elements.get(id).isDeleted)
	if (!(changes.added ?? []).every((c) => has(c.id)) || (changes.removed ?? []).some((c) => has(c.id))) return false
	return !changes.updated?.length || (room ?? scene).changed >= sentAt
}
const allLanded = () => [...unlanded].every(([n, run]) => Date.now() - run.reportedAt > 30000 || landed(n, run))
for (const sig of ['SIGINT', 'SIGTERM']) {
	process.once(sig, async () => {
		setTimeout(() => process.exit(0), 6000).unref()
		for (let i = 0; i < EDIT_SYNC_MS / 50 && !allLanded(); i++) await new Promise((r) => setTimeout(r, 50))
		await new Promise((r) => setTimeout(r, 100)) // and whatever came just behind it
		try {
			flushAll()
		} catch (e) {
			console.error(`toucan: couldn't save on the way out: ${e.message}`)
		}
		plans.close()
		// Close Chromium with the server (it would follow anyway once its pipe closes, but not always promptly).
		if (headless.enabled) await headless.shutdown().catch(() => {})
		process.exit(0)
	})
}
