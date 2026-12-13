// `toucan mcp`: the CLI as a Model Context Protocol server on stdio, for agents that can't run the CLI themselves.
// Each tool runs bin/toucan.mjs, so there's still one path to a canvas and this file adds no behaviour of its own.
//
// It speaks both eras of the protocol: per-request metadata and server/discover (2026-07-28), and the initialize
// handshake of earlier revisions, which a client chooses by how it opens.

import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { connect } from './client.mjs'
import { ensure, ROOT, VERSION } from './control.mjs'
import { findProject } from './projects.mjs'

const MODERN = ['2026-07-28']
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const SERVER = { name: 'toucan', title: 'toucan', version: VERSION }

// MCP Apps (io.modelcontextprotocol/ui): in a host that shows them, such as Claude, toucan_open and toucan_draw show the canvas
// in the conversation, and it keeps up as people and agents change it. The view (lib/mcp-app.html) needs no network: it asks
// for pictures through toucan_canvas_picture, which the host passes on to this server. Other clients see the same tools,
// answering in text, and not that one.
const UI = 'io.modelcontextprotocol/ui'
const VIEW = 'ui://toucan/canvas.html'
const VIEW_MIME = 'text/html;profile=mcp-app'
const shows = { ui: { resourceUri: VIEW }, 'ui/resourceUri': VIEW }
const VIEW_RESOURCE = { uri: VIEW, name: 'toucan canvas', title: 'toucan canvas', description: 'The canvas, live, in the conversation.', mimeType: VIEW_MIME, _meta: { ui: { prefersBorder: true } } }
const INSTRUCTIONS = `toucan is a canvas in a browser that a person edits by hand while you edit it through these tools. A person may be looking at it right now: inspect before you change, keep edits small and keyed, and never wipe their work. Call toucan_guide with topic "index" before your first edit, then read the relevant topic if needed. Start with toucan_project_canvas (a canvas for the project you're working in), then toucan_open so the person can watch: where the conversation shows apps, that puts the live canvas in it. With no canvas argument, tools use the project's canvas. A result may end with a <canvas_activity> block: what people changed, selected or commented on since your last call. Keep their edits and adjust to it.`

// This server usually runs outside the agent's sandbox, so its tools mustn't hand over what the sandbox withholds:
// other programs, or files by path. So toucan_cli runs these commands only, each taking anything from a file through
// stdin, and nothing that manages this install. What needs a file has its own tool here, which takes text.
const CLI_ALLOWED = ['canvases', 'summary', 'script', 'new', 'meta', 'notes', 'selection', 'proposals', 'log', 'versions', 'routine', 'threads', 'files', 'templates', 'status', 'plan', 'sources', 'plugins', 'reflexes', 'review', 'rendition', 'diagram', 'kit']
const NAME = /^[a-z0-9][a-z0-9-_]{0,63}$/i

/** The arguments for toucan_cli, or an error saying why not. */
function checkCli(args) {
	if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) throw new Error('args must be a list of strings')
	let rest = args
	if (rest[0] === '--canvas') {
		checkCanvas(rest[1])
		rest = rest.slice(2)
	}
	// (`plan view … --from DATE` is a day on a gantt's axis, not a file.)
	const fileFlags = rest[0] === 'plan' ? /^--(canvas|server|copy)\b/ : /^--(canvas|server|from|plan)\b/
	if (rest.includes('--canvas') || rest.includes('--server') || rest.some((a) => fileFlags.test(a))) throw new Error('toucan_cli takes --canvas first and only once, talks to the local server only, and new --from, new --plan and plan bind --copy are not available here')
	if (!CLI_ALLOWED.includes(rest[0])) throw new Error(`toucan_cli can't run "${rest[0]}". Allowed: ${CLI_ALLOWED.join(', ')}`)
	const [cmd, sub, , file] = rest
	if (cmd === 'proposals' && rest.includes('--writeback')) throw new Error('Run repository writeback from a terminal inside the chosen Git project.')
	if (cmd === 'plan' && sub === 'view' && rest[2] === 'put' && file !== '-') throw new Error('plan view put here takes its spec through stdin: use - for the file')
	if (cmd === 'plan' && sub === 'bind' && rest[2] === 'file' && !/^(files|project(-\d+)?)\//.test(file ?? '')) throw new Error('plan bind file here takes a reference, files/PATH or project/PATH, not a path on disk')
	if (cmd === 'kit' && sub === 'put' && rest[3] !== '-') throw new Error('kit put here takes the kit through stdin: use - for the file')
	if (cmd === 'diagram' && sub === 'draw' && rest[2] !== '-') throw new Error('diagram draw here takes its spec through stdin: use - for the file, with --name')
	if (((cmd === 'script' && sub === 'put') || (cmd === 'routine' && sub === 'save')) && file !== '-') throw new Error(`${cmd} ${sub} here takes its code through stdin: use - for the file`)
	// A reflex's code is given inline here: the CLI would read a file of that name, and this server reads no files for anyone.
	if (cmd === 'reflexes' && rest.some((a, i) => ['--when', '--do', '--stage'].includes(rest[i - 1]) && a !== '-' && existsSync(a))) throw new Error('reflexes here takes its code inline (or - for stdin), not a file')
	return args
}

