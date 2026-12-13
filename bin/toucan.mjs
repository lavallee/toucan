#!/usr/bin/env node
// toucan CLI — how agents (Codex in the chat panel, or Claude Code / Codex / pi in a
// terminal) read and change a canvas that is open in a browser tab (or, on a server started
// with --headless, in the server's own headless page when no tab is open).
//
//   Getting going:
//     setup [--data DIR] [--browser] [--no-agents] [--no-open]   get this machine ready: server, agents, a first canvas
//     init [NAME] [--title T] [--template ID] [--engine E] [--open]   the canvas for the project you're in; later commands here use it
//     open [NAME]                 open a canvas (or the index) in your browser, signed in
//     agents [install [ID...] [--mcp] [--force] | remove [ID...]]   connect the agents on this machine (skill; MCP where it's needed)
//     mcp                         run as an MCP server on stdio, for agents that can't run the CLI
//     guide [TOPIC]               the full agent guide or one topic
//     status                      is the server running, and where
//     start [--port P] [--host H] [--data DIR] [--plugin-path DIRS] [--no-headless] [--take-over] | stop | restart   the background server (commands start it when needed)
//     doctor                      check this install, and say what to do about anything wrong
//     update                      install the latest release
//     --version
//
//   toucan [--canvas NAME] <command>     (the canvas: --canvas, then TOUCAN_CANVAS, then this project's from `toucan init`)
//     url                         sign-in link for the browser (opens the index of canvases)
//     canvases                    list canvases: title, shapes, scripts, open tabs
//     new NAME [--engine tldraw|excalidraw] [--from CANVAS|FILE | --template ID] [--title T] [--description D] [--canvas-format F]
//                                 [--palette default|press|admiralty|diagram]
//     new NAME --plan SOURCE REF [--views board,gantt]   a canvas over a plan, with views of it (a file plan given by path is copied in)
//     templates [show ID]         starters (whole canvases) and blocks (one diagram each) to start from or add (show: one in full, as an example)
//     add TEMPLATE                put a block or a starter on --canvas, beside what's there
//     draw FILE|- [--update] [--move] [--label T]   lay out a diagram described as data (same form as a template) onto --canvas
//                                 make a canvas; --from copies another canvas (or a graph file) via TG
//     repo bind FILE [--format F] | status | diff | write | unbind   remembered repository export
//     graph [--format tg|jsoncanvas|mermaid|dot|excalidraw] [OUT]   export (no tab needed)
//     import FILE|- [--format F] [--move] [--prune] [--propose] [--label T]   keyed upsert of a graph file into the open canvas
//                                 (--propose: what it adds arrives dashed, as a proposal)
//     meta [--title T] [--description D] [--canvas-format story|ideas|system|none] [--palette default|press|admiralty|diagram]
//                                 retitle, describe, or set --canvas's format or the palette everyone sees it in
//     meta --profile SOURCE/ID|none   work on --canvas with a named agent: its knowledge, briefing and skills (see profiles)
//     profiles                    the named agents canvases can work with, from <data>/_profiles/ and toucan-profiles-* sources
//     profiles add ID --workdir DIR [--name N] [--context FILE,FILE]   an agent of your own, from its folder (starts with its AGENTS.md)
//     profile                     the agent --canvas works with: what it reads at the start, and its skills
//     archive                     move --canvas aside to canvases/.archive/ (no tabs may have it open)
//     summary [--within KEY]      compact JSON of shapes on the page
//     arrange <align|distribute|stack|pack> --keys a,b,c [--edge left|center|right|top|middle|bottom] [--axis x|y] [--gap N] [--align start|center|end] [--columns N] [--max-width N]
//                                 bulk spatial layout on keyed shapes in a single history step
//     exec -e CODE | FILE | - [--label TEXT]   run JS in the live editor; `return` a JSON value (--label names it in the history)
//     screenshot [OUT.png]        PNG of the page (or --keys a,b; --scale N; --max px, default 1800)
//     animate [OUT.gif]           GIF of the page building up, box by box along the arrows (--step ms, --hold ms, --max px)
//     reload [--all]              make open tabs reload the page (this canvas's, or every one): after an upgrade
//     export OUT [--format F] [--keys a,b] [--scale N] [--max PX]
//                                 write the canvas as a file, by OUT's ending: .svg .png .gif .mmd .canvas .dot .excalidraw .json .txt
//                                 (--keys: subset or frame with its children for .png/.svg; --scale N / --max PX: PNG resolution, default --max 1800)
//     describe                    what the diagram says, in plain words: frames, boxes, states and arrows (no tab needed)
//     rendition set NAME [--keys a,b | --frame KEY | --all] [--format svg|png] [--alt TEXT] [--title TEXT]   name a picture of part of --canvas
//     rendition publish NAME [--no-catalogue]   draw it now, beside the canvas, with a manifest; and list it in the include catalogue
//     rendition list [--json] | remove NAME [--no-catalogue]   each with whether it is current or behind the canvas, and its picture
//     script list | put NAME FILE | rm NAME     canvas scripts (persistent behaviour)
//     proposals [accept|reject [KEY...]] [--writeback]   dashed = proposed: list, or accept (solid) / reject (remove)
//     selection                   what people have selected (to resolve "this"), in the tab you run in and others
//     notes [--all]               sticky notes left for the agent, with the shapes they sit on and near
//     notes resolve KEY --reply TEXT   mark a note handled: green, plus a one-line reply (never deleted)
//     log [--since T]             edits agents made with no tab open (T: ISO time, or 30m, 2h, 7d ago)
//     versions [save LABEL | show N [--format F] | restore N]   the canvas's history: step back, name a point, restore one
//     review                      screenshot revisions and pinned feedback (JSON)
//     review post KEY IMAGE --producer ID --title T [--previous REV] [--caption T] [--mutation ID]
//     review inbox PRODUCER | image REV OUT | reply NOTE TEXT --producer ID [--replacement REV] [--mutation ID]
//     review matrix               current build-linked review matrix manifest and diff (JSON)
//     review matrix put FILE|- [--apply] [--move]   validate and store a matrix manifest (optionally import its TG onto --canvas)
//     review matrix graph [FILE|-] [--previous FILE]   output the keyed Toucan Graph (TG) for the stored or given manifest
//     review matrix diff BEFORE AFTER   compare two build-linked manifest JSON files
//     threads [--all] | show N | new TEXT --on KEY,KEY | --region X,Y,W,H [--ask] [--for SOURCE/ID | --to CONNECTOR:TARGET] | reply N TEXT [--ask] | ask N [--chat] | stop N | agent N SOURCE/ID|none | dispatch N CONNECTOR TARGET [--ask] | close N [--reply T] | reopen N | adopt-notes [--no-start]
//                                 comment threads on shapes and regions (--as NAME: speak as a person; default: as the agent, named by --agent)
//     dispatch [targets CONNECTOR [--query Q]]   connectors that hand a thread's work to agents elsewhere (toucan-dispatch-*), and where each can send it
//     files                       where this canvas keeps what agents write for it, and what's there
//     routine list [--kind K] | show NAME | run NAME [--args JSON] | save NAME FILE [--title T] [--description D] [--engines E] [--kind K] [--when TEXT] [--takes TEXT] | rm NAME
//     routine suggest [--since 30d] [--min N]   chores agents keep doing by hand, worth banking (from the work log)
//     routine stats [--since 30d]                which routines get used, by whom, and how often they fail
//     routine learn --codex [DIR] [--since 30d]  bring the chat agent's past Codex sessions into the work log, so suggest sees them
//                                 chores banked once and run on any canvas (no --canvas needed to list, show, save or rm)
//     say TEXT [--at KEY,KEY]     tell people what you're about to do; --at moves your cursor to those shapes
//     reflexes [--json]           what --canvas does by itself when something happens to it: its tree, and what each node has done
//     reflexes add NAME --when CODE (--routine R [--args JSON] | --do CODE | --tell) [--under NODE] [--before NODE] [--about TEXT] [--answers ASK] [--on]
//                                 a node (CODE: a function body, or a file holding one); it starts watching unless --on
//     reflexes add --starter NAME [--on]   one of the starters (`reflexes starters`), with the node it hangs under
//     reflexes on|watch|off NAME | rm NAME | try NAME [--stage CODE] | starters | suggest
//     reflexes asks [--all] | asks dismiss ID | wake on|off   what the tree couldn't answer; whether it may wake the agent for it
//     plugins                     every plugin on PATH by kind (profiles, plan sources, diagram engines, house styles), with any found but refused and why; and extension commands
//     diagram [list] | show NAME   diagrams a diagram engine (toucan-diagram-*) lays out on --canvas: the spec is the record
//     diagram draw FILE|- [--name N] [--engine E] [--mode exact|native] [--style S] [--at X,Y]
//                                 lay a spec out and draw it: exact (the engine's own drawing, tldraw only) or native (shapes in
//                                 a house style: house, files/PATH, a saved name or a toucan-style-* plugin). The spec is kept in
//                                 files/diagrams/N.json; a person's drags, retitles and arrows go back into it by themselves
//     diagram redraw NAME | set NAME [--mode M] [--style S] [--engine E] [--at X,Y] | sync NAME | release NAME
//     kit [list] | show ID        kits: templates for kit shapes (built-in panel, card, plate, station, beacon, sounding; the canvas's own, shared ones)
//     kit use ID [--key K] [--at X,Y] [--w W] [--tone T] [--fields JSON] [--set NAME=VALUE ...]   put a kit shape on --canvas
//     kit put ID FILE|- [--shared] | remove ID [--shared] | reload   save a kit (the canvas's, or every canvas's), or re-read files
//     kit bake ID [--keys a,b] [--title T] [--key K] [--keep] [--shared]   make a kit from shapes drawn on --canvas (the selection,
//                                 or --keys): {name} / {name=default} text is a field, {name[]=a|b} a list; the drawing becomes one kit shape
//     sources                     where plans can come from: the built-in file source, and toucan-source-* adapters with what each lists
//     plan                        the plan --canvas shows: source, state, views, problems
//     plan bind SOURCE REF [--views board,gantt] [--copy] | unbind | sync | dismiss
//     plan catalog                the kinds of view and their options, as an agent needs them
//     plan views | view add KIND [options] | view set ID [options] | view put FILE|- | view rm ID [--keep]
//                                 options: --id --title --group-by F --lanes F --rollup count,done,sum:F --filter EXPR|JSON --sort F,-G --fields a,b --color F
//                                 --scale day|week|month|auto --from DATE --to DATE --[no-]dependencies --[no-]hide-empty --date F --per-row N --direction RIGHT|DOWN
//     plan items [--json]         the plan's fields and items
//     plan set ITEM field=value... [--after ID | --first]   change an item upstream (an option by id or label; empty clears)
//     plan add --title T [field=value...] [--after ID | --first]   make an item upstream
//     references                  what people can read beside this canvas: its files, its project's, links on it
//     show REF|PATH|URL           open it for people, in the References panel beside the canvas
//
//   --agent NAME (or TOUCAN_AGENT) names you on the canvas: the status pill, your cursor, the glow's tag.
//
//   Any other command runs `toucan-<command>` from PATH with the same arguments and
//   TOUCAN_CANVAS set, so extensions live in their own repos (see README, "Extending").

