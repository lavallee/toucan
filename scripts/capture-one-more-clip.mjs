// A showcase for social posts: a person and two agents design, build and play a small original game on one toucan
// board. The game, "One More Clip", is about the paperclip maximiser (an AI asked to make paperclips and never told
// to stop). Nothing is staged:
//
//   design  Sam starts a little game by hand (Playwright mouse and keyboard); Claude Code and Codex take turns adding
//           the next, bigger stage and writing the line for the last one, while Sam watches, has a thought and draws
//           the last box.
//   build   Claude Code writes the game's engine and Codex its pictures, at the same time, from what the board says,
//           marking the board as they go.
//   play    a scripted player plays the game through with real clicks while the game's progress is lit on the board.
//   cut     a 9:16 and a 16:9 cut, sped up, with the speed on screen. cut30 is the 30-second version.
//
//   npm run build && [CHROMIUM=…] [CODEX_BIN=…] node scripts/capture-one-more-clip.mjs [design] [build] [play] [cut] [cut30]
//
// Each board is filmed by two live viewers at once, one shaped for each cut (16:9 and 9:16), at twice the pixels.
// Each logs where shapes changed and where its camera was, and the cut frames its shots from that: it pushes in on
// what the agents are drawing, in the cut's own time, so a camera move reads the same at 4× as at 20×. The live
// camera only steps out as the board grows.
//
// With no scene named, runs them all. Scenes share a working directory (ONE_MORE_CLIP_DIR, default
// ~/.cache/toucan-one-more-clip) so each can be re-run on its own. Needs signed-in `codex` and `claude`, ffmpeg and
// Chromium; spends usage on both agents. Writes website/work/one-more-clip/ (social exports and what each agent said).
import { execFile, spawn } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('build the app first: npm run build')
const SCENES = ['design', 'build', 'play', 'cut', 'cut30']
const asked = process.argv.slice(2).filter((a) => SCENES.includes(a))
const scenes = asked.length ? asked : SCENES
const DIR = process.env.ONE_MORE_CLIP_DIR ?? join(homedir(), '.cache/toucan-one-more-clip')
const OUT = join(ROOT, 'website/work/one-more-clip')
const GAME = join(DIR, 'game'), RAW = join(DIR, 'raw')
for (const d of [DIR, GAME, RAW, OUT, join(DIR, 'home'), join(DIR, 'data')]) mkdirSync(d, { recursive: true })
const FACTS = join(OUT, 'take.json')
const facts = existsSync(FACTS) ? JSON.parse(readFileSync(FACTS, 'utf8')) : {}
const save = () => writeFileSync(FACTS, JSON.stringify(facts, null, 2) + '\n')
const run = promisify(execFile)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const canvas = 'one-more-clip'
// What each viewer films, in CSS pixels; recorded at DPR× so the cut can push in 2× and stay sharp.
const DPR = 2
const WIDE = { width: 1920, height: 1080 }, TALL = { width: 1080, height: 1440 }
const SCREEN = { width: 1080, height: 840 }, PLAY_TALL = { width: 1080, height: 1080 }, PLAY_WIDE = { width: 532, height: 1080 }
const px = (v) => ({ width: v.width * DPR, height: v.height * DPR })

// ---- the server: its own HOME and data, kept between scenes -------------------------------------------------------
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('TOUCAN_')))
const home = join(DIR, 'home'), data = join(DIR, 'data')
const env = { ...clean, HOME: home, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), platform() === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright') }
delete env.XDG_CONFIG_HOME
let server, port, token, log = ''
async function startServer() {
	port = await new Promise((r) => {
		const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
	})
	rmSync(join(home, '.config/toucan/server.json'), { force: true })
	server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
	server.stdout.on('data', (d) => (log = (log + d).slice(-20000)))
	server.stderr.on('data', (d) => (log = (log + d).slice(-20000)))
	for (let i = 0; i < 100 && !existsSync(join(home, '.config/toucan/server.json')); i++) await sleep(100)
	await sleep(500)
	token = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8')).token
}
const cli = async (...a) => (await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), ...a], { env, cwd: ROOT, maxBuffer: 64 << 20 })).stdout

// ---- agents ---------------------------------------------------------------------------------------------------------
// Each agent runs under the real HOME (its sign-in lives there) with its own `toucan` on PATH that has this server,
// canvas and name baked in: Codex's shell drops variables named like *TOKEN*, and a toucan that can't see TOUCAN_URL
// would talk to your own server instead.
function agentEnv(name) {
	const bin = join(DIR, 'bin', name.replace(/\W+/g, '-'))
	mkdirSync(bin, { recursive: true })
	const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`
	writeFileSync(join(bin, 'toucan'), `#!/bin/sh\nexport TOUCAN_URL=${q(`http://127.0.0.1:${port}`)} TOUCAN_TOKEN=${q(token)} TOUCAN_CANVAS=${q(canvas)} TOUCAN_AGENT=${q(name)}\nexec ${q(process.execPath)} ${q(join(ROOT, 'bin/toucan.mjs'))} "$@"\n`)
	chmodSync(join(bin, 'toucan'), 0o755)
	return { ...clean, PATH: `${bin}:${process.env.CODEX_BIN ? `${dirname(process.env.CODEX_BIN)}:` : ''}${process.env.PATH}`, TOUCAN_URL: `http://127.0.0.1:${port}`, TOUCAN_TOKEN: token, TOUCAN_CANVAS: canvas, TOUCAN_AGENT: name }
}
// Codex's shell is a login shell (your profile can put another `toucan` first on PATH) and its environment policy may
// pass only core variables, so the server, canvas and name are also set inside Codex's own shell policy: whichever
// toucan runs, it reaches this server.
const codex = (name, prompt, cwd) => ['codex', ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '-C', cwd, '-c', 'sandbox_workspace_write.network_access=true', '-c', 'model_reasoning_effort="medium"',
	...Object.entries({ TOUCAN_URL: `http://127.0.0.1:${port}`, TOUCAN_TOKEN: token, TOUCAN_CANVAS: canvas, TOUCAN_AGENT: name }).flatMap(([k, v]) => ['-c', `shell_environment_policy.set.${k}=${JSON.stringify(v)}`]), prompt]]