function checkCanvas(name) {
	if (typeof name !== 'string' || !NAME.test(name)) throw new Error(`"${name}" isn't a canvas name`)
	return name
}

const canvas = { canvas: { type: 'string', description: "Canvas name. Leave out to use the project's canvas." } }
const object = (properties, required) => ({ type: 'object', properties, ...(required && { required }) })

const TOOLS = [
	{
		name: 'toucan_guide',
		description: 'Read the canvas editing rules and topic list, a specific topic, or the full guide.',
		inputSchema: object({ topic: { type: 'string', description: 'Use index, cli, editing, collaboration, plans, or extensions. Omit for the full guide.' } }),
		readOnly: true,
		argv: (a) => {
			if (a.topic === undefined) return ['guide']
			if (typeof a.topic !== 'string' || !/^[a-z]+$/.test(a.topic)) throw new Error('Expected a guide topic name')
			return ['guide', a.topic]
		},
	},
	{
		name: 'toucan_project_canvas',
		description: "Find or make the canvas for a project. Safe to call again: it returns the same canvas. Later calls from this project use it by default.",
		inputSchema: object({
			project_dir: { type: 'string', description: 'The project directory. Leave out to use the directory this server was started in.' },
			name: { type: 'string', description: "Canvas name. Default: from the project's directory name." },
			title: { type: 'string' },
			template: { type: 'string', description: 'A template ID from toucan_templates to start from.' },
			engine: { type: 'string', enum: ['tldraw', 'excalidraw'] },
		}),
		argv: (a) => ['init', ...(a.name ? [checkCanvas(a.name)] : []), ...opt('--title', a.title), ...opt('--template', a.template), ...opt('--engine', a.engine)],
		cwd: (a) => a.project_dir,
	},
	{
		name: 'toucan_open',
		description: "Open a canvas in the person's browser so they can watch and edit. Returns its link. Where the conversation can show apps, the canvas also appears in it, and keeps up with changes.",
		inputSchema: object({ ...canvas }),
		meta: shows,
		argv: (a) => ['open', ...(a.canvas ? [checkCanvas(a.canvas)] : [])],
	},
	{
		name: 'toucan_canvases',
		description: 'List every canvas: title, description, shape count, open tabs.',
		inputSchema: object({}),
		readOnly: true,
		argv: () => ['canvases'],
	},
	{
		name: 'toucan_summary',
		description: 'JSON of the shapes on a canvas: key, type, bounds, text, arrow ends, plus what people have selected. Look before you change.',
		inputSchema: object({ ...canvas, within: { type: 'string', description: 'Only what is inside this frame key.' } }),
		readOnly: true,
		argv: (a) => [...on(a), 'summary', ...opt('--within', a.within)],
	},
	{
		name: 'toucan_spatial_context',
		description: 'Compact spatial context for an agent: simplified JSON of shapes in the current viewport, an 8-direction cluster map of off-viewport shapes, token-budget metrics, and an optional fast SVG viewport picture.',
		inputSchema: object({
			...canvas,
			viewport: {
				type: 'object',
				description: 'Viewport rectangle in canvas coordinates ({ x, y, w, h }). Omit to cover the whole canvas.',
				properties: {
					x: { type: 'number' },
					y: { type: 'number' },
					w: { type: 'number' },
					h: { type: 'number' },
				},
				required: ['x', 'y', 'w', 'h'],
			},
			maxInViewport: { type: 'integer', description: 'Maximum number of in-viewport shapes to return in full detail.' },
			clusterRadius: { type: 'number', description: 'Spatial proximity radius for clustering ungrouped off-viewport shapes.' },
			margin: { type: 'number', description: 'Optional margin around the viewport when partitioning shapes.' },
			includePicture: { type: 'boolean', description: 'Include a fast server-side SVG picture of the viewport.' },
		}),
		readOnly: true,
		spatialContext: true,
	},
	{
		name: 'toucan_describe',
		description: 'What the diagram on a canvas says, in plain words: its frames and what each holds, the states of its parts, and every arrow with its label. Use it to check a diagram against what was asked.',
		inputSchema: object({ ...canvas }),
		readOnly: true,
		argv: (a) => [...on(a), 'describe'],
	},
	{
		name: 'toucan_screenshot',
		description: 'A picture of the canvas. Defaults to a PNG raster image; pass format: "svg" for a fast vector preview without rasterizing.',
		inputSchema: object({
			...canvas,
			keys: { type: 'array', items: { type: 'string' }, description: 'Only these shapes.' },
			format: { type: 'string', enum: ['png', 'svg'], description: 'Default: png. Use svg for a fast vector preview.' },
		}),
		readOnly: true,
		image: true,
	},
	{
		name: 'toucan_show',
		description: 'Open something for the person to read beside the canvas, in its References panel: a file you wrote for the canvas (files/NAME), one in the project (project/PATH), a path inside either, or a web page (https://…). Use it after writing research or notes, or to show a source.',
		inputSchema: object({ ...canvas, ref: { type: 'string', description: 'files/…, project/…, a path, or https://…' } }, ['ref']),
		argv: (a) => [...on(a), 'show', a.ref],
	},
	{
		name: 'toucan_draw',
		description: 'Lay out a diagram described as data beside what is on the canvas. Prefer this to placing boxes by hand. The usual form is {"kind":"flow","direction":"RIGHT","nodes":[{"id":"a","text":"Short name","detail":"Shown on click"}],"edges":[{"from":"a","to":"b","label":"optional"}]}. Other kinds (tree, mindmap, lanes, grid, board, quadrant, timeline, gantt, sequence, fishbone, funnel, stack, cycle, map) have their own fields: see toucan_templates.',
		inputSchema: object({ ...canvas, spec: { type: 'object', description: 'The diagram, in the same form as a template.' }, update: { type: 'boolean', description: 'This is a new version of an earlier drawing.' }, move: { type: 'boolean', description: 'With update, also reposition its boxes.' }, prefix: { type: 'string', description: 'Prefix for every key, so two drawings of one kind never clash.' }, frame: { type: 'string', description: 'Key of a frame to wrap the drawing in.' }, title: { type: 'string', description: "The frame's title." }, label: { type: 'string', description: "Names the edit in the canvas's history." } }, ['spec']),
		meta: shows,
		argv: (a) => [...on(a), 'draw', '-', ...bool('--update', a.update), ...bool('--move', a.move), ...opt('--prefix', a.prefix), ...opt('--frame', a.frame), ...opt('--title', a.title), ...opt('--label', a.label)],
		stdin: (a) => JSON.stringify(a.spec),
	},
	{
		name: 'toucan_import',
		description: 'Merge a graph into the canvas by key. A small Mermaid flowchart is a good way to add or relabel. Existing shapes keep their place; nothing is deleted without prune.',
		inputSchema: object({ ...canvas, content: { type: 'string', description: 'The graph, as text.' }, format: { type: 'string', enum: ['mermaid', 'jsoncanvas', 'excalidraw', 'tg'], description: 'Default: mermaid.' }, propose: { type: 'boolean', description: 'What it adds arrives dashed, for the person to accept or reject. Use this for opinions and broad changes.' }, move: { type: 'boolean' }, prune: { type: 'boolean', description: "Delete what isn't in the graph." }, label: { type: 'string' } }, ['content']),
		argv: (a) => [...on(a), 'import', '-', '--format', a.format ?? 'mermaid', ...bool('--propose', a.propose), ...bool('--move', a.move), ...bool('--prune', a.prune), ...opt('--label', a.label)],
		stdin: (a) => a.content,
	},
	{
		name: 'toucan_exec',
		description: "Run JavaScript in the live editor, with `editor`, `tl` and `toucan` (helpers such as toucan.node, toucan.edge, toucan.frame) in scope; `return` a JSON value. One call is one undo step for the person, so make one call per idea.",
		inputSchema: object({ ...canvas, code: { type: 'string' }, label: { type: 'string', description: "Names the edit in the canvas's history." } }, ['code']),
		argv: (a) => [...on(a), 'exec', '-', ...opt('--label', a.label)],
		stdin: (a) => a.code,
	},
	{
		name: 'toucan_graph',
		description: 'Export the canvas as text.',
		inputSchema: object({ ...canvas, format: { type: 'string', enum: ['tg', 'mermaid', 'jsoncanvas', 'dot', 'excalidraw'], description: 'Default: mermaid.' } }),
		readOnly: true,
		argv: (a) => [...on(a), 'graph', '--format', a.format ?? 'mermaid'],
	},
	{
		name: 'toucan_routines',
		description: "The routines you can run instead of writing the code yourself, grouped by kind (tidy, arrows, layout, style, content, check), each with when to use it. Check here before doing a chore by hand. With suggest: true, the chores agents keep doing by hand that are worth banking.",
		inputSchema: object({ kind: { type: 'string', description: 'Only this kind.' }, suggest: { type: 'boolean', description: 'Habits worth banking, from the work log.' } }),
		readOnly: true,
		argv: (a) => ['routine', ...(a.suggest ? ['suggest'] : ['list', ...(a.kind ? ['--kind', String(a.kind)] : [])])],
	},
	{
		name: 'toucan_run_routine',
		description: 'Run a banked routine on the canvas: one undo step, shown to people as yours.',
		inputSchema: object({ ...canvas, name: { type: 'string', description: 'The routine, from toucan_routines.' }, args: { type: 'object', description: "The routine's arguments, if it takes any." } }, ['name']),
		argv: (a) => [...on(a), 'routine', 'run', checkCanvas(a.name), ...(a.args ? ['--args', JSON.stringify(a.args)] : [])],
	},
	{
		name: 'toucan_templates',
		description: 'The diagrams toucan knows how to lay out, or one of them in full to copy the form of.',
		inputSchema: object({ id: { type: 'string', description: 'Show this template.' } }),
		readOnly: true,
		argv: (a) => ['templates', ...(a.id ? ['show', checkCanvas(a.id)] : [])],
	},
	{
		name: 'toucan_canvas_picture',
		description: 'For the canvas view in the conversation: the canvas as an SVG, with its title and shape count, or same: true if it has not changed since `since`.',
		inputSchema: object({
			...canvas,
			since: { type: 'string', description: 'The `updated` of the last picture.' },
			format: { type: 'string', enum: ['svg', 'png'], description: 'Default: svg. Pass png to fall back to a raster PNG screenshot.' },
			fast: { type: 'boolean', description: 'Prefer the instant server-side SVG preview without invoking a browser tab.' },
		}),
		readOnly: true,
		app: true,
		meta: { ui: { visibility: ['app'] } },
	},
	{
		name: 'toucan_cli',
		description: `Any other toucan command, as command-line arguments: what people selected (selection), sticky notes (notes), comment threads (threads), screenshot review (review), proposals, version history (versions), routines (routine), reflexes (what the canvas does by itself, and what it asks about), canvas scripts (script), renditions (named pictures of part of a canvas that documents include: rendition set|publish|list|remove), meta, new, files. For example ["--canvas","x","threads","reply","3","done"]. Code for script put or routine save goes through stdin, with - as the file. Allowed commands: ${CLI_ALLOWED.join(', ')}.`,
		inputSchema: object({ args: { type: 'array', items: { type: 'string' } }, stdin: { type: 'string', description: 'Standard input, for commands reading a file named -.' } }, ['args']),
		argv: (a) => checkCli(a.args),
		stdin: (a) => a.stdin,
	},
]