import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync, mkdtempSync, accessSync, constants, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { FORMATS } from '../lib/tg.mjs'
import { connect } from '../lib/client.mjs'
import * as control from '../lib/control.mjs'
import { exportAccepted, repository } from '../lib/repo.mjs'
import { chooseCanvas, findProject, linkProject, projectRoot, tooGeneral } from '../lib/projects.mjs'
import { openInBrowser } from '../lib/open.mjs'
import { embedSceneInPng, embedSceneInSvg, extractSceneFromPng, extractSceneFromSvg } from '../lib/scene-embed.mjs'
import { normalizeKeys } from '../lib/export-utils.mjs'
import { validateArrangeOptions } from '../lib/spatial-verbs.mjs'
import { buildMatrixGraph, diffMatrixManifests, parseMatrixManifest } from '../lib/review-matrix.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const argv = process.argv.slice(2)
const flag = (name, fallback) => {
	const i = argv.indexOf(`--${name}`)
	if (i < 0) return fallback
	const v = argv[i + 1]
	argv.splice(i, v === undefined || v.startsWith('--') ? 1 : 2)
	return v === undefined || v.startsWith('--') ? true : v
}
const named = flag('canvas', process.env.TOUCAN_CANVAS || undefined)
const server = flag('server', process.env.TOUCAN_URL || undefined)
const agent = flag('agent', process.env.TOUCAN_AGENT || undefined)
for (const [name, value] of [['canvas', named], ['server', server], ['agent', agent]]) if (value === true) die(`--${name} needs a value`)
// Inside a project with a canvas, that's the canvas. Not something anyone typed, so `url` can tell the difference.
let here
try {
	here = process.cwd()
} catch {} // the directory has gone: nothing here can be a project
const canvas = named ?? (here && findProject(here)?.canvas)
const [cmd, ...rest] = argv
// Positional arguments after the command, once a case has consumed its flags.
const positional = () => argv.slice(1)

function die(msg) {
	console.error(`toucan: ${msg}`)
	process.exit(1)
}

function readText(file) {
	try {
		return readFileSync(file === '-' ? 0 : file, 'utf8')
	} catch (e) {
		if (e.code === 'ENOENT') die(`file not found: ${file}`)
		if (e.code === 'EISDIR') die(`is a directory, expected a file: ${file}`)
		die(`could not read ${file === '-' ? 'stdin' : file}: ${e.message}`)
	}
}

function readBytes(file) {
	try {
		return readFileSync(file === '-' ? 0 : file)
	} catch (e) {
		if (e.code === 'ENOENT') die(`file not found: ${file}`)
		if (e.code === 'EISDIR') die(`is a directory, expected a file: ${file}`)
		die(`could not read ${file === '-' ? 'stdin' : file}: ${e.message}`)
	}
}

function parseJson(src, label) {
	try {
		return JSON.parse(src)
	} catch (e) {
		die(`invalid JSON in ${label}: ${e.message}`)
	}
}

function readJson(file) {
	return parseJson(readText(file), file === '-' ? 'stdin' : file)
}

function readHelpLines() {
	const lines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1)
	return lines.slice(0, lines.findIndex((l) => !l.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, ''))
}

function printCommandHelp(target) {
	const lines = readHelpLines()
	if (!target) {
		console.log(lines.join('\n'))
		return
	}
	const out = []
	const re = new RegExp(`^    ${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`)
	for (let i = 0; i < lines.length; i++) {
		if (!re.test(lines[i])) continue
		out.push(lines[i])
		while (i + 1 < lines.length && /^ {6,}\S/.test(lines[i + 1])) out.push(lines[++i])
	}
	if (!out.length) {
		const alt = new RegExp(`^    .*\\|\\s*${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|\\||$)`)
		for (let i = 0; i < lines.length; i++) {
			if (!alt.test(lines[i])) continue
			out.push(lines[i])
			while (i + 1 < lines.length && /^ {6,}\S/.test(lines[i + 1])) out.push(lines[++i])
		}
	}
	if (out.length) {
		console.log(`Usage: toucan [--canvas NAME] ${target} ...\n\n${out.join('\n')}`)
	} else {
		console.log(lines.join('\n'))
	}
}

function wantsHelp(args) {
	for (let i = 0; i < args.length; i++) {
		const a = args[i]
		if (a === '--') return false
		if (a === '-e' || a === '--eval') {
			i++
			continue
		}
		if (a === '--help' || a === '-h') return true
	}
	return false
}

// Needs a server to talk to, and starts one if there's none.
const BUILTIN = ['url', 'canvases', 'summary', 'arrange', 'exec', 'screenshot', 'script', 'new', 'meta', 'graph', 'import', 'archive', 'notes', 'selection', 'proposals', 'log', 'versions', 'routine', 'threads', 'files', 'templates', 'draw', 'init', 'open', 'say', 'references', 'show', 'profiles', 'profile', 'add', 'animate', 'export', 'describe', 'plan', 'sources', 'plugins', 'reflexes', 'review', 'rendition', 'reload', 'diagram', 'kit', 'repo', 'dispatch']
// Works without one, or manages it.
const LOCAL = ['setup', 'doctor', 'agents', 'mcp', 'guide', 'status', 'start', 'stop', 'restart', 'update', 'version', '--version', '-v', 'help', '--help', '-h']
if (cmd && (BUILTIN.includes(cmd) || LOCAL.includes(cmd)) && !['help', '--help', '-h', 'version', '--version', '-v'].includes(cmd) && wantsHelp(rest)) {
	printCommandHelp(cmd)
	process.exit(0)
}
let client
if (cmd && !BUILTIN.includes(cmd) && !LOCAL.includes(cmd)) {
	// The name goes on the end of `toucan-`, so it must not be able to say anywhere else to run.
	if (!/^[a-z0-9][a-z0-9-]*$/i.test(cmd)) die(`unknown command ${cmd}`)
	// An extension command: `toucan foo …` runs `toucan-foo …` from PATH.
	const r = spawnSync(`toucan-${cmd}`, rest, { stdio: 'inherit', env: { ...process.env, ...(canvas && { TOUCAN_CANVAS: canvas }), ...(server && { TOUCAN_URL: server }) } })
	if (r.error?.code !== 'ENOENT') process.exit(r.error ? (console.error(`toucan: ${r.error.message}`), 1) : (r.status ?? 1))
} else if (BUILTIN.includes(cmd)) {
	try {
		if (!server) await control.ensure()
		// What people did on the canvas since this agent's last command comes with this one's answer, on stderr so it
		// stays out of output meant for a pipe (server/activity.mjs).
		client = connect({ canvas, server, agent, onActivity: process.env.TOUCAN_ACTIVITY === 'off' ? undefined : (text) => process.stderr.write(`${text}\n`) })
	} catch (e) {
		die(e.message)
	}
}
const cfg = client?.cfg
/** "bb:project:toucan" -> { connector: "bb", target: "project:toucan" } */
const splitTarget = (s) => {
	const i = String(s).indexOf(':')
	if (i < 1 || i === s.length - 1) die('--to CONNECTOR:TARGET, like bb:project:toucan')
	return { connector: s.slice(0, i), target: s.slice(i + 1) }
}
const call = (...a) => client.call(...a).catch((e) => die(e.message))
const exec = (...a) => client.exec(...a).catch((e) => die(e.message))
const cpath = (sub) => {
	try {
		return client.path(sub)
	} catch (e) {
		die(e.message)
	}
}

/** A graph file in any importable format, as TG. The format comes from --format or the extension. */
function readGraph(file, format) {
	format ??= file.endsWith('.canvas') ? 'jsoncanvas' : /\.(mmd|mermaid)$/.test(file) ? 'mermaid' : file.endsWith('.excalidraw') ? 'excalidraw' : file.endsWith('.png') ? 'png' : file.endsWith('.svg') ? 'svg' : 'tg'
	if (format === 'png' || format === 'svg') {
		try {
			const scene = format === 'png' ? extractSceneFromPng(readBytes(file)) : extractSceneFromSvg(readText(file))
			if (!scene) die(`no embedded toucanScene found in ${file === '-' ? 'stdin' : file}`)
			return scene
		} catch (e) {
			die(`could not extract embedded scene from ${file === '-' ? 'stdin' : file}: ${e.message}`)
		}
	}
	const src = readText(file)
	if (!FORMATS[format]?.import) die(`can't import ${format}; importable: ${Object.keys(FORMATS).filter((f) => FORMATS[f].import).join(', ')}, png, svg`)
	try {
		return FORMATS[format].import(src)
	} catch (e) {
		die(`could not parse ${file === '-' ? 'stdin' : file} as ${format}: ${e.message}`)
	}
}

/** `.toucan/` in a checkout, which is ignored there; an npm install's directory may not be writable, or shouldn't be written to. */
function screenshotDir() {
	const dir = join(ROOT, '.toucan')
	try {
		if (!existsSync(join(ROOT, '.git'))) throw new Error('not a checkout')
		mkdirSync(dir, { recursive: true })
		accessSync(dir, constants.W_OK)
		return dir
	} catch {
		return mkdtempSync(join(tmpdir(), 'toucan-')) // private to this user, unlike a shared name in /tmp
	}
}

const print = (v) => console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2))