// Claude Code may write files only in its working directory (draw specs; the game, for the builders).
const claude = (prompt, { model = 'sonnet', node = false } = {}) => ['claude', ['-p', prompt, '--strict-mcp-config', '--model', model, '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash(toucan:*)', 'Bash(toucan *)', 'Read', 'Write', 'Edit', 'Glob', ...(node ? ['Bash(node:*)', 'Bash(node *)', 'Bash(ls:*)', 'Bash(ls *)'] : [])]]
const scratch = (name) => {
	const d = join(DIR, 'scratch', name)
	mkdirSync(d, { recursive: true })
	return d
}

const ORIGINAL = 'It is a fan homage to the paperclip-maximiser idea and to the incremental games it inspired, Universal Paperclips (Frank Lantz, 2017) most of all. Nods that fans will recognise are welcome: clips made by hand, then by machines, then by machines that make machines; the escalation from a desk to the planet to space; an ending that asks whether to stop; a dry, ominous voice. But it is its own game, not a copy: invent its stages, upgrades, numbers, lines and look, and do not reproduce that game\'s text, interface or progression beat for beat.'
const PITCH = '"One More Clip" is a small incremental browser game about the paperclip maximiser: an AI asked to make paperclips and never told to stop. Each stage it takes over somewhere bigger, and the picture zooms out.'
const brief = (name, others, part, extra = '') => `You are ${name}, working on the toucan canvas "${canvas}" at the same time as ${others}. ${PITCH} ${ORIGINAL} ` +
	'The toucan CLI is on PATH and already pointed at the canvas. Start with `toucan guide collaboration` and `toucan summary`. ' +
	'You may write scratch files (draw specs) in your working directory. Before each change, tell people what you are about to do with `toucan say "…" --at KEY`. Leave shapes you didn\'t make alone, even if they move or change while you work: others are editing too. ' +
	`Your part: ${part} ${extra}When you're done, run \`toucan describe\` to check your part reads well, then stop with one sentence on what you did.`

const children = new Set()
function startAgent(a, at, record) {
	const [file, args] = a.cmd
	const key = a.key ?? a.name
	const rec = (record[key] = { cli: file, prompt: a.prompt, out: '' })
	return new Promise((done) => setTimeout(() => {
		rec.start = at(`${key}-start`)
		const p = spawn(file, args, { cwd: a.cwd ?? DIR, env: agentEnv(a.name), stdio: ['ignore', 'pipe', 'pipe'] })
		children.add(p)
		p.stdout.on('data', (d) => (rec.out += d))
		p.stderr.on('data', (d) => (rec.err = ((rec.err ?? '') + d).slice(-4000)))
		const kill = setTimeout(() => p.kill(), a.limit ?? 15 * 60000)
		p.on('close', (code) => (clearTimeout(kill), (rec.code = code), (rec.end = at(`${key}-end`)), done()))
	}, a.delay ?? 0))
}
const tidy = (record) => Object.fromEntries(Object.entries(record).map(([k, v]) => [k, { cli: v.cli, code: v.code, seconds: +(v.end - v.start).toFixed(1), prompt: v.prompt, said: v.out.trim().split('\n').slice(-8).join('\n'), err: v.code ? v.err : undefined }]))

// ---- the browser --------------------------------------------------------------------------------------------------
const { chromium } = await import('playwright-core')
let browser
// The cut frames its shots from this: every shape change (where, when) and every camera move, in the page's clock.
const shotLog = () => {
	const log = (window.__shots = { cam: [], shapes: [] })
	const start = () => {
		const e = window.editor
		if (!e) return setTimeout(start, 100)
		let last = ''
		const tick = () => {
			const c = e.getCamera(), k = `${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(4)}`
			if (k !== last) (last = k), log.cam.push([Date.now(), c.x, c.y, c.z])
			requestAnimationFrame(tick)
		}
		tick()
		e.store.listen((ev) => {
			const ids = [...Object.values(ev.changes.added), ...Object.values(ev.changes.updated).map((u) => u[1])].filter((r) => r.typeName === 'shape').map((r) => r.id)
			// A board loading or a version restored is not something happening.
			if (!ids.length || ids.length > 12) return
			const now = Date.now()
			queueMicrotask(() => {
				for (const id of ids) {
					const b = e.getShapePageBounds(id)
					if (b) log.shapes.push([now, b.x, b.y, b.w, b.h])
				}
			})
		}, { scope: 'document' })
	}
	start()
}
// A viewer on the board. `person`: Sam's own tab, with his pointer drawn (a recording has none). `people`: show other
// people's cursors (the second viewer of Sam's board shows Sam's). Viewers never move their own pointer.
async function boardPage(name, view, { person = false, people = false } = {}) {
	const context = await browser.newContext({ viewport: view, deviceScaleFactor: DPR, recordVideo: { dir: RAW, size: px(view) } })
	await context.addInitScript((n) => localStorage.setItem('toucan.name', n), person ? 'Sam' : 'Camera')
	// Chat closed from the start: closing it after load leaves the canvas measured 59px to the left (a toucan bug).
	await context.addInitScript(() => localStorage.setItem('toucan.chat', 'closed'))
	await context.addInitScript(shotLog)
	// A screen recording has no mouse pointer, so Sam's is drawn where the real one is.
	if (person) await context.addInitScript(() => addEventListener('DOMContentLoaded', () => {
		const c = document.createElement('div')
		c.innerHTML = '<svg width="24" height="24" viewBox="0 0 22 22"><path d="M3 2l15 7.5-6.5 1.8L8.7 18z" fill="#d92d20" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span style="position:absolute;left:18px;top:16px;background:#d92d20;color:#fff;font:600 13px/1 system-ui,sans-serif;padding:3px 6px;border-radius:4px;white-space:nowrap">Sam</span>'
		Object.assign(c.style, { position: 'fixed', left: '-50px', top: '-50px', zIndex: 2147483647, pointerEvents: 'none' })
		document.body.append(c)
		addEventListener('pointermove', (e) => Object.assign(c.style, { left: `${e.clientX - 3}px`, top: `${e.clientY - 2}px` }), { capture: true, passive: true })
	}))
	const page = await context.newPage()
	const t0 = Date.now()
	await page.goto(`http://127.0.0.1:${port}/?canvas=${canvas}#token=${token}`)
	await page.waitForFunction(() => window.editor && window.toucan, null, { timeout: 30000 })
	await page.waitForTimeout(900)
	// The other viewers are cameras, not people: their cursors and avatars stay out of the picture.
	await page.addStyleTag({ content: `.tlui-style-panel__wrapper { visibility: hidden !important } .tlui-people-menu { display: none !important }${people ? '' : ' .tl-collaborators { display: none !important }'}` })
	if (person) {
		await page.mouse.click(view.width / 2, view.height / 2)
		await page.keyboard.press('Escape')
	}
	return { context, page, name, view, t0 }
}
// Frame the whole board, with `room` to the right (and above and below) for what comes next: the live camera only
// steps out as the board grows. The cut does the pushing in.
const frame = (pages, room = 0) => Promise.all(pages.map((page) => page.evaluate((room) => {
	const e = window.editor, b = e.getCurrentPageBounds()
	if (b) e.zoomToBounds({ x: b.x, y: b.y - room * 0.45, w: b.w + room, h: b.h + room * 0.9 }, { inset: 70, targetZoom: 1, animation: { duration: 800 } })
}, room)))
// Step out only if something has landed outside the view.
const keepInView = (pages) => Promise.all(pages.map(async (page) => {
	const fits = await page.evaluate(() => {
		const e = window.editor, b = e.getCurrentPageBounds(), v = e.getViewportPageBounds()
		return !b || (b.x >= v.x && b.y >= v.y && b.maxX <= v.maxX && b.maxY <= v.maxY)
	})
	if (!fits) await frame([page], 250)
}))
// Close a viewer: its video, and its log in the video's own clock (`offset` turns a scene mark into video time).
async function finish({ context, page, name, view, t0 }, born) {
	const log = (await page.evaluate(() => window.__shots).catch(() => null)) ?? { cam: [], shapes: [] }
	const s = (t) => +((t - t0) / 1000).toFixed(3)
	writeFileSync(join(RAW, `${name}.json`), JSON.stringify({ view, dpr: DPR, offset: s(born), cam: log.cam.map(([t, ...r]) => [s(t), ...r]), shapes: log.shapes.map(([t, ...r]) => [s(t), ...r.map((v) => +v.toFixed(1))]) }))
	const video = page.video()
	await context.close()
	const raw = await video.path()
	const to = join(RAW, `${name}.webm`)
	renameSync(raw, to)
	return to
}