function opt(flag, value) {
	return typeof value === 'string' && value ? [flag, value] : []
}
function bool(flag, value) {
	return value ? [flag] : []
}
function on(a) {
	return a.canvas ? ['--canvas', checkCanvas(a.canvas)] : []
}

function cli(argv, { stdin, cwd } = {}) {
	return new Promise((resolve) => {
		const child = execFile(process.execPath, [join(ROOT, 'bin/toucan.mjs'), ...argv], { cwd, maxBuffer: 256 << 20, timeout: 180000, env: { ...process.env, TOUCAN_VIA_MCP: '1' } }, (err, stdout, stderr) => {
			// What people did on the canvas since this agent's last call comes on stderr (bin/toucan.mjs): keep it with the answer.
			const activity = String(stderr ?? '').match(/<canvas_activity[\s\S]*?<\/canvas_activity>/g)?.join('\n\n') ?? ''
			resolve(err ? { error: (stderr || err.message).replace(/^toucan: /, '').trim() } : { out: stdout.trim(), activity })
		})
		child.stdin.on('error', () => {})
		child.stdin.end(stdin ?? '')
	})
}

async function screenshotPng(a, deps) {
	const runCli = deps?.cli ?? cli
	const target = on(a)
	const dir = mkdtempSync(join(tmpdir(), 'toucan-mcp-'))
	try {
		const file = join(dir, 'canvas.png')
		const r = await runCli([...target, 'screenshot', file, ...(a.keys?.length ? ['--keys', a.keys.join(',')] : [])])
		if (r.error) return { content: [{ type: 'text', text: r.error }], isError: true }
		const data = r.pngBase64 ?? readFileSync(file).toString('base64')
		return { content: [{ type: 'image', mimeType: 'image/png', data }, ...(r.activity ? [{ type: 'text', text: r.activity }] : [])] }
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

async function callTool(name, a, deps) {
	a = a && typeof a === 'object' ? a : {}
	const tool = TOOLS.find((t) => t.name === name)
	if (!tool) throw Object.assign(new Error(`no tool ${name}`), { code: -32602 })
	const fail = (text) => ({ content: [{ type: 'text', text }], isError: true })
	if (tool.app) {
		try {
			if (a.format === 'png') return await screenshotPng(a, deps)
			return await picture(a, deps)
		} catch (e) {
			return fail(e.message)
		}
	}
	if (tool.image) {
		try {
			if (a.format === 'svg') return await picture({ ...a, fast: a.fast ?? true, includeSvgText: true }, deps)
			return await screenshotPng(a, deps)
		} catch (e) {
			return fail(e.message)
		}
	}
	if (tool.spatialContext) {
		try {
			return await spatialContext(a, deps)
		} catch (e) {
			return fail(e.message)
		}
	}
	let argv
	try {
		argv = tool.argv(a)
	} catch (e) {
		return fail(e.message)
	}
	const runCli = deps?.cli ?? cli
	const r = await runCli(argv, { stdin: tool.stdin?.(a), cwd: tool.cwd?.(a) })
	return r.error ? fail(r.error) : { content: [{ type: 'text', text: [r.out, r.activity].filter(Boolean).join('\n\n') }] }
}

/**
 * A picture of the canvas for the view, straight from the server rather than through the CLI: it's asked for every second or
 * two, and it mustn't take the `<canvas_activity>` meant for the agent (the CLI reads that as the agent it runs as).
 * Supports SVG-first fast path (`fast=1` / cached server-side SVG) while remaining backward compatible with `{ canvas, since }`.
 */
async function picture(a, deps) {
	const find = deps?.findProject ?? findProject
	const name = a.canvas ? checkCanvas(a.canvas) : find(process.cwd())?.canvas
	if (!name) throw new Error('which canvas? This project has none yet: call toucan_project_canvas')
	await (deps?.ensure ?? ensure)()
	const client = (deps?.connect ?? connect)({ canvas: name })
	const query = new URLSearchParams()
	if (typeof a.since === 'string' && /^\d+$/.test(a.since)) query.set('since', a.since)
	if (a.fast) query.set('fast', '1')
	if (Array.isArray(a.keys) && a.keys.length) query.set('keys', a.keys.join(','))
	const qs = query.toString()
	const p = await client.call(client.path(`/picture${qs ? `?${qs}` : ''}`))
	const what = p.same ? 'unchanged' : p.svg ? `a picture of ${p.shapes} shape${p.shapes === 1 ? '' : 's'}` : p.shapes ? `no picture: ${p.error ?? 'nothing to draw'}` : 'empty'
	const content = [{ type: 'text', text: `${p.title}: ${what}` }]
	if (a.includeSvgText && p.svg) content.push({ type: 'text', text: p.svg })
	return { content, structuredContent: p }
}

async function spatialContext(a, deps) {
	const find = deps?.findProject ?? findProject
	const name = a.canvas ? checkCanvas(a.canvas) : find(process.cwd())?.canvas
	if (!name) throw new Error('which canvas? This project has none yet: call toucan_project_canvas')
	await (deps?.ensure ?? ensure)()
	const client = (deps?.connect ?? connect)({ canvas: name })
	const query = new URLSearchParams()
	if (typeof a.viewport === 'string' && a.viewport.trim()) {
		query.set('viewport', a.viewport.trim())
	} else if (a.viewport && typeof a.viewport === 'object') {
		const { x, y, w, h } = a.viewport
		query.set('viewport', `${x},${y},${w},${h}`)
	}
	if (a.maxInViewport !== undefined) query.set('maxInViewport', String(a.maxInViewport))
	if (a.clusterRadius !== undefined) query.set('clusterRadius', String(a.clusterRadius))
	if (a.margin !== undefined) query.set('margin', String(a.margin))
	if (a.includePicture) query.set('includePicture', '1')
	const qs = query.toString()
	const data = await client.call(client.path(`/spatial-context${qs ? `?${qs}` : ''}`))
	return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
}

/** Whether the client shows MCP Apps: it says so when it starts (initialize) or with each request (2026-07-28). */
let appsClient = false
const showsApps = (caps) => !!caps?.extensions?.[UI]?.mimeTypes?.includes?.(VIEW_MIME)

const annotated = ({ name, description, inputSchema, readOnly, meta }) => ({ name, description, inputSchema, annotations: { readOnlyHint: !!readOnly }, ...(meta && { _meta: meta }) })

/** Answer one message; a notification gets nothing. Exported so the protocol can be tested without a process. */
export async function handle(msg, send, deps) {
	const { id, method, params } = msg
	if (id === undefined) return
	const ok = (result) => send({ jsonrpc: '2.0', id, result: { resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': SERVER }, ...result } })
	const fail = (code, message, data) => send({ jsonrpc: '2.0', id, error: { code, message, ...(data && { data }) } })
	const asked = params?._meta?.['io.modelcontextprotocol/protocolVersion']
	if (asked && ![...MODERN, ...LEGACY].includes(asked)) return fail(-32022, `unsupported protocol version ${asked}`, { supported: [...MODERN, ...LEGACY], requested: asked })
	const apps = appsClient || showsApps(params?._meta?.['io.modelcontextprotocol/clientCapabilities'])
	const capabilities = { tools: {}, resources: {}, extensions: { [UI]: {} } }
	try {
		switch (method) {
			case 'initialize': {
				const v = params?.protocolVersion
				appsClient = showsApps(params?.capabilities)
				return ok({ protocolVersion: LEGACY.includes(v) ? v : LEGACY[0], capabilities, serverInfo: SERVER, instructions: INSTRUCTIONS })
			}
			case 'server/discover':
				return ok({ supportedVersions: [...MODERN, ...LEGACY], capabilities, instructions: INSTRUCTIONS, ttlMs: 3600000, cacheScope: 'public' })
			case 'ping':
				return ok({})
			// A client that doesn't show apps isn't offered the view's own tool; one that does gets it, marked for the view only.
			case 'tools/list':
				return ok({ tools: TOOLS.filter((t) => apps || !t.app).map(annotated), ...(!apps && { ttlMs: 3600000, cacheScope: 'public' }) })
			case 'resources/list':
				return ok({ resources: [VIEW_RESOURCE] })
			case 'resources/templates/list':
				return ok({ resourceTemplates: [] })
			case 'resources/read':
				if (params?.uri !== VIEW) return fail(-32002, `no resource ${params?.uri}`)
				return ok({ contents: [{ uri: VIEW, mimeType: VIEW_MIME, text: viewHtml(), _meta: VIEW_RESOURCE._meta }] })
			case 'tools/call':
				return ok(await callTool(params?.name, params?.arguments, deps))
			default:
				return fail(-32601, `no method ${method}`)
		}
	} catch (e) {
		return fail(e.code ?? -32603, e.message)
	}
}

let html
const viewHtml = () => (html ??= readFileSync(join(ROOT, 'lib/mcp-app.html'), 'utf8').replaceAll('%VERSION%', VERSION))

export function serve() {
	const send = (m) => process.stdout.write(JSON.stringify(m) + '\n')
	const rl = createInterface({ input: process.stdin })
	const running = new Set()
	rl.on('line', (line) => {
		if (!line.trim()) return
		let msg
		try {
			msg = JSON.parse(line)
		} catch {
			return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'not JSON' } })
		}
		if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'not a JSON-RPC message' } })
		const p = handle(msg, send).finally(() => running.delete(p))
		running.add(p)
	})
	// Let calls already running finish after the client hangs up.
	rl.on('close', () => Promise.allSettled([...running]).then(() => process.exit(0)))
}