/** Binds a canvas to a plan. A file plan may be named by a path on this machine: sent as it is, or copied into the canvas's files. */
async function bindPlan(name, source, ref, { views = [], copy = false } = {}) {
	const at = `/api/canvases/${encodeURIComponent(name)}`
	const body = { name: source, views }
	if (source === 'file' && !/^(files|project(-\d+)?)\//.test(ref) && existsSync(ref) && statSync(ref).isFile()) {
		if (copy) {
			const { dir } = await call(`${at}/files`)
			// Never over a file that's already there: it may be another canvas's plan, with edits in it.
			const base = basename(ref).replace(/(\.plan)?\.json$/, '')
			let file = `${base}.plan.json`
			for (let i = 2; existsSync(join(dir, file)); i++) file = `${base}-${i}.plan.json`
			mkdirSync(dir, { recursive: true })
			copyFileSync(ref, join(dir, file), constants.COPYFILE_EXCL)
			body.ref = `files/${file}`
			console.error(`toucan: copied ${ref} to ${join(dir, file)}; that copy is the plan now, and edits on the canvas are written to it`)
		} else body.path = resolve(ref)
	} else body.ref = ref
	return call(`${at}/plan/bind`, { method: 'POST', body: JSON.stringify(body) })
}
const viewKinds = (list) => (typeof list === 'string' ? list.split(',').map((k) => k.trim()).filter(Boolean).map((kind) => ({ kind })) : [])
/** A view's options from the command line. `none` (or an empty value) takes an option away, except where "none" is a value. */
function viewFlags() {
	const out = {}
	const take = (name, key, { keepNone = false, number = false } = {}) => {
		const v = flag(name)
		if (v === undefined) return
		if (v === true) die(`--${name} needs a value`)
		out[key] = !keepNone && (v === 'none' || v === '') ? null : number ? Number(v) : v
	}
	take('id', 'id')
	take('title', 'title')
	take('group-by', 'groupBy', { keepNone: true })
	take('lanes', 'lanes', { keepNone: true })
	take('rollup', 'rollup')
	take('color', 'color', { keepNone: true })
	take('filter', 'filter')
	take('sort', 'sort')
	take('fields', 'fields')
	take('scale', 'scale')
	take('from', 'from')
	take('to', 'to')
	take('date', 'date')
	take('direction', 'direction')
	take('per-row', 'perRow', { number: true })
	for (const [name, key] of [['dependencies', 'dependencies'], ['hide-empty', 'hideEmpty']]) {
		if (flag(name)) out[key] = true
		if (flag(`no-${name}`)) out[key] = false
	}
	return out
}
/** field=value arguments as a `set`. Values go as typed: the server reads an option by id or label, and an empty value clears. */
function fieldArgs(args) {
	const set = {}
	for (const a of args) {
		const i = a.indexOf('=')
		if (i < 1) die(`"${a}": write a change as field=value`)
		set[a.slice(0, i)] = a.slice(i + 1) === '' ? null : a.slice(i + 1)
	}
	return set
}