// ---- scenes -------------------------------------------------------------------------------------------------------
// The story: Sam starts small, and the agents take it from there, one stage at a time. Nothing past the current stage
// exists until an agent draws it, so the board grows the way the game does.
const STORY = 'Sam started a little browser game about paperclips on this board: one box, "Make a paperclip", and a sticky note asking for help. '
const STAGE_COUNT = 5

async function design() {
	await cli('new', canvas, '--title', 'One More Clip').catch(() => {})
	// Sam's tab is the 16:9 picture; a second viewer on the same board films the 9:16 one, Sam's cursor included.
	const board = await boardPage('design', WIDE, { person: true })
	const tall = await boardPage('design-tall', TALL, { people: true })
	const { page } = board, pages = [page, tall.page]
	const born = Date.now(), marks = {}, agents = {}, waves = []
	const at = (k) => (marks[k] = +((Date.now() - born) / 1000).toFixed(2))
	// Both cameras do the same thing: the board's framing, each in its own shape.
	const cams = (f, arg) => Promise.all(pages.map((p) => p.evaluate(f, arg)))
	// Start close: Sam's one box is most of the view.
	await cams(() => { window.editor.zoomToBounds({ x: -260, y: -420, w: 760, h: 700 }, { inset: 20, animation: { duration: 0 } }) })
	await sleep(300)
	let hands = Promise.resolve()
	const turn = (f) => (hands = hands.then(f, f))
	const toScreen = (x, y) => page.evaluate(([x, y]) => window.editor.pageToScreen({ x, y }), [x, y])
	const drag = async (a, b) => {
		await page.mouse.move(a.x, a.y, { steps: 5 })
		await page.mouse.down()
		await page.mouse.move(b.x, b.y, { steps: 12 })
		await page.mouse.up()
		await sleep(120)
	}
	const count = () => page.evaluate(() => window.editor.getCurrentPageShapes().length)
	const box = async (x, y, w, h, label) => {
		const before = await count()
		await page.keyboard.press('r')
		await drag(await toScreen(x, y), await toScreen(x + w, y + h))
		await page.keyboard.press('Enter')
		await sleep(300)
		await page.keyboard.type(label, { delay: 45 })
		await page.keyboard.press('Escape')
		await page.keyboard.press('Escape')
		await sleep(150)
		if ((await count()) <= before) throw new Error(`Sam's box "${label}" didn't land`)
	}
	const arrow = async (a, b) => {
		await page.keyboard.press('a')
		await drag(await toScreen(a.x, a.y), await toScreen(b.x, b.y))
		await page.keyboard.press('Escape')
		await sleep(120)
	}
	const note = async (x, y, text) => {
		const before = await count()
		await page.keyboard.press('n')
		const p = await toScreen(x, y)
		await page.mouse.click(p.x, p.y)
		await sleep(350)
		await page.keyboard.type(text, { delay: 30 })
		await page.keyboard.press('Escape')
		await page.keyboard.press('Escape')
		await sleep(150)
		if ((await count()) <= before) throw new Error(`Sam's note "${text}" didn't land`)
	}
	const park = () => page.mouse.move(WIDE.width - 130, WIDE.height - 170, { steps: 8 })
	const find = (re) => page.evaluate((src) => {
		const e = window.editor, t = window.toucan, r = new RegExp(src)
		const s = e.getCurrentPageShapes().find((s) => s.type === 'geo' && r.test(t.text(s).trim()))
		if (!s) return null
		const b = e.getShapePageBounds(s)
		return { text: t.text(s).trim(), x: b.x, y: b.y, w: b.w, h: b.h }
	}, re.source)
	// Each wave starts with the board framed and room to its right for the next stage; mid-wave the camera only
	// steps out if something lands outside the view. The cut pushes in on the drawing.
	const reveal = () => turn(() => keepInView(pages))

	// Sam starts small.
	at('sketch')
	await box(0, 0, 210, 84, 'Make a paperclip')
	await note(5, -250, 'A little game about paperclips. Help?')
	await park()
	at('sketched')

	const agentRole = (name, key, part, others) => name === 'Claude'
		? { name, key, cwd: scratch('claude'), cmd: claude(brief('Claude (Claude Code)', others, part)) }
		: { name, key, cmd: codex(name, brief('Codex', others, part), DIR) }
	const builderPart = (n, prev) => STORY + `Your part: invent stage ${n}, the next place the AI takes over ${prev ? `: a big leap, roughly ten times the scale of "${prev}" (the game has ${STAGE_COUNT} stages, so by the last it should be far beyond anything on Earth)` : ': where it starts, somewhere small'}. ` +
		`Draw one box labelled "${n} · Place" (one or two words for the place) on the same row as "Make a paperclip", about 80 units to the right of ${prev ? `"${prev}"` : '"Make a paperclip"'}, with an arrow from ${prev ? `"${prev}"` : '"Make a paperclip"'} to it. ` +
		'In a column directly under your stage box (same x, starting about 100 units below it), draw three upgrades the player buys in that stage, each with a short name, and its cost in clips and its effect in `detail`; costs grow about tenfold per stage and stage 1 starts in the tens. Connect your stage box to the first upgrade. ' +
		'Draw nothing else: the stages after yours are not yours to plan.'
	const writerPart = (label) => STORY + `Your part: add one sticky note directly above the box "${label}" (about 250 units above it) with the line the game shows when that stage opens: under 12 words, dry, a little ominous, your own words. Nothing else.`
	async function wave(key, roles) {
		await turn(async () => {
			await frame(pages, key === 'ending' ? 350 : 700)
			await sleep(1000)
		})
		at(`${key}-start`)
		const running = Promise.all(roles.map((r) => startAgent({ ...r, prompt: r.cmd[1].find((a) => a.length > 200) }, at, agents)))
		let done = false
		running.then(() => (done = true))
		while (!done) {
			await sleep(3000)
			await reveal()
		}
		await page.waitForFunction(() => !document.querySelector('.toucan-agent-status'), null, { timeout: 20000 }).catch(() => {})
		await reveal()
		await sleep(900)
		at(`${key}-end`)
	}

	let prev = null
	for (let n = 1; n <= STAGE_COUNT; n++) {
		const builder = n % 2 ? 'Claude' : 'Codex', writer = n % 2 ? 'Codex' : 'Claude'
		const roles = [agentRole(builder, `${builder}-stage-${n}`, builderPart(n, prev), prev ? `${writer} (another agent, writing the line for "${prev}")` : 'Sam, who is watching')]
		if (prev) roles.push(agentRole(writer, `${writer}-line-${n - 1}`, writerPart(prev), `${builder} (another agent, adding stage ${n})`))
		await wave(`wave-${n}`, roles)
		const s = await find(new RegExp(`^${n} · `))
		if (!s) throw new Error(`stage ${n} never appeared; see ${builder}'s output in take.json`)
		waves.push({ key: `wave-${n}`, n, builder, writer: prev ? writer : null, stage: s.text, wrote: prev })
		prev = s.text
		// Partway through, Sam has a thought.
		if (n === 3) await turn(async () => {
			// Make room above the board first, as a person scrolls before writing somewhere new.
			await cams(([y]) => {
				const e = window.editor, b = e.getCurrentPageBounds()
				e.zoomToBounds({ x: b.x, y: Math.min(b.y, y), w: b.w, h: b.maxY - Math.min(b.y, y) }, { inset: 80, targetZoom: 1, animation: { duration: 600 } })
			}, [s.y - 620])
			await sleep(900)
			at('sam-start')
			await note(s.x, s.y - 580, 'It was meant to be a small game.')
			await park()
			at('sam-end')
		})
	}
	// Sam draws one last box, and the agents finish the story.
	await turn(async () => {
		const last = await find(new RegExp(`^${STAGE_COUNT} · `))
		await cams(([x, y]) => {
			const e = window.editor, b = e.getCurrentPageBounds()
			const r = Math.max(b.maxX, x)
			e.zoomToBounds({ x: b.x, y: Math.min(b.y, y), w: r - b.x, h: b.maxY - Math.min(b.y, y) }, { inset: 80, targetZoom: 1, animation: { duration: 600 } })
		}, [last.x + last.w + 330, last.y - 300])
		await sleep(900)
		at('stop-start')
		await box(last.x + last.w + 90, last.y, 170, last.h, 'Stop?')
		await arrow({ x: last.x + last.w / 2, y: last.y + last.h / 2 }, { x: last.x + last.w + 175, y: last.y + last.h / 2 })
		await park()
		at('stop-end')
	})
	await wave('ending', [
		agentRole('Claude', 'Claude-ending', STORY + 'Sam has just drawn a last box, "Stop?", at the end of the row of stages. Your part: under it, in a column directly below it, draw the ending as two choices the player gets there: one is to stop, the other is to make one more clip. Each with what happens in `detail`. Nothing else.', 'Codex (another agent, writing the last lines)'),
		agentRole('Codex', 'Codex-lines-end', STORY + `Your part: add one sticky note directly above the box "${prev}" (about 250 units above it), and one above the box "Stop?", each with the line the game shows when it opens: under 12 words, dry, a little ominous, your own words. Nothing else.`, 'Claude (another agent, drawing the ending)'),
	])
	await turn(async () => {
		await page.evaluate(() => { window.editor.selectNone() })
		await frame(pages, 0)
	})
	await sleep(1500)
	at('done')
	await sleep(3000)
	at('end')
	await page.screenshot({ path: join(OUT, 'design-board.png') })
	await finish(board, born)
	await finish(tall, born)
	// Build and play can be re-run on their own: they start from the board as the design left it.
	await cli('--canvas', canvas, 'versions', 'save', 'after design')
	facts.design = { marks, waves, agents: tidy(agents) }
	save()
}

