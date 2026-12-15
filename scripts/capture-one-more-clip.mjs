// A showcase for social posts: a person and several agents design, build and play a small original game on one toucan
// board. The game, "One More Clip", is about the paperclip maximiser (an AI asked to make paperclips and never told
// to stop). Nothing is staged:
//
//   design  Sam sketches the stages by hand (Playwright mouse and keyboard) while three agents fill in their parts at
//           once: Claude Code the upgrades, Codex the numbers, another Claude Code the words and the look. Then a
//           reviewer opens comment threads.
//   build   Claude Code writes the game's engine and Codex its pictures, at the same time, from what the board says,
//           marking boxes on the board as they build them.
//   play    a scripted player plays the game through with real clicks while the game's progress is lit on the board.
//   cut     a 9:16 supercut and a 16:9 cut, sped up, with the speed on screen.
//
//   npm run build && [CHROMIUM=…] [CODEX_BIN=…] node scripts/capture-one-more-clip.mjs [design] [build] [play] [cut]
//
// With no scene named, runs all four. Scenes share a working directory (ONE_MORE_CLIP_DIR, default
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
const BOARD = { width: 1080, height: 1080 }, SCREEN = { width: 1080, height: 840 }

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
async function boardPage(name, { person = false } = {}) {
	const context = await browser.newContext({ viewport: BOARD, deviceScaleFactor: 1, recordVideo: { dir: RAW, size: BOARD } })
	await context.addInitScript((n) => localStorage.setItem('toucan.name', n), 'Sam')
	// Chat closed from the start: closing it after load leaves the canvas measured 59px to the left (a toucan bug).
	await context.addInitScript(() => localStorage.setItem('toucan.chat', 'closed'))
	// A screen recording has no mouse pointer, so Sam's is drawn where the real one is.
	if (person) await context.addInitScript(() => addEventListener('DOMContentLoaded', () => {
		const c = document.createElement('div')
		c.innerHTML = '<svg width="24" height="24" viewBox="0 0 22 22"><path d="M3 2l15 7.5-6.5 1.8L8.7 18z" fill="#d92d20" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span style="position:absolute;left:18px;top:16px;background:#d92d20;color:#fff;font:600 13px/1 system-ui,sans-serif;padding:3px 6px;border-radius:4px;white-space:nowrap">Sam</span>'
		Object.assign(c.style, { position: 'fixed', left: '-50px', top: '-50px', zIndex: 2147483647, pointerEvents: 'none' })
		document.body.append(c)
		addEventListener('pointermove', (e) => Object.assign(c.style, { left: `${e.clientX - 3}px`, top: `${e.clientY - 2}px` }), { capture: true, passive: true })
	}))
	const page = await context.newPage()
	await page.goto(`http://127.0.0.1:${port}/?canvas=${canvas}#token=${token}`)
	await page.waitForFunction(() => window.editor && window.toucan, null, { timeout: 30000 })
	await page.waitForTimeout(900)
	await page.addStyleTag({ content: '.tlui-style-panel__wrapper { visibility: hidden !important }' })
	await page.mouse.click(BOARD.width / 2, BOARD.height / 2)
	await page.keyboard.press('Escape')
	return { context, page, name }
}
// Keep the whole board in view as it grows, the way a person zooms out.
const follow = (page, inset = 70) => page.evaluate((inset) => {
	const e = window.editor, b = e.getCurrentPageBounds()
	if (b) e.zoomToBounds(b, { inset, targetZoom: 1, animation: { duration: 700 } })
}, inset)
async function finish({ context, page, name }) {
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
	const board = await boardPage('design', { person: true })
	const { page } = board
	const born = Date.now(), marks = {}, agents = {}, waves = []
	const at = (k) => (marks[k] = +((Date.now() - born) / 1000).toFixed(2))
	// Start close: Sam's one box is most of the view.
	await page.evaluate(() => { window.editor.zoomToBounds({ x: -260, y: -420, w: 760, h: 700 }, { inset: 20, animation: { duration: 0 } }) })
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
	const park = () => page.mouse.move(BOARD.width - 130, BOARD.height - 170, { steps: 8 })
	const find = (re) => page.evaluate((src) => {
		const e = window.editor, t = window.toucan, r = new RegExp(src)
		const s = e.getCurrentPageShapes().find((s) => s.type === 'geo' && r.test(t.text(s).trim()))
		if (!s) return null
		const b = e.getShapePageBounds(s)
		return { text: t.text(s).trim(), x: b.x, y: b.y, w: b.w, h: b.h }
	}, re.source)
	// Room for what the agents add, then fit it all, the way a person zooms out as a board grows.
	const reveal = () => turn(() => follow(page, 90))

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
		at(`${key}-start`)
		const running = Promise.all(roles.map((r) => startAgent({ ...r, prompt: r.cmd[1].find((a) => a.length > 200) }, at, agents)))
		let done = false
		running.then(() => (done = true))
		while (!done) {
			await sleep(4000)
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
			await page.evaluate(([y]) => {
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
		await page.evaluate(([x, y]) => {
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
		await follow(page, 70)
	})
	await sleep(1500)
	at('done')
	await sleep(3000)
	at('end')
	await page.screenshot({ path: join(OUT, 'design-board.png') })
	await finish(board)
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
	const board = await boardPage('build')
	const { page } = board
	const born = Date.now(), marks = {}, agents = {}
	const at = (k) => (marks[k] = +((Date.now() - born) / 1000).toFixed(2))
	await follow(page)
	await sleep(1000)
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
		await sleep(10000)
		await follow(page)
	}
	await page.waitForFunction(() => !document.querySelector('.toucan-agent-status'), null, { timeout: 30000 }).catch(() => {})
	await follow(page)
	await sleep(1500)
	at('done')
	await sleep(2000)
	at('end')
	await page.screenshot({ path: join(OUT, 'build-board.png') })
	await finish(board)
	for (const f of ['index.html', 'scene.js']) if (existsSync(join(GAME, f))) copyFileSync(join(GAME, f), join(OUT, `game-${f}`))
	facts.build = { marks, agents: tidy(agents), files: readdirSync(GAME) }
	save()
}

async function play() {
	if (!existsSync(join(GAME, 'index.html'))) throw new Error('no game yet: run the build scene first')
	const speed = Number(process.env.PLAY_SPEED ?? 40)
	const board = await boardPage('play-board')
	const gctx = await browser.newContext({ viewport: SCREEN, deviceScaleFactor: 1, recordVideo: { dir: RAW, size: SCREEN } })
	const game = await gctx.newPage()
	const errors = []
	game.on('pageerror', (e) => errors.push(String(e)))
	const born = Date.now(), marks = {}
	const at = (k) => (marks[k] = +((Date.now() - born) / 1000).toFixed(2))
	await board.page.evaluate(() => { window.editor.zoomToBounds({ x: -300, y: -350, w: 900, h: 820 }, { inset: 0, animation: { duration: 0 } }) })
	await game.goto(`file://${join(GAME, 'index.html')}?speed=${speed}`)
	await game.waitForFunction(() => window.game, null, { timeout: 15000 })
	at('start')
	// The game tells the board where it has got to: the stage it opens is lit, and the game says so there.
	const light = async (stage, name) => {
		const exact = JSON.stringify(name)
		await run(join(DIR, 'bin', 'One-More-Clip', 'toucan'), ['exec', '-e', `const e = editor, t = toucan; const s = e.getCurrentPageShapes().find((s) => s.type === 'geo' && (t.text(s).trim() === ${exact} || t.text(s).trim().replace(/^\\d+ · /, '') === ${exact})); if (s) e.updateShape({ id: s.id, type: s.type, props: { color: 'yellow', fill: 'solid' } }); return !!s`]).catch(() => {})
		await run(join(DIR, 'bin', 'One-More-Clip', 'toucan'), ['say', `Stage ${stage}: ${name}`]).catch(() => {})
		// The viewer's board follows the game: the stage it has reached, not the whole map.
		await board.page.evaluate((name) => {
			const e = window.editor, t = window.toucan
			const s = e.getCurrentPageShapes().find((s) => s.type === 'geo' && (t.text(s).trim() === name || t.text(s).trim().replace(/^\d+ · /, '') === name))
			if (!s) return
			const b = e.getShapePageBounds(s)
			e.zoomToBounds({ x: b.x - 260, y: b.y - 330, w: b.w + 520, h: 820 }, { inset: 0, animation: { duration: 900 } })
		}, name).catch(() => {})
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
	const gvideo = game.video()
	await gctx.close()
	renameSync(await gvideo.path(), join(RAW, 'play-game.webm'))
	await board.page.screenshot({ path: join(OUT, 'play-board.png') })
	await finish(board)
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
		{ take: 'design', ...span(d, 'done', 'end', 3), title: 'The whole story, on one board', sub: '' },
		{ take: 'build', ...span(b, 'start', 'done', 8), title: 'Then they build it', sub: 'Claude: the engine · Codex: the pictures, at once' },
		{ take: 'play', ...span(p, 'start', 'done', 20), title: 'And it plays like this', sub: '' },
		{ take: 'play', ...span(p, 'done', 'end', 4), title: 'Shall it stop?', sub: '' },
	].filter((x) => x.to - x.from > 0.3)
	let t = 0
	const vert = [], wide = [], cards = []
	for (const [i, x] of parts.entries()) {
		const len = (x.to - x.from) / x.speed
		const trim = (input) => `${input}trim=start=${x.from.toFixed(2)}:end=${x.to.toFixed(2)},setpts=(PTS-STARTPTS)/${x.speed}`
		if (x.take === 'play') {
			// The game over the board, both at once.
			vert.push(`${trim('[3:v]')},scale=1080:840[g${i}];${trim('[2:v]')},scale=1080:1080[b${i}];[g${i}][b${i}]vstack[v${i}]`)
			wide.push(`${trim('[3:v]')},scale=840:-2,pad=1920:1080:0:(1080-ih)/2:color=0x0b1020[gw${i}];${trim('[2:v]')},scale=1080:1080[bw${i}];[gw${i}][bw${i}]overlay=840:0[w${i}]`)
		} else {
			const n = x.take === 'design' ? 0 : 1
			vert.push(`${trim(`[${n}:v]`)},scale=1080:1080,pad=1080:1920:0:420:color=0x0b1020[v${i}]`)
			wide.push(`${trim(`[${n}:v]`)},scale=1080:1080,pad=1920:1080:840:0:color=0x0b1020[w${i}]`)
		}
		cards.push({ ...x, start: t, stop: t + len })
		t += len
	}
	const on = (c) => `enable='between(t,${c.start.toFixed(2)},${c.stop.toFixed(2)})'`
	const label = (c) => (c.speed === 1 ? 'real time' : `${c.speed}× speed`)
	const vText = cards.flatMap((c) => c.take === 'play' ? [
		`drawtext=${ff}text='${esc(c.title)}':fontsize=44:fontcolor=white:box=1:boxcolor=0x0b1020@0.8:boxborderw=14:x=(w-text_w)/2:y=860:${on(c)}`,
		`drawtext=${ff}text='${esc(label(c))}':fontsize=28:fontcolor=0xd1d5db:box=1:boxcolor=0x0b1020@0.8:boxborderw=10:x=w-text_w-28:y=1870:${on(c)}`,
	] : [
		`drawtext=${ff}text='${esc(c.title)}':fontsize=56:fontcolor=white:x=(w-text_w)/2:y=200:${on(c)}`,
		...(c.sub ? [`drawtext=${ff}text='${esc(c.sub)}':fontsize=32:fontcolor=0x9ca3af:x=(w-text_w)/2:y=290:${on(c)}`] : []),
		`drawtext=${ff}text='${esc(label(c))}':fontsize=32:fontcolor=0x9ca3af:x=(w-text_w)/2:y=1600:${on(c)}`,
		`drawtext=${ff}text='toucan · a canvas you and your agents share':fontsize=30:fontcolor=0x6b7280:x=(w-text_w)/2:y=1760:${on(c)}`,
	]).join(',')
	const wText = cards.flatMap((c) => c.take === 'play' ? [
		`drawtext=${ff}text='${esc(c.title)}':fontsize=40:fontcolor=white:box=1:boxcolor=0x0b1020@0.8:boxborderw=12:x=40:y=1000:${on(c)}`,
		`drawtext=${ff}text='${esc(label(c))}':fontsize=26:fontcolor=0xd1d5db:box=1:boxcolor=0x0b1020@0.8:boxborderw=10:x=w-text_w-30:y=1030:${on(c)}`,
	] : [
		`drawtext=${ff}text='${esc(c.title)}':fontsize=48:fontcolor=white:x=60:y=380:${on(c)}`,
		...(c.sub ? [`drawtext=${ff}text='${esc(c.sub)}':fontsize=26:fontcolor=0x9ca3af:x=60:y=460:${on(c)}`] : []),
		`drawtext=${ff}text='${esc(label(c))}':fontsize=28:fontcolor=0x9ca3af:x=60:y=540:${on(c)}`,
		`drawtext=${ff}text='toucan':fontsize=34:fontcolor=0x6b7280:x=60:y=980:${on(c)}`,
	]).join(',')
	const inputs = ['design', 'build', 'play-board', 'play-game'].flatMap((n) => ['-i', join(RAW, `${n}.webm`)])
	const encode = (chains, tag, text, file) => run('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${chains.join(';')};${parts.map((_, i) => `[${tag}${i}]setsar=1[${tag}s${i}]`).join(';')};${parts.map((_, i) => `[${tag}s${i}]`).join('')}concat=n=${parts.length}:v=1:a=0[cat];[cat]${text}[out]`, '-map', '[out]', '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-movflags', '+faststart', file], { maxBuffer: 64 << 20 })
	const base = short ? 'one-more-clip-30s' : 'one-more-clip'
	await encode(vert, 'v', vText, join(OUT, `${base}-9x16.mp4`))
	await encode(wide, 'w', wText, join(OUT, `${base}-16x9.mp4`))
	if (!short) await run('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-2', '-i', join(OUT, `${base}-9x16.mp4`), '-frames:v', '1', '-q:v', '3', join(OUT, 'one-more-clip-poster.jpg')])
	facts[short ? 'cut30' : 'cut'] = { seconds: +t.toFixed(1), parts: cards.map((c) => ({ take: c.take, title: c.title, speed: c.speed, seconds: +(c.stop - c.start).toFixed(1) })) }
	save()
	console.log(`wrote ${OUT}/${base}-9x16.mp4 and -16x9.mp4 (${t.toFixed(1)} s)`)
}

try {
	if (scenes.some((s) => !s.startsWith('cut'))) {
		// A new design starts from an empty board.
		if (scenes.includes('design')) for (const d of [home, data]) rmSync(d, { recursive: true, force: true }), mkdirSync(d, { recursive: true })
		await startServer()
		browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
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