switch (cmd) {
	case 'url': {
		print(`${client.url(named ?? null)}#token=${cfg.token}`)
		break
	}
	case 'open': {
		const [name] = positional()
		const target = name ?? canvas ?? null
		const url = client.url(target)
		if (!(await openInBrowser(`${url}#token=${cfg.token}`))) {
			// No screen here (over ssh, say), so the person has to take the link elsewhere. An agent over MCP
			// shouldn't have the token in its transcript: someone at a terminal can print it.
			if (process.env.TOUCAN_VIA_MCP) print(`can't open a browser from here. The canvas is at ${url}. If the person isn't signed in on that browser, they can run \`toucan url\` for a link that does it.`)
			else print(`can't open a browser from here. Open this one, which signs you in:\n${url}#token=${cfg.token}`)
			break
		}
		print(`opened ${url}`)
		// Agents usually open a canvas to work on it: give the tab a moment to connect, so their next run lands there.
		for (let i = 0; target && i < 40; i++) {
			const c = (await call('/api/canvases')).canvases.find((x) => x.name === target)
			if (!c || c.open) break
			await new Promise((r) => setTimeout(r, 250))
		}
		break
	}
	case 'init': {
		const title = flag('title'), description = flag('description'), engine = flag('engine'), template = flag('template'), canvasFormat = flag('canvas-format'), wantOpen = !!flag('open')
		const [name] = positional()
		if (!here) die("the directory you're in no longer exists")
		const root = projectRoot(here)
		if (tooGeneral(root) && !name) die(`${root} is too general to be one project. Run this inside a project, or name a canvas with \`toucan new NAME\`.`)
		const existing = (await call('/api/canvases')).canvases.map((c) => c.name)
		const { canvas: chosen, create } = chooseCanvas({ root, name, existing })
		if (create) {
			await call('/api/canvases', { method: 'POST', body: JSON.stringify({ name: chosen, title: typeof title === 'string' ? title : basename(root), description, ...(typeof engine === 'string' && { engine }), ...(typeof canvasFormat === 'string' && { format: canvasFormat }), ...(typeof template === 'string' && { template }) }) })
		}
		if (!tooGeneral(root)) linkProject(root, chosen)
		const target = connect({ canvas: chosen, server })
		const url = target.url(chosen)
		const opened = wantOpen && (await openInBrowser(`${url}#token=${cfg.token}`))
		print({ canvas: chosen, created: create, project: root, url, opened: !!opened, files: (await call(`/api/canvases/${encodeURIComponent(chosen)}/files`)).dir })
		break
	}
	case 'reload': {
		// Make open tabs reload the page: after an upgrade, so they run the new code. One canvas's tabs, or every tab with --all.
		const all = flag('all')
		if (!all && !canvas) die('reload which canvas? Name one with --canvas, or reload every open tab with --all')
		print(await call(all ? '/api/reload' : `/api/reload/${encodeURIComponent(canvas)}`, { method: 'POST', body: '{}' }))
		break
	}
	case 'canvases':
		print((await call('/api/canvases')).canvases.map(({ thumb, ...c }) => c))
		break
	case 'summary': {
		const within = flag('within')
		print(await exec(`return toucan.summary(${JSON.stringify({ within: within || undefined })})`, undefined, undefined, 'reading the canvas'))
		break
	}
	case 'arrange': {
		const rawKeys = flag('keys')
		const edge = flag('edge')
		const axis = flag('axis')
		const rawGap = flag('gap')
		const align = flag('align')
		const rawColumns = flag('columns')
		const rawMaxWidth = flag('max-width')
		const label = flag('label')
		const [verb, extra] = positional()
		const usage = 'usage: arrange <align|distribute|stack|pack> --keys a,b,c [--edge left|center|right|top|middle|bottom] [--axis x|y] [--gap N] [--align start|center|end] [--columns N] [--max-width N]'
		if (!verb || extra !== undefined) die(usage)
		for (const [k, v] of [['keys', rawKeys], ['edge', edge], ['axis', axis], ['gap', rawGap], ['align', align], ['columns', rawColumns], ['max-width', rawMaxWidth], ['label', label]]) {
			if (v === true) die(`--${k} needs a value`)
		}
		if (rawKeys === undefined) die(`--keys is required (${usage})`)
		const keys = normalizeKeys(rawKeys)
		if (!keys.length) die('--keys needs at least one shape key')
		const parseNum = (name, raw) => {
			if (raw === undefined) return undefined
			const n = Number(raw)
			if (!Number.isFinite(n)) die(`--${name} must be a number`)
			return n
		}
		const opts = {}
		if (edge !== undefined) opts.edge = edge
		if (axis !== undefined) opts.axis = axis
		if (rawGap !== undefined) opts.gap = parseNum('gap', rawGap)
		if (align !== undefined) opts.align = align
		if (rawColumns !== undefined) opts.columns = parseNum('columns', rawColumns)
		if (rawMaxWidth !== undefined) opts.maxWidth = parseNum('max-width', rawMaxWidth)
		try {
			validateArrangeOptions(verb, opts)
		} catch (e) {
			die(e.message)
		}
		const code = `return toucan.arrange(${JSON.stringify(verb)}, ${JSON.stringify(keys)}, ${JSON.stringify(opts)})`
		print(await exec(code, 60000, label ?? `arrange ${verb}`, `arranging ${keys.length} shapes (${verb})`))
		break
	}
	case 'exec': {
		const label = flag('label')
		const args = positional()
		const i = args.findIndex((a) => a === '-e' || a === '--eval')
		const src = i >= 0 ? args[i + 1] : args[0] === '-' || !args[0] ? readText('-') : readText(args[0])
		if (src === undefined) die('usage: exec -e CODE | FILE | - [--label TEXT]')
		print(await exec(src, 120000, typeof label === 'string' ? label : undefined, typeof label === 'string' ? label : 'editing the canvas'))
		break
	}
	case 'screenshot': {
		const rawKeys = flag('keys')
		if (rawKeys === true) die('--keys needs a comma-separated list of shape keys')
		const parsePositive = (name, raw) => {
			if (raw === undefined) return undefined
			if (raw === true) die(`--${name} needs a positive number`)
			const n = Number(raw)
			if (!Number.isFinite(n) || n <= 0) die(`--${name} must be a positive number`)
			return n
		}
		const max = parsePositive('max', flag('max'))
		const scale = parsePositive('scale', flag('scale'))
		let keys = null
		if (rawKeys !== undefined) {
			keys = normalizeKeys(rawKeys)
			if (!keys.length) die('--keys needs at least one shape key')
		}
		const out = positional()[0] ?? join(screenshotDir(), `${canvas}.png`)
		const opts = { keys, ...(max !== undefined && { max }), ...(scale !== undefined && { scale }) }
		const [b64, scene] = await Promise.all([
			exec(`return toucan.screenshot(${JSON.stringify(opts)})`, 120000, undefined, 'looking at the canvas'),
			call(cpath('/graph?format=tg')).catch(() => null),
		])
		if (!b64) die(keys?.length ? `no shapes match --keys: ${keys.join(', ')}` : 'canvas is empty')
		const png = Buffer.from(b64, 'base64')
		writeFileSync(out, scene ? embedSceneInPng(png, scene) : png)
		print(out)
		break
	}
	case 'animate': {
		// An animated build of the canvas as a GIF: boxes appear in the order the arrows go (app/animate.js). Nothing changes.
		const opts = { max: Number(flag('max', 1200)), step: Number(flag('step', 700)), hold: Number(flag('hold', 2500)) }
		const out = positional()[0] ?? join(screenshotDir(), `${canvas}.gif`)
		const r = await exec(`return toucan.animate(${JSON.stringify(opts)})`, 180000, undefined, 'making an animated GIF')
		if (!r) die('canvas is empty')
		writeFileSync(out, Buffer.from(r.gif, 'base64'))
		print(`${out}  (${r.frames} frames, ${r.width}x${r.height})`)
		break
	}
	case 'describe':
		// What the diagram says, in words: to check it against what was asked without a picture. Read from the server's copy.
		process.stdout.write(await call(cpath('/graph?format=text'), {}, { text: true }))
		break
	case 'export': {
		// One way out for every kind of file. A picture (svg, png, gif) is drawn in a tab; the rest is the graph, from the server.
		const KINDS = { svg: 'svg', png: 'png', gif: 'gif', mmd: 'mermaid', mermaid: 'mermaid', canvas: 'jsoncanvas', dot: 'dot', excalidraw: 'excalidraw', json: 'tg', txt: 'text' }
		const named = flag('format')
		const rawKeys = flag('keys')
		const rawMax = flag('max')
		const rawScale = flag('scale')
		const rawStep = flag('step')
		const rawHold = flag('hold')
		if (named === true) die('--format needs a value')
		if (rawKeys === true) die('--keys needs a comma-separated list of shape keys')
		const parsePositive = (name, raw) => {
			if (raw === undefined) return undefined
			if (raw === true) die(`--${name} needs a positive number`)
			const n = Number(raw)
			if (!Number.isFinite(n) || n <= 0) die(`--${name} must be a positive number`)
			return n
		}
		const max = parsePositive('max', rawMax)
		const scale = parsePositive('scale', rawScale)
		const step = parsePositive('step', rawStep)
		const hold = parsePositive('hold', rawHold)
		const out = positional()[0]
		const kind = typeof named === 'string' ? ({ ...KINDS, jsoncanvas: 'jsoncanvas', tg: 'tg', text: 'text' })[named] : KINDS[String(out ?? '').split('.').pop().toLowerCase()]
		if (!out || !kind) die(`usage: export OUT [--format F] [--keys a,b] [--scale N] [--max PX]   OUT ends in one of ${Object.keys(KINDS).map((k) => '.' + k).join(' ')}, or name the format: svg, png, gif, mermaid, jsoncanvas, dot, excalidraw, tg, text`)
		let keys = null
		if (rawKeys !== undefined) {
			keys = normalizeKeys(rawKeys)
			if (!keys.length) die('--keys needs at least one shape key')
		}
		if (kind === 'svg') {
			// The picture carries its title, what it says in words (<title>/<desc>), and the round-trip scene payload.
			const [info, desc, scene] = await Promise.all([
				call(cpath('/info')),
				call(cpath('/graph?format=text'), {}, { text: true }),
				call(cpath('/graph?format=tg')).catch(() => null),
			])
			const r = await exec(`return toucan.svg(${JSON.stringify({ keys, title: info.title ?? canvas, desc })})`, 120000, undefined, 'exporting an SVG')
			if (!r) die(keys?.length ? `no shapes match --keys: ${keys.join(', ')}` : 'canvas is empty')
			writeFileSync(out, scene ? embedSceneInSvg(r.svg, scene) : r.svg)
			print(`${out}  (${r.width}x${r.height})`)
		} else if (kind === 'png') {
			const opts = { keys, ...(max !== undefined && { max }), ...(scale !== undefined && { scale }) }
			const [b64, scene] = await Promise.all([
				exec(`return toucan.screenshot(${JSON.stringify(opts)})`, 120000, undefined, 'exporting a PNG'),
				call(cpath('/graph?format=tg')).catch(() => null),
			])
			if (!b64) die(keys?.length ? `no shapes match --keys: ${keys.join(', ')}` : 'canvas is empty')
			const png = Buffer.from(b64, 'base64')
			writeFileSync(out, scene ? embedSceneInPng(png, scene) : png)
			print(out)
		} else if (kind === 'gif') {
			const r = await exec(`return toucan.animate(${JSON.stringify({ max: max ?? 1200, step: step ?? 700, hold: hold ?? 2500 })})`, 180000, undefined, 'making an animated GIF')
			if (!r) die('canvas is empty')
			writeFileSync(out, Buffer.from(r.gif, 'base64'))
			print(`${out}  (${r.frames} frames, ${r.width}x${r.height})`)
		} else {
			const got = await call(cpath(`/graph?format=${kind}`), {}, { text: kind !== 'tg' })
			writeFileSync(out, typeof got === 'string' ? got : JSON.stringify(got, null, 2) + '\n')
			print(out)
		}
		break
	}
	case 'rendition': {
		// A named, published picture of part of the canvas (server/renditions.mjs). Drawn only when asked: never on a save.
		const keys = flag('keys'), frame = flag('frame'), all = flag('all'), format = flag('format'), alt = flag('alt'), title = flag('title')
		const noCatalogue = !!flag('no-catalogue'), asJson = !!flag('json')
		const [, sub, name, extra] = argv
		const at = (n = '') => cpath(`/renditions${n ? `/${encodeURIComponent(n)}` : ''}`)
		const usage = 'usage: rendition set NAME [--keys a,b | --frame KEY | --all] [--format svg|png] [--alt TEXT] [--title TEXT] | publish NAME [--no-catalogue] | list [--json] | remove NAME [--no-catalogue]'
		const catalogueSaid = (c) => {
			if (c?.error) die(`the picture is done, but the include catalogue wasn't changed: ${c.error}`)
		}
		if (extra !== undefined) die(usage)
		if (sub === 'set' && name) {
			for (const [k, v] of [['keys', keys], ['frame', frame], ['format', format], ['alt', alt], ['title', title]]) if (v === true) die(`--${k} needs a value`)
			if ([keys, frame, all].filter((v) => v !== undefined).length > 1) die('one of --keys, --frame or --all')
			if (format !== undefined && !['svg', 'png'].includes(format)) die('--format: svg or png')
			const select = keys !== undefined ? { keys: String(keys).split(',') } : frame !== undefined ? { frame } : all ? { all: true } : undefined
			const r = await call(at(name), { method: 'PUT', body: JSON.stringify({ select, format, alt, title }) })
			print(asJson ? r : `${r.created ? 'defined' : 'changed'} ${r.name}: ${r.select.all ? 'the whole canvas' : r.select.frame ? `frame ${r.select.frame}` : `keys ${r.select.keys.join(', ')}`}, as ${r.format.toUpperCase()}. \`toucan rendition publish ${r.name}\` draws it.`)
			if (!r.alt) console.error(`toucan: ${r.name} has no --alt: a document that includes it would have no words for people who can't see it`)
		} else if (sub === 'publish' && name) {
			const r = await call(`${at(name)}/publish`, { method: 'POST', body: JSON.stringify({ catalogue: !noCatalogue, agent }) })
			if (asJson) print(r)
			else {
				print(`${r.unchanged ? 'unchanged' : 'published'} ${r.rendition.name}: ${r.picture}${r.rendition.version?.n ? ` (from version ${r.rendition.version.n})` : ''}`)
				if (r.catalogue?.name) console.error(`toucan: in the include catalogue as ${r.catalogue.name} (${r.catalogue.file}); a document includes it with <!-- include: ${r.catalogue.name} -->`)
			}
			catalogueSaid(r.catalogue)
		} else if (sub === 'remove' && name) {
			const r = await call(`${at(name)}${noCatalogue ? '?catalogue=0' : ''}`, { method: 'DELETE' })
			print(asJson ? r : `removed ${r.removed}${r.catalogue?.removed ? `, and ${r.catalogue.name} from the include catalogue` : ''}`)
			catalogueSaid(r.catalogue)
		} else if ((sub === 'list' || !sub) && !name) {
			const r = await call(at())
			if (asJson) print(r.renditions)
			else if (!r.renditions.length) print(`no renditions on ${canvas} yet: \`toucan rendition set NAME\` defines one`)
			else print(r.renditions.map((x) => `${x.name}  ${x.state}${x.why ? ` (${x.why})` : ''}  ${x.format}  ${x.select.all ? 'all' : x.select.frame ? `frame ${x.select.frame}` : `keys ${x.select.keys.join(',')}`}  ${x.picture ?? '(not drawn yet)'}`).join('\n'))
		} else die(usage)
		break
	}
	case 'script': {
		const [sub, name, file] = rest
		if (sub === 'list') print((await call(cpath(`/scripts`))).scripts.map((s) => s.name))
		else if (sub === 'put' && name && file) {
			await call(cpath(`/scripts/${name}`), { method: 'PUT', body: readText(file) })
			print(`installed ${name} on ${canvas}`)
		} else if (sub === 'rm' && name) {
			await call(cpath(`/scripts/${name}`), { method: 'DELETE' })
			print(`removed ${name}`)
		} else die('usage: script list | put NAME FILE | rm NAME')
		break
	}
	case 'new': {
		const title = flag('title'), description = flag('description'), engine = flag('engine', 'tldraw'), from = flag('from'), canvasFormat = flag('canvas-format'), template = flag('template'), palette = flag('palette')
		const [name] = positional()
		if (!name) die('usage: new NAME [--engine tldraw|excalidraw] [--from CANVAS|FILE] [--title T] [--description D]')
		const seed = from && existsSync(from) && statSync(from).isFile() ? { graph: readGraph(from, flag('format')) } : from ? { from } : {}
		const planSource = flag('plan'), planViews = flag('views')
		const planRef = positional()[1]
		if (planSource !== undefined && (planSource === true || !planRef)) die('usage: new NAME --plan SOURCE REF [--views board,gantt]   (see `toucan sources`)')
		await call('/api/canvases', { method: 'POST', body: JSON.stringify({ name, title, description, engine, ...seed, ...(canvasFormat && { format: canvasFormat }), ...(typeof template === 'string' && { template }), ...(typeof palette === 'string' && { palette }) }) })
		if (planSource) {
			const bound = await bindPlan(name, planSource, planRef, { views: viewKinds(planViews === undefined ? 'board' : planViews), copy: true })
			console.error(`toucan: ${name} shows "${bound.source.title}" (${bound.items} items) as ${bound.views.map((v) => v.id).join(', ') || 'no views yet'}${bound.state === 'waiting' ? '; the views are drawn when the canvas is opened' : ''}`)
		}
		print(`made ${name} — open ${client.url(name)}`)
		break
	}
	case 'meta': {
		const title = flag('title'), description = flag('description'), canvasFormat = flag('canvas-format'), profile = flag('profile'), palette = flag('palette')
		if (profile === true) die('usage: meta --profile SOURCE/ID|none   (see `toucan profiles`)')
		if (palette === true) die('usage: meta --palette default|press|admiralty|diagram')
		print(await call(cpath(`/meta`), { method: 'PATCH', body: JSON.stringify({ title, description, ...(canvasFormat && { format: canvasFormat === 'none' ? '' : canvasFormat }), ...(typeof profile === 'string' && { profile: profile === 'none' ? '' : profile }), ...(typeof palette === 'string' && { palette: palette === 'none' ? '' : palette }) }) }))
		break
	}
	case 'profiles': {
		const [, sub, id] = argv
		if (sub === 'add') {
			// An agent of your own, from its folder: what most people need, with no registry.
			const workdir = flag('workdir')
			if (!id || typeof workdir !== 'string') die('usage: profiles add ID --workdir DIR [--name N] [--description D] [--instructions TEXT] [--context FILE,FILE]')
			const context = flag('context'), name = flag('name'), description = flag('description'), instructions = flag('instructions')
			const made = await call('/api/profiles', { method: 'POST', body: JSON.stringify({ id, workdir: resolve(workdir), ...(typeof name === 'string' && { name }), ...(typeof description === 'string' && { description }), ...(typeof instructions === 'string' && { instructions }), ...(typeof context === 'string' && { context: context.split(',') }) }) })
			print(made)
			console.error(`toucan: work with ${made.name} on a canvas with \`toucan --canvas NAME meta --profile ${made.ref}\`, or pick it in the chat panel`)
		} else if (!sub) print(await call('/api/profiles'))
		else die('usage: profiles [add ID --workdir DIR]')
		break
	}
	case 'profile':
		print((await call(cpath('/profile'))).profile)
		break
	case 'dispatch': {
		const [, sub, name] = argv, query = flag('query')
		if (!sub) print(await call('/api/dispatch'))
		else if (sub === 'targets' && name) print(await call(`/api/dispatch/${encodeURIComponent(name)}/targets${typeof query === 'string' ? `?query=${encodeURIComponent(query)}` : ''}`))
		else die('usage: dispatch [targets CONNECTOR [--query Q]]')
		break
	}
	case 'plugins': {
		// What the server found, and, from this shell's own PATH, the extension commands `toucan NAME` would run.
		const { scanCommands } = await import('../server/plugins.mjs')
		print({ ...(await call('/api/plugins')), commands: scanCommands() })
		break
	}
	case 'sources':
		print((await call(`/api/sources${canvas ? `?canvas=${encodeURIComponent(canvas)}` : ''}`)).sources)
		break
	case 'plan': {
		const [, sub] = argv
		const post = (path, body) => call(cpath(`/plan${path}`), { method: 'POST', body: JSON.stringify(body ?? {}) })
		// What a write came to: the items as they now stand, or the refusal, as the reason this command failed.
		const written = (r) => {
			const bad = r.results.filter((x) => !x.ok)
			if (bad.length) die(bad.map((x) => `${x.error}: ${x.message ?? 'refused'}`).join('\n'))
			print(r.results.map((x) => x.item))
		}
		if (!sub) print(await call(cpath('/plan')))
		else if (sub === 'catalog') print((await call('/api/plan/catalog')).text)
		else if (sub === 'bind') {
			const views = flag('views'), copy = !!flag('copy')
			const [, , source, ref] = argv
			if (!source || !ref) die('usage: plan bind SOURCE REF [--views board,gantt] [--copy]   (see `toucan sources`; a file plan is files/PATH or project/PATH)')
			print(await bindPlan(canvas ?? die('which canvas? Pass --canvas NAME'), source, ref, { views: viewKinds(views), copy }))
		} else if (sub === 'unbind') print(await call(cpath('/plan'), { method: 'DELETE' }))
		else if (sub === 'sync') print(await post('/sync'))
		else if (sub === 'dismiss') print(await call(cpath('/plan/problems'), { method: 'DELETE' }))
		else if (sub === 'views') print((await call(cpath('/plan/views'))).views)
		else if (sub === 'view') {
			const keep = !!flag('keep')
			const opts = viewFlags()
			const [, , verb, what] = argv
			if (verb === 'add' && what) print((await post('/views', { ...opts, kind: what })).view)
			else if (verb === 'set' && what) print((await call(cpath(`/plan/views/${encodeURIComponent(what)}`), { method: 'PATCH', body: JSON.stringify(opts) })).view)
			else if (verb === 'put' && what) print((await post('/views', readJson(what))).view)
			else if (verb === 'rm' && what) print((await call(cpath(`/plan/views/${encodeURIComponent(what)}${keep ? '?keep' : ''}`), { method: 'DELETE' })).views)
			else die('usage: plan view add KIND [options] | set ID [options] | put FILE|- | rm ID [--keep]   (`plan catalog` lists kinds and options)')
		} else if (sub === 'items') {
			if (flag('json')) print(await call(cpath('/plan/items')))
			else print((await call(cpath('/plan/items?text'))).text)
		} else if (sub === 'set' || sub === 'add') {
			const after = flag('after'), first = !!flag('first'), title = flag('title')
			const place = first ? { after: null } : typeof after === 'string' ? { after } : undefined
			const args = argv.slice(2)
			if (sub === 'set') {
				const [id, ...fields] = args
				if (!id || (!fields.length && !place && typeof title !== 'string')) die('usage: plan set ITEM field=value... [--after ID | --first]')
				written(await post('/write', { changes: [{ op: 'update', id, set: { ...fieldArgs(fields), ...(typeof title === 'string' && { title }) }, ...(place && { place }) }] }))
			} else {
				if (typeof title !== 'string') die('usage: plan add --title T [field=value...] [--after ID | --first]')
				written(await post('/write', { changes: [{ op: 'create', set: { ...fieldArgs(args), title }, ...(place && { place }) }] }))
			}
		} else die('usage: plan [bind SOURCE REF | unbind | sync | catalog | views | view add|set|put|rm | items | set ITEM f=v | add --title T | dismiss]')
		break
	}
	case 'repo': {
		const format = flag('format')
		const [, sub = 'status', file] = argv
		if (format !== undefined && typeof format !== 'string') die('--format needs a format name')
		if (argv.length > (sub === 'bind' ? 3 : 2) || (format !== undefined && sub !== 'bind')) die('usage: repo bind FILE [--format F] | status | diff | write | unbind')
		const repo = repository({ root: projectRoot(here), canvas: canvas ?? die('which canvas? Run `toucan init` first, or pass --canvas'), server: server ?? cfg.url })
		if (sub === 'bind' && file) print(repo.bind(file, typeof format === 'string' ? format : undefined))
		else if (sub === 'unbind') print(repo.unbind())
		else if (sub === 'status') print(repo.status())
		else if (sub === 'diff' || sub === 'write') {
			const state = repo.status()
			const text = exportAccepted(await call(cpath('/graph?format=tg')), state.format)
			if (sub === 'diff') process.stdout.write(repo.diff(text))
			else print(repo.write(text))
		} else die('usage: repo bind FILE [--format F] | status | diff | write | unbind')
		break
	}
	case 'graph': {
		const format = flag('format', 'tg')
		if (!FORMATS[format]?.export) die(`--format: one of ${Object.keys(FORMATS).filter((f) => FORMATS[f].export).join(', ')}`)
		const out = await call(cpath(`/graph?format=${format}${flag('raw') ? '&raw' : ''}`), {}, { text: format !== 'tg' })
		const text = typeof out === 'string' ? out : JSON.stringify(out, null, 2) + '\n'
		if (positional()[0]) {
			writeFileSync(positional()[0], text)
			print(positional()[0])
		} else process.stdout.write(text)
		break
	}
	case 'import': {
		const file = positional()[0]
		if (!file) die('usage: import FILE [--format tg|jsoncanvas|mermaid|excalidraw] [--move] [--prune] [--propose]')
		const tg = readGraph(file, flag('format'))
		if (tg.warnings?.length) console.error(`toucan: ${tg.warnings.length} line(s) not understood:\n  ${tg.warnings.join('\n  ')}`)
		const opts = { move: !!flag('move'), prune: !!flag('prune'), propose: !!flag('propose') }
		const named = flag('label')
		const label = typeof named === 'string' ? named : ['import', file === '-' ? 'from stdin' : basename(file), opts.move && '--move', opts.prune && '--prune', opts.propose && '--propose'].filter(Boolean).join(' ')
		print(await exec(`return await toucan.applyGraph(${JSON.stringify(tg)}, ${JSON.stringify(opts)})`, 120000, label, typeof named === 'string' ? named : `${opts.propose ? 'proposing' : 'importing'} ${file === '-' ? 'a graph' : basename(file)}`))
		break
	}
	case 'proposals': {
		const writeback = !!flag('writeback')
		const [, sub, ...keys] = argv
		if (writeback && sub !== 'accept') die('--writeback is used with proposals accept')
		const repo = writeback && repository({ root: projectRoot(here), canvas, server: server ?? cfg.url })
		if (repo) repo.check()
		if (!sub) print(await exec('return toucan.proposals()', undefined, undefined, 'reading the proposals'))
		else if (sub === 'accept' || sub === 'reject') {
			const result = await exec(`return toucan.${sub}(...${JSON.stringify(keys)})`, undefined, undefined, `${sub === 'accept' ? 'accepting' : 'rejecting'} proposals`)
			if (!repo) print(result)
			else {
				try {
					const state = repo.status()
					const text = exportAccepted(await call(cpath('/graph?format=tg')), state.format)
					print({ ...result, writeback: repo.write(text) })
				} catch (error) { die(`proposals accepted on the canvas; repository writeback failed: ${error.message}. Use repo diff and repo write to finish.`) }
			}
		} else die('usage: proposals [accept|reject [KEY...]] [--writeback]')
		break
	}
	case 'selection':
		print(await exec('return toucan.selection()', undefined, undefined, 'looking at your selection'))
		break
	case 'notes': {
		const all = argv.includes('--all') && (argv.splice(argv.indexOf('--all'), 1), true)
		const reply = flag('reply')
		const [, sub, key] = argv
		const tldrawOnly = `if (toucan.engine !== 'tldraw') throw new Error('notes are a tldraw convention; this canvas runs ' + toucan.engine)\n`
		if (sub === 'resolve' && key && typeof reply === 'string') print(await exec(`${tldrawOnly}return toucan.resolveNote(${JSON.stringify(key)}, ${JSON.stringify(reply)})`, undefined, undefined, 'answering a note'))
		else if (!sub) print(await exec(`${tldrawOnly}return toucan.notes(${JSON.stringify({ all })})`, undefined, undefined, 'reading the notes'))
		else die('usage: notes [--all] | notes resolve KEY --reply TEXT')
		break
	}
	case 'reflexes': {
		const asJson = flag('json')
		const when = flag('when'), routine = flag('routine'), does = flag('do'), tell = flag('tell'), under = flag('under'), before = flag('before'), about = flag('about'), answers = flag('answers'), on = flag('on'), stage = flag('stage'), all = flag('all'), starterName = flag('starter'), args = flag('args')
		const [, sub, name, extra] = argv
		const base = (rest = '') => cpath(`/reflexes${rest}`)
		// Code given inline, or the name of a file that holds it.
		const code = (v, what) => {
			if (v === undefined) return undefined
			if (typeof v !== 'string') die(`--${what} needs a value: code, or a file holding it`)
			return existsSync(v) && statSync(v).isFile() ? readText(v) : v === '-' ? readText('-') : v
		}
		const tree = (r) => {
			const lines = [...(r.tree.length ? r.tree : ['No reflexes yet. `toucan reflexes starters` lists some to begin with.'])]
			if (r.resting) lines.push(`Resting until ${r.resting}: they acted too often in a short time.`)
			for (const a of r.asks) lines.push(`ask #${a.id} from ${a.node} (${a.why})${a.on?.length ? ` on ${a.on.join(', ')}` : ''}${a.text ? `: ${a.text}` : ''}`)
			if (r.wake) lines.push('The agent may be woken for an ask (wake on).')
			return lines.join('\n')
		}
		if (!sub) print(asJson ? await call(base()) : tree(await call(base())))
		else if (sub === 'starters') print((await call(base())).starters)
		else if (sub === 'suggest') print((await call(base('/suggest'))).suggestions)
		else if (sub === 'add' && typeof starterName === 'string') print(await call(base(), { method: 'POST', body: JSON.stringify({ starter: starterName, status: on ? 'on' : 'watching', agent }) }))
		else if (sub === 'add' && name) {
			const node = { name, when: code(when, 'when'), about: typeof about === 'string' ? about : undefined, under: typeof under === 'string' ? under : undefined, status: on ? 'on' : 'watching', ...(typeof answers === 'string' && { answers: Number(answers) }) }
			if ([routine, does, tell].filter(Boolean).length > 1) die('one of --routine, --do or --tell')
			if (typeof routine === 'string') node.do = { routine, ...(typeof args === 'string' && { args: parseJson(args, '--args') }) }
			else if (does !== undefined) node.do = { code: code(does, 'do') }
			else if (tell) node.do = { tell: true }
			print(await call(base(), { method: 'POST', body: JSON.stringify({ node, before: typeof before === 'string' ? before : undefined, agent }) }))
		} else if (['on', 'watch', 'off'].includes(sub) && name) print(await call(base(`/${name}`), { method: 'PATCH', body: JSON.stringify({ status: sub === 'watch' ? 'watching' : sub }) }))
		else if (sub === 'rm' && name) print(await call(base(`/${name}`), { method: 'DELETE' }))
		else if (sub === 'try' && name) print(await call(base(`/${name}/try`), { method: 'POST', body: JSON.stringify({ stage: code(stage, 'stage') }) }))
		else if (sub === 'asks' && name === 'dismiss' && extra) print(await call(base(`/asks/${extra}/dismiss`), { method: 'POST' }))
		else if (sub === 'asks' && !name) print((await call(base(`/asks${all ? '?all' : ''}`))).asks)
		else if (sub === 'wake' && ['on', 'off'].includes(name)) print(await call(base('/wake'), { method: 'POST', body: JSON.stringify({ on: name === 'on' }) }))
		else die('usage: reflexes | add NAME --when CODE (--routine R [--args JSON] | --do CODE | --tell) [--under NODE] [--before NODE] [--about TEXT] [--answers ASK] [--on] | add --starter NAME [--on] | on|watch|off NAME | rm NAME | try NAME [--stage CODE] | starters | suggest | asks [--all] | asks dismiss ID | wake on|off')
		break
	}
	case 'say': {
		const at = flag('at')
		const text = positional().join(' ')
		if (!text && typeof at !== 'string') die('usage: say TEXT [--at KEY,KEY]')
		const r = await call(cpath('/say'), { method: 'POST', body: JSON.stringify({ agent, text, keys: typeof at === 'string' ? at.split(',') : [] }) })
		if (!r.tabs) console.error('toucan: nobody has this canvas open, so nobody saw that')
		break
	}
	case 'references': {
		const r = await call(cpath('/references'))
		print({ roots: r.roots, files: r.files.map((f) => f.ref), ...(r.cut && { cut: true }) })
		break
	}
	case 'show': {
		const [what] = positional()
		if (!what) die('usage: show REF|PATH|URL   (files/notes.md, project/README.md, a path inside either, or https://…)')
		// A reference as people would write one, or a path on disk that the server turns into one.
		const asRef = /^https?:\/\//i.test(what) || /^(files|(project|agent)(-\d+)?)\//.test(what)
		const r = await call(cpath('/show'), { method: 'POST', body: JSON.stringify({ agent, ...(asRef ? { ref: what } : { path: resolve(what) }) }) })
		if (!r.tabs) console.error('toucan: nobody has this canvas open, so nobody saw it')
		print({ shown: r.ref, tabs: r.tabs })
		break
	}
	case 'archive':
		print(await call(cpath(`/archive`), { method: 'POST' }))
		break
	case 'log': {
		// --since: an ISO time, epoch ms, or an age (30m, 2h, 7d).
		let since = flag('since', '')
		const age = /^(\d+)([smhd])$/.exec(since)
		if (age) since = new Date(Date.now() - age[1] * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[age[2]]).toISOString()
		print((await call(cpath(`/log?since=${encodeURIComponent(since)}`))).entries)
		break
	}
	case 'versions': {
		const format = flag('format')
		const [, sub, arg, ...more] = argv
		if (!sub) print((await call(cpath('/versions'))).versions)
		else if (sub === 'save' && arg) print(await call(cpath('/versions'), { method: 'POST', body: JSON.stringify({ label: [arg, ...more].join(' '), source: 'agent' }) }))
		else if (sub === 'show' && arg) {
			const out = await call(cpath(`/versions/${arg}/graph?format=${format ?? 'tg'}`), {}, { text: !!format && format !== 'tg' })
			print(out)
		} else if (sub === 'restore' && arg) print(await call(cpath(`/versions/${arg}/restore`), { method: 'POST' }))
		else die('usage: versions [save LABEL | show N [--format F] | restore N]')
		break
	}
	case 'templates': {
		const [, sub, id] = argv
		if (sub === 'show' && id) print(await call(`/api/templates/${id}`))
		else if (!sub) {
			// Starters first (whole canvases), then blocks by what they're for.
			const { groups, templates } = await call('/api/templates')
			print({
				starters: templates.filter((t) => t.type === 'starter').map(({ id, title, use, parts }) => ({ id, title, use, has: parts })),
				blocks: groups.map((g) => ({ group: g.label, about: g.about, blocks: templates.filter((t) => t.type === 'block' && t.group === g.id).map(({ id, title, use }) => ({ id, title, use })) })),
			})
		} else die('usage: templates [show ID]')
		break
	}
	case 'draw': {
		const label = flag('label'), move = !!flag('move'), update = move || !!flag('update')
		const prefix = flag('prefix'), frameKey = flag('frame'), title = flag('title')
		for (const [name, value] of [['prefix', prefix], ['frame', frameKey], ['title', title]]) if (value === true) die(`--${name} needs a value`)
		const [, file] = argv
		if (!file) die('usage: draw FILE|- [--update] [--move] [--prefix P] [--frame KEY] [--title T] [--label T]')
		const { layOut, placeDrawing } = await import('../lib/layouts.mjs')
		const spec = readJson(file)
		const tg = await layOut(spec).catch((e) => die(e.message))
		const { shapes } = await exec('const g = toucan.graph(); return { shapes: [...g.nodes, ...g.groups].filter((n) => n.box).map((n) => ({ key: n.key, box: n.box })) }', undefined, undefined, 'finding room to draw')
		const frame = frameKey || title ? { key: typeof frameKey === 'string' ? frameKey : `frame-${String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'drawing'}`, title: typeof title === 'string' ? title : undefined } : null
		const placed = (() => {
			try {
				return placeDrawing(tg, { spec, existing: shapes, update, prefix: typeof prefix === 'string' ? prefix : undefined, frame })
			} catch (e) {
				return die(e.message)
			}
		})()
		const named = typeof label === 'string' ? label : `draw ${spec.title ?? spec.kind}`
		const out = await exec(`return await toucan.applyGraph(${JSON.stringify(tg)}, ${JSON.stringify({ move })})`, 120000, named, typeof label === 'string' ? label : `drawing ${spec.title ?? spec.kind}`)
		print(placed.prefix ? { ...out, keysPrefixed: placed.prefix } : out)
		break
	}
	case 'diagram': {
		// Diagrams an engine lays out (server/diagrams.mjs): the spec is the record, the canvas a view of it you can edit.
		const [, sub = 'list', arg] = argv
		const engine = flag('engine'), mode = flag('mode'), style = flag('style'), at = flag('at'), nameFlag = flag('name')
		for (const [k, v] of [['engine', engine], ['mode', mode], ['style', style], ['at', at], ['name', nameFlag]]) if (v === true) die(`--${k} needs a value`)
		const usage = 'usage: diagram [list] | draw FILE|- [--name N] [--engine E] [--mode exact|native] [--style S] [--at X,Y] | show NAME | redraw NAME | set NAME [--mode M] [--style S] [--engine E] [--at X,Y] | sync NAME | release NAME'
		const dpath = (name, action) => cpath(`/diagrams${name ? `/${encodeURIComponent(name)}` : ''}${action ? `/${action}` : ''}`)
		const origin = () => {
			if (at === undefined) return undefined
			const [x, y] = String(at).split(',').map(Number)
			if (!Number.isFinite(x) || !Number.isFinite(y)) die('--at: X,Y in page coordinates')
			return { x, y }
		}
		/** Clear of what's on the page: to the right of it, level with its top. */
		const room = async () => {
			const b = await exec('const g = toucan.graph(); const bs = [...g.nodes, ...g.groups].map((n) => n.box).filter(Boolean); return bs.length ? { x: Math.max(...bs.map((b) => b.x + b.w)) + 200, y: Math.min(...bs.map((b) => b.y)) } : { x: 0, y: 0 }', undefined, undefined, 'finding room to draw')
			return { x: Math.round(b.x), y: Math.round(b.y) }
		}
		const put = async (r, label, doing) => {
			const placed = await exec(`return await toucan.diagram.place(${JSON.stringify(r.place)})`, 120000, label, doing)
			const { place, ...rest } = r
			return { ...rest, placed }
		}
		if (sub === 'list') print((await call(dpath())).diagrams)
		else if (sub === 'show') {
			if (!arg) die(usage)
			print(await call(dpath(arg)))
		} else if (sub === 'draw') {
			if (!arg) die(usage)
			const spec = readJson(arg)
			const name = typeof nameFlag === 'string' ? nameFlag : arg === '-' ? die('--name: a name for a spec from stdin') : basename(arg).replace(/\.json$/i, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '')
			const known = (await call(dpath())).diagrams.some((d) => d.name === name)
			const r = await call(dpath(name), { method: 'PUT', body: JSON.stringify({ spec, engine, mode, style, origin: origin() ?? (known ? undefined : await room()) }) })
			print(await put(r, `diagram draw ${name}`, `drawing ${r.title ?? name}`))
		} else if (sub === 'set') {
			if (!arg) die(usage)
			const r = await call(dpath(arg), { method: 'PUT', body: JSON.stringify({ engine, mode, style, origin: origin() }) })
			print(await put(r, `diagram set ${arg}`, `redrawing ${arg}`))
		} else if (sub === 'redraw') {
			if (!arg) die(usage)
			print(await put(await call(dpath(arg, 'redraw'), { method: 'POST' }), `diagram redraw ${arg}`, `redrawing ${arg}`))
		} else if (sub === 'sync') {
			if (!arg) die(usage)
			print(await exec(`return await toucan.diagram.sync(${JSON.stringify(arg)})`, 120000, `diagram sync ${arg}`, `syncing ${arg}`))
		} else if (sub === 'release') {
			if (!arg) die(usage)
			print(await call(dpath(arg), { method: 'DELETE' }))
		} else die(usage)
		break
	}
	case 'kit': {
		// Kits (server/kits.mjs, lib/kits.mjs): one shape type, `kit`, drawn from a template in the canvas palette.
		const [, sub = 'list', id, file] = argv
		const shared = !!flag('shared')
		const kpath = (k) => cpath(`/kits${k ? `/${encodeURIComponent(k)}` : ''}${shared ? '?shared=1' : ''}`)
		const usage = 'usage: kit [list] | show ID | use ID [--key K] [--at X,Y] [--w W] [--tone T] [--fields JSON] [--set NAME=VALUE ...] | put ID FILE|- [--shared] | remove ID [--shared] | reload | bake ID [--keys a,b] [--title T] [--key K] [--keep] [--shared]'
		if (sub === 'list') print((await call(kpath())).kits.map(({ id, source, kit, problem }) => ({ id, source, ...(kit && { title: kit.title, description: kit.description, fields: Object.keys(kit.fields ?? {}), tones: Object.keys(kit.tones ?? {}) }), ...(problem && { problem }) })))
		else if (sub === 'show') print(await call(kpath(id ?? die(usage))))
		else if (sub === 'reload') print(await call(kpath(), { method: 'POST' }))
		else if (sub === 'remove') print(await call(kpath(id ?? die(usage)), { method: 'DELETE' }))
		else if (sub === 'bake') {
			// Shapes someone drew (app/bake.js reads them, lib/kits.mjs bakes them) become a kit, and then one shape made from it.
			if (!id) die(usage)
			const keys = flag('keys'), title = flag('title'), keyFlag = flag('key'), keep = !!flag('keep')
			for (const [k, v] of [['keys', keys], ['title', title], ['key', keyFlag]]) if (v === true) die(`--${k} needs a value`)
			const baked = await exec(`return toucan.kitTools.bake(${JSON.stringify({ id, ...(typeof title === 'string' && { title }), ...(typeof keys === 'string' && { keys: keys.split(',') }) })})`, undefined, `kit bake ${id}`, `baking ${id}`)
			if (baked.error) die(baked.error)
			const saved = await call(kpath(id), { method: 'PUT', body: JSON.stringify(baked.kit) })
			const key = typeof keyFlag === 'string' ? keyFlag : `${id}:${Date.now().toString(36)}`
			const node = { key, kit: { id, tone: 'default', fields: baked.values }, box: baked.box }
			const placed = await exec(`await toucan.kitTools.load()
${keep ? '' : `editor.deleteShapes(${JSON.stringify(baked.ids)}).markHistoryStoppingPoint?.()
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`}
return await toucan.applyGraph(${JSON.stringify({ tg: 1, nodes: [node], edges: [] })}, { move: true })`, undefined, `kit bake ${id}`, keep ? `adding a ${id}` : `swapping the drawing for a ${id}`)
			print({ id, file: saved.file, fields: baked.values, ...(baked.skipped.length && { skipped: baked.skipped }), replaced: keep ? [] : baked.keys, shape: key, placed })
		}
		else if (sub === 'put') {
			if (!id || !file) die(usage)
			const kit = readJson(file)
			print(await call(kpath(id), { method: 'PUT', body: JSON.stringify(kit) }))
		} else if (sub === 'use') {
			if (!id) die(usage)
			const { kit } = await call(kpath(id))
			let fields = {}
			const given = flag('fields')
			if (typeof given === 'string') {
				try {
					fields = JSON.parse(given)
				} catch (e) {
					die(`--fields: ${e.message}`)
				}
			}
			// --set may come more than once: title=Orders, tiles=a|b|c (a list field splits on |).
			for (let i = 0; i < argv.length; i++) {
				if (argv[i] !== '--set') continue
				const pair = argv[i + 1] ?? die('--set NAME=VALUE')
				const eq = pair.indexOf('=')
				if (eq < 1) die(`--set ${pair}: NAME=VALUE`)
				const name = pair.slice(0, eq), value = pair.slice(eq + 1)
				if (!kit.fields?.[name]) die(`--set ${name}: ${id} has fields ${Object.keys(kit.fields ?? {}).join(', ')}`)
				fields[name] = kit.fields[name].kind === 'list' ? value.split('|') : value
			}
			const at = flag('at'), w = flag('w'), tone = flag('tone'), keyFlag = flag('key')
			let box
			if (typeof at === 'string') {
				const [x, y] = at.split(',').map(Number)
				if (!Number.isFinite(x) || !Number.isFinite(y)) die('--at X,Y')
				box = { x, y }
			} else box = await exec('const g = toucan.graph(); const bs = [...g.nodes, ...g.groups].map((n) => n.box).filter(Boolean); return bs.length ? { x: Math.max(...bs.map((b) => b.x + b.w)) + 80, y: Math.min(...bs.map((b) => b.y)) } : { x: 0, y: 0 }', undefined, undefined, 'finding room')
			if (tone !== undefined && (typeof tone !== 'string' || !(tone in (kit.tones ?? { default: 1 })))) die(`--tone: one of ${Object.keys(kit.tones ?? {}).join(', ') || 'default'}`)
			const key = typeof keyFlag === 'string' ? keyFlag : `${id}:${Date.now().toString(36)}`
			const node = { key, kit: { id, tone: typeof tone === 'string' ? tone : 'default', fields }, box: { x: Math.round(box.x), y: Math.round(box.y), w: Number(w) || kit.w || 300, h: kit.h ?? 60 } }
			print(await exec(`return await toucan.applyGraph(${JSON.stringify({ tg: 1, nodes: [node], edges: [] })}, { move: true })`, undefined, `kit use ${id}`, `adding a ${kit.title ?? id}`))
		} else die(usage)
		break
	}
	case 'add': {
		// A block or a starter onto --canvas, beside what's there. Its content is an example to edit, not a placeholder.
		const [id] = positional()
		if (!id) die('usage: add TEMPLATE   (see `toucan templates`)')
		const r = await call(cpath('/add'), { method: 'POST', body: JSON.stringify({ template: id, agent }) })
		if (!r.ok) die(r.error)
		print(r)
		break
	}
	case 'files':
		print(await call(cpath('/files')))
		break
	case 'review': {
		const producer = flag('producer'), title = flag('title'), previous = flag('previous'), caption = flag('caption')
		const replacement = flag('replacement'), mutation = flag('mutation')
		const apply = !!flag('apply'), move = !!flag('move')
		const [sub, id, value, extra] = positional()
		const post = (data) => call(cpath('/review'), {
			method: 'POST',
			body: JSON.stringify({ protocol: 'toucan.review/1', mutation: mutation ?? crypto.randomUUID(), ...data }),
		})
		if (!sub) print(await call(cpath('/review')))
		else if (sub === 'matrix') {
			if (!id) print(await call(cpath('/review/matrix')))
			else if (id === 'put' && value && !extra) {
				let manifest
				try { manifest = parseMatrixManifest(readJson(value), { canvas }) }
				catch (e) { die(e.message) }
				const saved = await call(cpath('/review/matrix'), { method: 'PUT', body: JSON.stringify(manifest) })
				if (apply) {
					const tg = buildMatrixGraph(saved.current, { canvas, previous: saved.history?.at(-1) })
					const applied = await exec(`return await toucan.applyGraph(${JSON.stringify(tg)}, ${JSON.stringify({ move })})`, 120000, 'review matrix', 'updating the review matrix')
					print({ ...saved, applied })
				} else print(saved)
			} else if (id === 'graph' && !extra) {
				try {
					if (value) {
						const prev = typeof previous === 'string' ? readJson(previous) : undefined
						print(buildMatrixGraph(readJson(value), { canvas, previous: prev }))
					} else {
						const stored = await call(cpath('/review/matrix'))
						if (!stored.current) die('no review matrix stored for this canvas')
						const prev = typeof previous === 'string' ? readJson(previous) : stored.history?.at(-1)
						print(buildMatrixGraph(stored.current, { canvas, previous: prev }))
					}
				} catch (e) { die(e.message) }
			} else if (id === 'diff' && value && extra) {
				try { print(diffMatrixManifests(readJson(value), readJson(extra), { canvas })) }
				catch (e) { die(e.message) }
			} else die('usage: review matrix | review matrix put FILE|- [--apply] [--move] | review matrix graph [FILE|-] [--previous FILE] | review matrix diff BEFORE AFTER')
		}
		else if (sub === 'inbox' && id && !value) print(await call(cpath(`/review?producer=${encodeURIComponent(id)}`)))
		else if (sub === 'post' && id && value && !extra && typeof producer === 'string' && typeof title === 'string') {
			let imageBuf
			try {
				if (statSync(value).size > (5 << 20)) die('screenshot exceeds 5 MiB')
				imageBuf = readFileSync(value)
			} catch (e) {
				if (e.code === 'ENOENT') die(`file not found: ${value}`)
				die(`could not read ${value}: ${e.message}`)
			}
			print(await post({ op: 'post', artifact: id, image: imageBuf.toString('base64'), producer, title, previous: previous ?? null, caption }))
		} else if (sub === 'reply' && id && value && !extra && typeof producer === 'string') {
			print(await post({ op: 'reply', note: id, text: value, producer, replacement }))
		} else if (sub === 'image' && id && value && !extra) {
			const response = await fetch((server ?? cfg.url) + cpath(`/review/${encodeURIComponent(id)}/image`), { headers: { authorization: `Bearer ${cfg.token}` } })
			if (!response.ok) die(`could not download revision (${response.status})`)
			writeFileSync(value, Buffer.from(await response.arrayBuffer()), { flag: 'wx' })
			print(value)
		} else die('usage: review | inbox PRODUCER | post KEY IMAGE --producer ID --title T [--previous REV] [--caption T] [--mutation ID] | image REV OUT | reply NOTE TEXT --producer ID [--replacement REV] [--mutation ID] | matrix ...')
		break
	}
	case 'threads': {
		const inputFlag = argv.indexOf('--needs-input')
		const needsInput = inputFlag !== -1
		if (needsInput) argv.splice(inputFlag, 1)
		const startFlag = argv.indexOf('--no-start')
		if (startFlag !== -1) argv.splice(startFlag, 1)
		const all = !!flag('all'), on = flag('on'), region = flag('region'), reply = flag('reply'), as = flag('as'), ask = flag('ask'), forAgent = flag('for')
		// An agent speaks under its own name (--agent, TOUCAN_AGENT), so people and other agents can tell who said what.
		const author = typeof as === 'string' ? { kind: 'person', name: as } : { kind: 'agent', ...(typeof agent === 'string' && { name: agent }) }
		const to = flag('to')
		const [, sub, ...args] = argv
		if (needsInput && (sub !== 'reply' || as || ask)) die('--needs-input marks an agent reply that requires a person to respond')
		const post = (path, body) => call(cpath(`/threads${path}`), { method: 'POST', body: JSON.stringify({ author, ...body }) })
		if (!sub) print((await call(cpath(`/threads${all ? '?all' : ''}`))).threads)
		else if (sub === 'show' && args[0]) print(await call(cpath(`/threads/${args[0]}`)))
		else if (sub === 'new' && args.length && (on || region)) {
			const [x, y, w, h] = String(region).split(',').map(Number)
			print(await post('', { text: args.join(' '), anchor: on ? { shapes: String(on).split(',') } : { region: { x, y, w, h } }, ask: ask ? 'agent' : undefined, ...(typeof forAgent === 'string' && { agent: forAgent }), ...(typeof to === 'string' && { dispatch: splitTarget(to) }) }))
		} else if (sub === 'reply' && args[1]) print(await post(`/${args[0]}/messages`, { text: args.slice(1).join(' '), ask: ask ? 'agent' : undefined, ...(needsInput && { needsInput }) }))
		else if (sub === 'close' && args[0]) print(await post(`/${args[0]}/close`, { text: typeof reply === 'string' ? reply : undefined }))
		else if (sub === 'reopen' && args[0]) print(await post(`/${args[0]}/reopen`))
		else if (sub === 'stop' && args[0]) print(await post(`/${args[0]}/stop`))
		else if (sub === 'ask' && args[0]) print(await post(`/${args[0]}/route`, { ask: flag('chat') ? 'chat' : 'agent' }))
		else if (sub === 'dispatch' && args[0] && args[1] && args[2]) print(await post(`/${args[0]}/dispatch`, { connector: args[1], target: args[2], ask: ask ? 'agent' : undefined }))
		else if (sub === 'agent' && args[0] && args[1]) print(await post(`/${args[0]}/agent`, { agent: args[1] === 'none' ? '' : args[1] }))
		else if (sub === 'adopt-notes') print(await post('/adopt-notes', { start: startFlag === -1 }))
		else die('usage: threads [--all] | show N | new TEXT --on KEY,KEY | --region X,Y,W,H [--ask] [--for SOURCE/ID | --to CONNECTOR:TARGET] | reply N TEXT [--ask | --needs-input] | ask N [--chat] | stop N | agent N SOURCE/ID|none | dispatch N CONNECTOR TARGET [--ask] | close N [--reply T] | reopen N | adopt-notes [--no-start]')
		break
	}
	case 'routine': {
		const title = flag('title'), description = flag('description'), engines = flag('engines'), args = flag('args')
		const kind = flag('kind'), when = flag('when'), takes = flag('takes'), since = flag('since'), min = flag('min'), engineFilter = flag('engine')
		const [, sub, name, file] = argv
		const query = (o) => Object.entries(o).filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
		if (sub === 'list' || !sub) {
			// Grouped by kind, with when to use each: what an agent needs to pick one.
			const { kinds, routines: list } = await call(`/api/routines?${query({ kind, engine: engineFilter })}`)
			print(kinds.flatMap((k) => {
				const mine = list.filter((r) => r.kind === k.id)
				return mine.length ? [{ kind: k.id, about: k.about, routines: mine.map(({ name, title, when, args: a, engines: e, source }) => ({ name, title, when, ...(a && { args: a }), engines: e, ...(source === 'banked' && { banked: true }) })) }] : []
			}))
		} else if (sub === 'learn') {
			// Past work, so suggestions don't wait for new work to pile up: the chat agent's Codex sessions.
			const codex = flag('codex')
			if (!codex) die('usage: routine learn --codex [DIR] [--since 30d]   (DIR: Codex sessions, default ~/.codex/sessions)')
			const { readCodex } = await import('../lib/learn-codex.mjs')
			const { sinceMs } = await import('../server/worklog.mjs')
			const entries = readCodex(typeof codex === 'string' ? codex : undefined, { since: sinceMs(typeof since === 'string' ? since : undefined) })
			const { added } = await call('/api/routines/learn', { method: 'POST', body: JSON.stringify({ entries }) })
			print({ found: entries.length, added, canvases: [...new Set(entries.map((e) => e.canvas))].length })
			console.error('toucan: `toucan routine suggest` now includes this work')
		} else if (sub === 'suggest') print(await call(`/api/routines/suggestions?${query({ since, min })}`))
		else if (sub === 'stats') print(await call(`/api/routines/stats?${query({ since })}`))
		else if (sub === 'show' && name) print((await call(`/api/routines/${name}`)).code)
		else if (sub === 'run' && name) {
			const r = await call(cpath(`/routines/${name}/run`), { method: 'POST', body: JSON.stringify({ args: typeof args === 'string' ? parseJson(args, '--args') : undefined, agent }) })
			if (!r.ok) die(r.error)
			print(r.result ?? 'done')
		} else if (sub === 'save' && name && file) {
			const code = readText(file)
			const str = (v) => (typeof v === 'string' ? v : undefined)
			print(await call(`/api/routines/${name}`, { method: 'PUT', body: JSON.stringify({ code, title, description, engines: typeof engines === 'string' ? engines.split(/[,\s]+/) : undefined, kind: str(kind), when: str(when), args: str(takes) }) }))
		} else if (sub === 'rm' && name) print(await call(`/api/routines/${name}`, { method: 'DELETE' }))
		else die('usage: routine list [--kind K] [--engine E] | show NAME | run NAME [--args JSON] | save NAME FILE [--title T] [--description D] [--engines E] [--kind K] [--when TEXT] [--takes TEXT] | suggest [--since 30d] [--min N] | stats [--since 30d] | rm NAME')
		break
	}
	case 'guide': {
		const topics = {
			index: 'AGENTS.md',
			cli: 'docs/agents/cli.md',
			editing: 'docs/agents/editing.md',
			collaboration: 'docs/agents/collaboration.md',
			plans: 'docs/agents/plans.md',
			extensions: 'docs/agents/extensions.md',
		}
		const [topic] = rest
		if (rest.length > 1 || (topic !== undefined && !Object.hasOwn(topics, topic))) die(`usage: guide [${Object.keys(topics).join('|')}]`)
		const files = topic === undefined ? Object.values(topics) : [topics[topic]]
		print(files.map((file) => readFileSync(join(ROOT, file), 'utf8').trimEnd()).join('\n\n'))
		break
	}
	case 'mcp':
		(await import('../lib/mcp.mjs')).serve()
		break
	case 'status': {
		const p = await control.probe(server)
		const c = control.readCfg()
		if (p.state === 'up') print({ running: true, url: p.url, version: p.health.version ?? null, pid: p.health.pid ?? null, startedByToucan: !!p.health.managed, data: p.health.data ?? c.data ?? null, headless: p.health.headless ?? null })
		else print({ running: false, state: p.state, url: p.url })
		break
	}
	case 'start': {
		const opts = {}
		const port = flag('port'), host = flag('host'), data = flag('data')
		if (typeof port === 'string') opts.port = Number(port)
		if (typeof host === 'string') opts.host = host
		if (typeof data === 'string') opts.data = resolve(data)
		const pluginPath = flag('plugin-path')
		if (typeof pluginPath === 'string') opts.pluginPath = pluginPath
		if (flag('no-headless')) opts.headless = false
		else if (flag('headless')) opts.headless = true
		const takeOver = !!flag('take-over')
		try {
			const r = await control.start(opts, { takeOver })
			print(r.already ? `already running at ${r.url}${r.pending ? '. `toucan restart` applies the new options' : ''}` : `running at ${r.url}, canvases in ${r.health.data}. Log: ${control.LOG}`)
		} catch (e) {
			die(e.message)
		}
		break
	}
	case 'stop': {
		const r = await control.stop()
		print(r.stopped ? 'stopped' : r.why)
		if (!r.stopped && r.why !== 'not running') process.exitCode = 1
		break
	}
	case 'restart': {
		const r = await control.stop()
		if (!r.stopped && r.why !== 'not running') die(r.why)
		try {
			const s = await control.start()
			print(`running at ${s.url}, canvases in ${s.health.data}`)
		} catch (e) {
			die(e.message)
		}
		break
	}
	case 'doctor': {
		const { doctor, printChecks } = await import('../lib/onboard.mjs')
		const checks = await doctor()
		if (flag('json')) print(checks)
		else printChecks(checks)
		if (checks.some((c) => !c.ok && !c.optional)) process.exitCode = 1
		break
	}
	case 'setup': {
		if (server) die('setup is for a server on this machine, and TOUCAN_URL or --server names another. To connect agents to that one: toucan agents install')
		const { setup } = await import('../lib/onboard.mjs')
		const opts = { data: flag('data'), browser: !!flag('browser'), agents: !flag('no-agents'), open: !flag('no-open') }
		await setup(opts).catch((e) => die(e.message))
		break
	}
	case 'agents': {
		const agents = await import('../lib/agents.mjs')
		const mcp = !!flag('mcp'), force = !!flag('force')
		const [, sub, ...ids] = argv
		try {
			if (!sub) print(agents.status())
			else if (sub === 'install') {
				const rows = agents.install({ ids, mcp, force })
				if (!rows.length) print('no agents found here. Name one: toucan agents install claude|codex|gemini|pi|cursor|opencode|claude-desktop')
				for (const r of rows) {
					console.log(`${r.name}: ${r.did.join(', ') || 'nothing done'}`)
					for (const p of r.problems) console.error(`  ${p}`)
				}
				if (rows.some((r) => r.problems.length)) process.exitCode = 1
			} else if (sub === 'remove') {
				const rows = agents.remove({ ids })
				print(rows.length ? rows.map((r) => `${r.name}: removed ${r.did.join(', ')}`).join('\n') : 'nothing to remove')
			} else die('usage: agents [install [ID...] [--mcp] [--force] | remove [ID...]]')
		} catch (e) {
			die(e.message)
		}
		break
	}
	case 'update': {
		const { update } = await import('../lib/onboard.mjs')
		await update().catch((e) => die(e.message))
		break
	}
	case 'version':
	case '--version':
	case '-v':
		print(control.VERSION)
		break
	case 'help':
	case '--help':
	case '-h':
		printCommandHelp(cmd === 'help' ? rest[0] : undefined)
		break
	default:
		printCommandHelp()
		if (cmd && !LOCAL.includes(cmd)) die(`unknown command ${cmd} (no toucan-${cmd} on PATH)`)
}