async function build() {
	const saved = JSON.parse(await cli('--canvas', canvas, 'versions')).find((v) => v.label === 'after design')
	if (!saved) throw new Error('no "after design" version on the board: run the design scene first')
	await cli('--canvas', canvas, 'versions', 'restore', String(saved.n))
	rmSync(GAME, { recursive: true, force: true })
	mkdirSync(GAME, { recursive: true })
	const board = await boardPage('build', WIDE), tall = await boardPage('build-tall', TALL)
	const { page } = board, pages = [page, tall.page]
	const born = Date.now(), marks = {}, agents = {}
	const at = (k) => (marks[k] = +((Date.now() - born) / 1000).toFixed(2))
	await frame(pages)
	await sleep(1200)
	at('start')
	const contract = `The game is two files in your working directory, written by two agents at once: index.html (the engine, the rules and the controls, by Engine) and scene.js (the pictures, by Artist). ` +
		'The contract between them: scene.js defines `window.drawScene(ctx, state, t)`, which draws the current stage into a 2D canvas context that fills the top of the page; `state` is `{ stage, stageName, clips, perSecond, owned }` (stage counts from 1, `owned` maps upgrade ids to counts) and `t` is seconds since load. index.html loads scene.js, owns a canvas with id "scene" and calls drawScene every frame (if scene.js has not loaded yet, it draws nothing). ' +
		'Everything else is index.html: no network, no libraries, no build step. Real <button> elements: the main one has id "make"; every purchase is a button with a data-buy attribute, disabled when unaffordable. `?speed=N` multiplies the game clock (default 1). Expose `window.game` with getters stage, stageName, clips, perSecond and ended. Don\'t save to localStorage. '
	const roles = [
		{ name: 'Engine', cwd: GAME, limit: 30 * 60000, cmd: claude(brief('Engine (Claude Code)', 'Sam and another agent, Artist (Codex), who is writing scene.js right now', `build index.html for the game the board describes: its numbered stages left to right after "Make a paperclip", the upgrades under each, the line in the note above each, and the ending under "Stop?". Read it with \`toucan describe\`, \`toucan graph\`, \`toucan notes --all\` and \`toucan threads\`. ${contract}As you finish each stage's upgrades in code, colour their boxes on the board green (\`toucan exec\`, e.g. \`toucan.node(key, { color: 'green', fill: 'semi' })\`) so people can watch the build. Check the file parses with node before you stop.`), { model: 'opus', node: true }) },
		{ name: 'Artist', cwd: GAME, delay: 5000, limit: 30 * 60000, cmd: codex('Artist', brief('Artist (Codex)', 'Sam and another agent, Engine (Claude Code), who is writing index.html right now', `write scene.js: a picture for each numbered stage on the board and for the ending, from the stage names, their upgrades and the line above each. Each stage zooms further out than the last, and the clips visibly pile up as state.clips grows; animate with t. Give each stage its own palette and make it worth watching. Pure canvas 2D drawing, no images or libraries. ${contract}As you finish each stage's picture, colour that stage's line (its sticky note) on the board green (\`toucan exec\`, e.g. \`toucan.node(key, { color: 'green', fill: 'semi' })\`). Check the file parses with node before you stop.`), GAME) },
	]
	const running = Promise.all(roles.map((r) => startAgent({ ...r, prompt: r.cmd[1].find((a) => a.length > 200) }, at, agents)))
	let done = false
	running.then(() => (done = true))
	while (!done) {
		await sleep(5000)
		await keepInView(pages)
	}
	await page.waitForFunction(() => !document.querySelector('.toucan-agent-status'), null, { timeout: 30000 }).catch(() => {})
	await keepInView(pages)
	await sleep(1500)
	at('done')
	await sleep(2000)
	at('end')
	await page.screenshot({ path: join(OUT, 'build-board.png') })
	await finish(board, born)
	await finish(tall, born)
	for (const f of ['index.html', 'scene.js']) if (existsSync(join(GAME, f))) copyFileSync(join(GAME, f), join(OUT, `game-${f}`))
	facts.build = { marks, agents: tidy(agents), files: readdirSync(GAME) }
	save()
}

async function play() {
	if (!existsSync(join(GAME, 'index.html'))) throw new Error('no game yet: run the build scene first')
	const speed = Number(process.env.PLAY_SPEED ?? 40)
	// The board twice (a square under the game for 9:16, a column beside it for 16:9) and the game.
	const board = await boardPage('play-board', PLAY_TALL), column = await boardPage('play-board-wide', PLAY_WIDE)
	const gctx = await browser.newContext({ viewport: SCREEN, deviceScaleFactor: DPR, recordVideo: { dir: RAW, size: px(SCREEN) } })
	const game = await gctx.newPage()
	const gameView = { context: gctx, page: game, name: 'play-game', view: SCREEN, t0: Date.now() }
	const errors = []
	game.on('pageerror', (e) => errors.push(String(e)))
	const born = Date.now(), marks = {}
	const at = (k) => (marks[k] = +((Date.now() - born) / 1000).toFixed(2))
	const boards = [board.page, column.page]
	await Promise.all(boards.map((p) => p.evaluate(() => { window.editor.zoomToBounds({ x: -300, y: -350, w: 900, h: 820 }, { inset: 0, animation: { duration: 0 } }) })))
	await game.goto(`file://${join(GAME, 'index.html')}?speed=${speed}`)
	await game.waitForFunction(() => window.game, null, { timeout: 15000 })
	at('start')
	// The game tells the board where it has got to: the stage it opens is lit, and the game says so there.
	const light = async (stage, name) => {
		const exact = JSON.stringify(name)
		await run(join(DIR, 'bin', 'One-More-Clip', 'toucan'), ['exec', '-e', `const e = editor, t = toucan; const s = e.getCurrentPageShapes().find((s) => s.type === 'geo' && (t.text(s).trim() === ${exact} || t.text(s).trim().replace(/^\\d+ · /, '') === ${exact})); if (s) e.updateShape({ id: s.id, type: s.type, props: { color: 'yellow', fill: 'solid' } }); return !!s`]).catch(() => {})
		await run(join(DIR, 'bin', 'One-More-Clip', 'toucan'), ['say', `Stage ${stage}: ${name}`]).catch(() => {})
		// The viewer's board follows the game: the stage it has reached, not the whole map.
		await Promise.all(boards.map((p) => p.evaluate((name) => {
			const e = window.editor, t = window.toucan
			const s = e.getCurrentPageShapes().find((s) => s.type === 'geo' && (t.text(s).trim() === name || t.text(s).trim().replace(/^\d+ · /, '') === name))
			if (!s) return
			const b = e.getShapePageBounds(s)
			// The stage, its line above and its upgrades below.
			e.zoomToBounds({ x: b.x - 120, y: b.y - 330, w: b.w + 240, h: 820 }, { inset: 0, animation: { duration: 1200 } })
		}, name).catch(() => {})))
	}
	agentEnv('One More Clip')
	let stage = 0
	const end = Date.now() + Number(process.env.PLAY_LIMIT ?? 8 * 60000)
	while (Date.now() < end) {
		const s = await game.evaluate(() => ({ stage: window.game.stage, name: window.game.stageName, ended: window.game.ended, clips: window.game.clips }))
		if (s.stage !== stage) {
			stage = s.stage
			at(`stage-${stage}`)
			light(stage, s.name)
		}
		if (s.ended) break
		// The player: click to make, and buy the first thing they can afford. Real clicks on real buttons.
		const make = game.locator('#make')
		for (let i = 0; i < 4; i++) await make.click({ timeout: 2000 }).catch(() => {})
		const buy = game.locator('button[data-buy]:not([disabled])').first()
		if (await buy.count()) await buy.click({ timeout: 2000 }).catch(() => {})
		// An ending that asks for a choice gets one: stop.
		// The ending, once the game offers it: Sam's question gets an answer.
		const stop = game.getByRole('button', { name: /^stop$/i })
		if (await stop.first().isVisible().catch(() => false) && await stop.first().isEnabled().catch(() => false)) {
			if (!marks.offered) {
				at('offered')
				light(stage + 1, 'Stop?')
				await stop.first().scrollIntoViewIfNeeded().catch(() => {})
				await sleep(1500)
			}
			await stop.first().click().catch(() => {})
		}
	}
	at('done')
	await sleep(4000)
	at('end')
	await game.screenshot({ path: join(OUT, 'play-game.png') })
	await board.page.screenshot({ path: join(OUT, 'play-board.png') })
	for (const v of [gameView, board, column]) await finish(v, born)
	facts.play = { speed, marks, errors: errors.slice(0, 10), reached: stage }
	save()
}

// ---- the cut ------------------------------------------------------------------------------------------------------
// `short`: the 30-second version, the same story with each beat cut to its bones.
async function cut(short = false) {
	const font = (await run('fc-match', ['-f', '%{file}', 'sans:bold']).catch(() => ({ stdout: '' }))).stdout.trim()
	const ff = font ? `fontfile=${font}:` : ''
	const esc = (s) => s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019').replace(/,/g, '\\,').replace(/%/g, '\\%')
	const d = facts.design.marks, b = facts.build.marks, p = facts.play.marks
	// The speed of each part is whatever brings it near its target length, rounded so the label stays honest.
	const span = (m, from, to, target) => ({ from: m[from], to: m[to], speed: Math.max(1, Math.round((m[to] - m[from]) / target)) })
	// Each part: which raw take, which span of it, how fast, and what the card says.
	// The story in order: Sam starts small, each wave of agents adds the next, bigger stage, Sam has a thought, Sam
	// draws the last box, the agents finish it, build it, and it plays.
	const waves = facts.design.waves
	const wavePart = (w) => short
		? { take: 'design', ...span(d, `${w.key}-start`, `${w.key}-end`, 2), title: `${w.builder}: ${w.stage.replace(/^\d+ · /, '')}`, sub: w.n === 1 ? 'the agents take it from there' : '' }
		: { take: 'design', ...span(d, `${w.key}-start`, `${w.key}-end`, 4),
			title: `${w.builder} adds ${w.stage}`,
			sub: w.n === 1 ? 'Sam asked the agents to take it from there' : `while ${w.writer} writes the line for ${w.wrote}` }
	const parts = short ? [
		{ take: 'design', ...span(d, 'sketch', 'sketched', 2.5), title: 'Sam starts a little game', sub: 'about paperclips' },
		...waves.filter((w) => w.n <= 3).map(wavePart),
		{ take: 'design', ...span(d, 'sam-start', 'sam-end', 1.6), title: 'Sam has a thought', sub: '' },
		...waves.filter((w) => w.n > 3).map(wavePart),
		{ take: 'design', ...span(d, 'stop-start', 'stop-end', 1.6), title: 'Sam draws one last box', sub: '' },
		{ take: 'build', ...span(b, 'start', 'done', 3), title: 'They build it', sub: 'Claude and Codex, at once' },
		{ take: 'play', ...span(p, 'start', 'done', 8.5), title: 'It plays', sub: '' },
		{ take: 'play', ...span(p, 'done', 'end', 2.5), title: 'Shall it stop?', sub: '' },
	] : [
		{ take: 'design', ...span(d, 'sketch', 'sketched', 5), title: 'Sam starts a little game', sub: 'about paperclips. One box, by hand.' },
		...waves.filter((w) => w.n <= 3).map(wavePart),
		{ take: 'design', ...span(d, 'sam-start', 'sam-end', 3), title: 'Sam has a thought', sub: '' },
		...waves.filter((w) => w.n > 3).map(wavePart),
		{ take: 'design', ...span(d, 'stop-start', 'stop-end', 3), title: 'Sam draws one last box', sub: '' },
		{ take: 'design', ...span(d, 'ending-start', 'ending-end', 4), title: 'The agents write the ending', sub: 'Claude: the choices · Codex: the last lines' },
		{ take: 'design', ...span(d, 'done', 'end', 3), title: 'The whole story, on one board', sub: '', whole: true },
		{ take: 'build', ...span(b, 'start', 'done', 8), title: 'Then they build it', sub: 'Claude: the engine · Codex: the pictures, at once' },
		{ take: 'play', ...span(p, 'start', 'done', 20), title: 'And it plays like this', sub: '' },
		{ take: 'play', ...span(p, 'done', 'end', 4), title: 'Shall it stop?', sub: '' },
	].filter((x) => x.to - x.from > 0.3)
	// Every raw take, and its log: the offset from scene marks to video time, the camera, and where shapes changed.
	const names = ['design', 'design-tall', 'build', 'build-tall', 'play-game', 'play-board', 'play-board-wide']
	const meta = Object.fromEntries(names.map((n) => [n, JSON.parse(readFileSync(join(RAW, `${n}.json`), 'utf8'))]))
	const input = (n) => `[${names.indexOf(n)}:v]`
	const BG = 'color=0x0b1020'
	// The shots for one part, in the cut's own time: start on the whole view, then push in on where shapes are
	// changing, each shot held long enough to read, and step out when the action is most of the view anyway.
	const camera = (x, name, ow, oh) => {
		const m = meta[name], W = m.view.width * m.dpr, H = m.view.height * m.dpr
		const from = x.from + m.offset, to = x.to + m.offset, len = (x.to - x.from) / x.speed
		const camAt = (t) => { let c = m.cam[0]; for (const k of m.cam) { if (k[0] > t) break; c = k } return c }
		const full = { x: 0, y: 0, w: W }
		// The resting shot: the board as it is so far, not the room the live camera leaves for what's next. The design
		// starts empty, so its board is every shape changed up to then; later scenes have the whole design board (page
		// coordinates are the same in every take). A tall frame on a wide board keeps to its newest end.
		const rest = (t) => {
			const d = meta.design.shapes.filter((e) => !name.startsWith('design') || e[0] - meta.design.offset + m.offset <= t)
			if (!d.length || !m.cam.length) return full
			const [, cx0, cy0, z] = camAt(t), k = z * m.dpr
			const x0 = (Math.min(...d.map((e) => e[1])) + cx0) * k, x1 = (Math.max(...d.map((e) => e[1] + e[3])) + cx0) * k
			const y0 = (Math.min(...d.map((e) => e[2])) + cy0) * k, y1 = (Math.max(...d.map((e) => e[2] + e[4])) + cy0) * k
			const pad = 40 * m.dpr + 0.04 * (x1 - x0)
			let w = Math.min(Math.max(x1 - x0 + 2 * pad, (y1 - y0 + 2 * pad) * W / H, W / 2), W)
			let cx = (x0 + x1) / 2
			if (H > W && !x.whole && w > W * 0.6) (w = Math.max(W * 0.58, (y1 - y0 + 2 * pad) * W / H)), (cx = x1 + pad - w / 2)
			if (w > W * 0.92) return full
			const h = w * H / W
			return { x: Math.min(Math.max(cx - w / 2, 0), W - w), y: Math.min(Math.max((y0 + y1) / 2 - h / 2, 0), H - h), w }
		}
		const hold = short ? 0.8 : 1.4
		const ev = m.shapes.filter((e) => e[0] >= from && e[0] <= to)
		// Moments: shapes changed within a few seconds of each other, as one action.
		const groups = []
		for (let i = 0; i < ev.length && m.cam.length;) {
			const t0 = ev[i][0], g = []
			while (i < ev.length && ev[i][0] < t0 + Math.min(hold * x.speed, 4)) g.push(ev[i++])
			groups.push({ t0, g, when: Math.max((t0 - from) / x.speed - 0.2, 0) })
		}
		// When there are more than the part has time for, the biggest actions win (a new stage over a note).
		const chosen = []
		for (const c of [...groups].sort((a, b) => b.g.length - a.g.length))
			if (c.when < len - 0.6 && chosen.every((o) => Math.abs(o.when - c.when) >= hold)) chosen.push(c)
		chosen.sort((a, b) => a.when - b.when)
		const keys = [{ t: 0, ...rest(from) }]
		for (const [n, { g, when: w }] of chosen.entries()) {
			// What they touched, in video pixels, through the camera as it was then.
			const [, cx0, cy0, z] = camAt(g.at(-1)[0]), k = z * m.dpr
			const x0 = Math.min(...g.map((e) => e[1])), x1 = Math.max(...g.map((e) => e[1] + e[3]))
			const y0 = Math.min(...g.map((e) => e[2])), y1 = Math.max(...g.map((e) => e[2] + e[4]))
			const bw0 = (x1 - x0) * k, bh0 = (y1 - y0) * k, pad = 0.12 * Math.max(bw0, bh0) + 50 * m.dpr
			// Room around it, in the frame's shape, never closer than 2×; nearly everything means the whole view.
			let w = Math.max(bw0 + 2 * pad, (bh0 + 2 * pad) * W / H, W / 2)
			if (w > W * 0.88) w = W
			const h = w * H / W, mx = (x0 + x1) / 2, my = (y0 + y1) / 2
			const box = { x: Math.min(Math.max((mx + cx0) * k - w / 2, 0), W - w), y: Math.min(Math.max((my + cy0) * k - h / 2, 0), H - h), w }
			const prev = keys.at(-1), when = Math.max(w, prev.t + 0.1)
			if (Math.abs(prev.w - box.w) < W * 0.06 && Math.hypot(prev.x - box.x, prev.y - box.y) < W * 0.05) continue
			// Before the first action, a slow drift toward where it will land, while the agents think.
			if (n === 0 && when > 1.2) keys.push({ t: when, ...Object.fromEntries(['x', 'y', 'w'].map((f) => [f, prev[f] + (box[f] - prev[f]) * 0.35])) })
			keys.push({ ...keys.at(-1), t: when }, { ...box, t: when + Math.min(0.55, (len - when) / 2) })
		}
		if (!name.endsWith('-tall')) x.shots = chosen.length
		if (keys.length === 1 && keys[0].w === W) return `scale=${ow}:${oh}:flags=lanczos`
		// Eased, piecewise, in output time (zoompan's frame count over 30): x, y and width of the crop.
		const ease = (f) => {
			let e = `${keys.at(-1)[f].toFixed(1)}`
			for (let i = keys.length - 2; i >= 0; i--) {
				const a = keys[i], b = keys[i + 1], d = Math.max(b.t - a.t, 1e-3)
				const u = `clip((on/30-${a.t.toFixed(3)})/${d.toFixed(3)},0,1)`
				e = `if(lt(on/30,${b.t.toFixed(3)}),${a[f].toFixed(1)}+(${(b[f] - a[f]).toFixed(1)})*${u}*${u}*(3-2*${u}),${e})`
			}
			return e
		}
		return `zoompan=z='${W}/(${ease('w')})':x='${ease('x')}':y='${ease('y')}':d=1:s=${ow}x${oh}:fps=30`
	}
	let t = 0
	const vert = [], wide = [], cards = []
	for (const [i, x] of parts.entries()) {
		const len = (x.to - x.from) / x.speed
		const trim = (n) => `${input(n)}trim=start=${(x.from + meta[n].offset).toFixed(2)}:end=${(x.to + meta[n].offset).toFixed(2)},setpts=(PTS-STARTPTS)/${x.speed},fps=30`
		if (x.take === 'play') {
			// The game and the board, both at once: stacked for 9:16, side by side for 16:9.
			vert.push(`${trim('play-game')},scale=1080:840:flags=lanczos[g${i}];${trim('play-board')},scale=1080:1080:flags=lanczos[b${i}];[g${i}][b${i}]vstack[v${i}]`)
			wide.push(`${trim('play-game')},scale=1388:1080:flags=lanczos[gw${i}];${trim('play-board-wide')},scale=532:1080:flags=lanczos[bw${i}];[gw${i}][bw${i}]hstack[w${i}]`)
		} else {
			// 16:9 is the board edge to edge; 9:16 is the tall viewer under a title band.
			wide.push(`${trim(x.take)},${camera(x, x.take, 1920, 1080)}[w${i}]`)
			vert.push(`${trim(`${x.take}-tall`)},${camera(x, `${x.take}-tall`, 1080, 1440)},pad=1080:1920:0:300:${BG}[v${i}]`)
		}
		cards.push({ ...x, start: t, stop: t + len })
		t += len
	}
	const on = (c) => `enable='between(t,${c.start.toFixed(2)},${c.stop.toFixed(2)})'`
	const label = (c) => (c.speed === 1 ? 'real time' : `${c.speed}× speed`)
	const text = (s, size, color, x, y, c, box = false) => `drawtext=${ff}text='${esc(s)}':fontsize=${size}:fontcolor=${color}:x=${x}:y=${y}${box ? ':box=1:boxcolor=0x0b1020@0.85:boxborderw=12' : ''}:${on(c)}`
	const vText = cards.flatMap((c) => c.take === 'play' ? [
		text(c.title, 44, 'white', '(w-text_w)/2', 860, c, true),
		text(label(c), 28, '0xd1d5db', 'w-text_w-28', 1870, c, true),
	] : [
		text(c.title, 56, 'white', '(w-text_w)/2', 92, c),
		...(c.sub ? [text(c.sub, 32, '0x9ca3af', '(w-text_w)/2', 180, c)] : []),
		text(label(c), 30, '0x9ca3af', '(w-text_w)/2', 1772, c),
		text('toucan · a canvas you and your agents share', 28, '0x6b7280', '(w-text_w)/2', 1842, c),
	]).join(',')
	// 16:9: a small caption block in a corner, over the picture: the title, what else is happening, and the speed.
	// Beside the game it sits at the foot of the board column.
	const wText = cards.flatMap((c) => {
		const x0 = c.take === 'play' ? 1388 + 24 : 36, big = c.take === 'play' ? 34 : 40
		const lines = [[c.title, big, 'white'], ...(c.sub ? [[c.sub, 24, '0xd1d5db']] : []), [`${label(c)} · toucan`, 22, '0x9ca3af']]
		let y = 1080 - 36
		return lines.reverse().map(([s, size, color]) => (y -= size + 26, text(s, size, color, x0, y, c, true)))
	}).join(',')
	const inputs = names.flatMap((n) => ['-i', join(RAW, `${n}.webm`)])
	const encode = (chains, tag, text, file) => run('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${chains.join(';')};${parts.map((_, i) => `[${tag}${i}]setsar=1[${tag}s${i}]`).join(';')};${parts.map((_, i) => `[${tag}s${i}]`).join('')}concat=n=${parts.length}:v=1:a=0[cat];[cat]${text}[out]`, '-map', '[out]', '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-movflags', '+faststart', file], { maxBuffer: 64 << 20 })
	const base = short ? 'one-more-clip-30s' : 'one-more-clip'
	await encode(vert, 'v', vText, join(OUT, `${base}-9x16.mp4`))
	await encode(wide, 'w', wText, join(OUT, `${base}-16x9.mp4`))
	if (!short) await run('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-2', '-i', join(OUT, `${base}-9x16.mp4`), '-frames:v', '1', '-q:v', '3', join(OUT, 'one-more-clip-poster.jpg')])
	facts[short ? 'cut30' : 'cut'] = { seconds: +t.toFixed(1), parts: cards.map((c) => ({ take: c.take, title: c.title, speed: c.speed, seconds: +(c.stop - c.start).toFixed(1), shots: c.shots ?? 0 })) }
	save()
	console.log(`wrote ${OUT}/${base}-9x16.mp4 and -16x9.mp4 (${t.toFixed(1)} s)`)
}

try {
	if (scenes.some((s) => !s.startsWith('cut'))) {
		// A new design starts from an empty board.
		if (scenes.includes('design')) for (const d of [home, data]) rmSync(d, { recursive: true, force: true }), mkdirSync(d, { recursive: true })
		await startServer()
		// A recording only has device pixels if the browser really has them: emulating DPR alone films 1× into a
		// corner of the 2× frame.
		browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: [`--force-device-scale-factor=${DPR}`] })
	}
	// Whatever an agent ran, none of it may land on your own toucan server: check after every scene.
	const mine = join(homedir(), '.config/toucan/server.json')
	const leaked = () => {
		const d = existsSync(mine) && JSON.parse(readFileSync(mine, 'utf8')).data
		return d && existsSync(join(d, `${canvas}.json`)) ? join(d, `${canvas}.json`) : null
	}
	if (leaked()) throw new Error(`${leaked()} already exists on your own server; move it aside first`)
	for (const s of scenes) {
		console.log(`scene ${s}`)
		await { design, build, play, cut, cut30: () => cut(true) }[s]()
		if (leaked()) throw new Error(`an agent wrote to your own toucan server: ${leaked()}`)
	}
} catch (e) {
	console.error(log.slice(-3000))
	throw e
} finally {
	for (const p of children) if (p.exitCode === null) p.kill()
	await browser?.close()
	server?.kill()
}
