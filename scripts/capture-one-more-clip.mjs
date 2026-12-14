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
const SCENES = ['design', 'build', 'play', 'cut']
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
const PITCH = '"One More Clip" is a small incremental browser game about the paperclip maximiser: an AI asked to make paperclips and never told to stop. Each stage zooms the picture out, from a desk to the sky.'
const brief = (name, others, part, extra = '') => `You are ${name}, working on the toucan canvas "${canvas}" at the same time as ${others}. ${PITCH} ${ORIGINAL} ` +
	'The toucan CLI is on PATH and already pointed at the canvas. Start with `toucan guide collaboration` and `toucan summary`. ' +
	'You may write scratch files (draw specs) in your working directory. Before each change, tell people what you are about to do with `toucan say "…" --at KEY`. Leave shapes you didn\'t make alone, even if they move or change while you work: others are editing too. ' +
	`Your part: ${part} ${extra}When you're done, run \`toucan describe\` to check your part reads well, then stop with one sentence on what you did.`

const children = new Set()
function startAgent(a, at, record) {
	const [file, args] = a.cmd
	const rec = (record[a.name] = { cli: file, prompt: a.prompt, out: '' })
	return new Promise((done) => setTimeout(() => {
		rec.start = at(`${a.name}-start`)
		const p = spawn(file, args, { cwd: a.cwd ?? DIR, env: agentEnv(a.name), stdio: ['ignore', 'pipe', 'pipe'] })
		children.add(p)
		p.stdout.on('data', (d) => (rec.out += d))
		p.stderr.on('data', (d) => (rec.err = ((rec.err ?? '') + d).slice(-4000)))
		const kill = setTimeout(() => p.kill(), a.limit ?? 15 * 60000)
		p.on('close', (code) => (clearTimeout(kill), (rec.code = code), (rec.end = at(`${a.name}-end`)), done()))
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
const STAGES = ['1 · Desk', '2 · Office', '3 · City', '4 · Planet', '5 · Sky', '6 · Stop?']

async function design() {
	await cli('new', canvas, '--title', 'One More Clip').catch(() => {})
	const board = await boardPage('design', { person: true })
	const { page } = board
	const born = Date.now(), marks = {}, agents = {}
	const at = (k) => (marks[k] = +((Date.now() - born) / 1000).toFixed(2))
	// Frame where the spine will go, so every box Sam draws is on screen.
	await page.evaluate(() => { window.editor.zoomToBounds({ x: -40, y: -300, w: 1460, h: 900 }, { inset: 20, animation: { duration: 0 } }) })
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
		await page.keyboard.type(label, { delay: 40 })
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
		await page.keyboard.type(text, { delay: 22 })
		await page.keyboard.press('Escape')
		await page.keyboard.press('Escape')
		await sleep(150)
		if ((await count()) <= before) throw new Error(`Sam's note "${text}" didn't land`)
	}

	// Sam sketches the spine: five stages, each zooming out.
	at('sketch')
	const W = 170, GAP = 60
	for (let i = 0; i < STAGES.length; i++) await box(i * (W + GAP), 0, W, 80, STAGES[i])
	for (let i = 0; i < STAGES.length - 1; i++) await arrow({ x: i * (W + GAP) + W / 2, y: 40 }, { x: (i + 1) * (W + GAP) + W / 2, y: 40 })
	await note(0, -260, 'One More Clip: an AI is asked to make paperclips and nobody tells it to stop. Each stage zooms out.')
	await page.mouse.move(BOARD.width - 120, BOARD.height - 160, { steps: 8 })
	at('sketched')

	const roles = [
		{ name: 'Designer', cwd: scratch('designer'), cmd: claude(brief('Designer (Claude Code)', 'Sam (a person, in the browser) and two other agents, Economist and Writer', 'the upgrades. Sam drew six stage boxes in a row, 1 · Desk to 6 · Stop?. Under each of the first five, draw what the player can buy in that stage: three upgrades in a column directly below that stage box (same x), connected to it, each with a short name and a one-line effect in `detail`. Under 6 · Stop? draw the ending as two choices. Use one `toucan draw` per stage with `--prefix` so keys never clash, and move each column under its stage box if it lands elsewhere. Keep the columns compact: they must end within 450 units below the stage row.')) },
		{ name: 'Economist', delay: 5000, cmd: codex('Economist', brief('Economist (Codex)', 'Sam (a person, in the browser) and two other agents, Designer and Writer', 'the numbers. Decide the resources, what each stage costs to open, how costs grow and what a click is worth, so a full playthrough takes about 20 minutes at normal speed and can be finished by always buying the first thing you can afford. Draw it as one compact table (at most six rows and three columns, a few words per cell) in a frame titled "Numbers", placed below the upgrade columns on the right half of the board, starting about 550 units below the stage row. Not to the right of the stages: the board has to stay roughly square.'), DIR) },
		{ name: 'Writer', delay: 9000, cwd: scratch('writer'), cmd: claude(brief('Writer (Claude Code)', 'Sam (a person, in the browser) and two other agents, Designer and Economist', 'the words and the look. Above each stage box, add one sticky note with the line the game shows when that stage opens (under 12 words, dry and a little ominous, your own words). Then draw a small frame titled "Look" below the upgrade columns on the left half of the board, starting about 550 units below the stage row, with one box per stage saying what the picture shows and its two main colours. Not to the left of the stages: the board has to stay roughly square.')) },
		{ name: 'Reviewer', delay: 120000, cmd: codex('Reviewer', brief('Reviewer (Codex)', 'Sam and three other agents still at work', 'review the board as it stands and raise the two most important gaps (pacing, a stage with nothing to do, an ending) as comment threads on the shapes they concern, with `toucan threads new "…" --on KEY`. Do not draw.'), DIR) },
	]
	const running = Promise.all(roles.map((r) => startAgent({ ...r, prompt: r.cmd[1].find((a) => a.length > 200) }, at, agents)))
	let done = false
	running.then(() => (done = true))
	const sam = (async () => {
		await sleep(40000)
		// Sam adds a thought about the ending while they work.
		await turn(async () => {
			const last = (STAGES.length - 1) * (W + GAP)
			await page.evaluate(([x]) => {
				const e = window.editor, b = e.getCurrentPageBounds()
				const l = Math.min(b.x, -40), r = Math.max(b.maxX, x), t = Math.min(b.y, -320)
				e.zoomToBounds({ x: l, y: t, w: r - l, h: Math.max(b.maxY, 500) - t }, { inset: 60, targetZoom: 1, animation: { duration: 600 } })
			}, [last + W + 40])
			await sleep(800)
			await note(last + 10, -330, 'Let the player choose to stop. Or not.')
			at('ending')
		})
	})()
	while (!done) {
		await sleep(7000)
		await turn(() => follow(page))
	}
	await sam
	await page.waitForFunction(() => !document.querySelector('.toucan-agent-status'), null, { timeout: 30000 }).catch(() => {})
	await turn(async () => {
		await page.evaluate(() => { window.editor.selectNone() })
		await follow(page)
	})
	await sleep(1500)
	at('done')
	await sleep(2500)
	at('end')
	await page.screenshot({ path: join(OUT, 'design-board.png') })
	await finish(board)
	facts.design = { marks, agents: tidy(agents), threads: await cli('--canvas', canvas, 'threads').catch(() => '') }
	save()
}

async function build() {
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
		{ name: 'Engine', cwd: GAME, limit: 30 * 60000, cmd: claude(brief('Engine (Claude Code)', 'Sam and another agent, Artist (Codex), who is writing scene.js right now', `build index.html for the game the board describes: its stages, upgrades, numbers and lines, and the ending in "6 · Stop?" if Sam drew one. Read it with \`toucan describe\`, \`toucan graph\`, \`toucan notes --all\` and \`toucan threads\`. ${contract}As you finish each stage's upgrades in code, colour their boxes on the board green (\`toucan exec\`, e.g. \`toucan.node(key, { color: 'green', fill: 'semi' })\`) so people can watch the build. Check the file parses with node before you stop.`), { model: 'opus', node: true }) },
		{ name: 'Artist', cwd: GAME, delay: 5000, limit: 30 * 60000, cmd: codex('Artist', brief('Artist (Codex)', 'Sam and another agent, Engine (Claude Code), who is writing index.html right now', `write scene.js: the pictures for each stage the board describes, from the "Look" frame and the stage boxes. Each stage zooms further out (a desk, an office, a city, a planet, the sky) and the clips visibly pile up as state.clips grows; animate with t. Pure canvas 2D drawing, no images or libraries. ${contract}As you finish each stage's picture, colour that stage's "Look" box on the board green (\`toucan exec\`, e.g. \`toucan.node(key, { color: 'green', fill: 'semi' })\`). Check the file parses with node before you stop.`), GAME) },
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
	await follow(board.page)
	await game.goto(`file://${join(GAME, 'index.html')}?speed=${speed}`)
	await game.waitForFunction(() => window.game, null, { timeout: 15000 })
	at('start')
	// The game tells the board where it has got to: the stage it opens is lit, and the game says so there.
	const light = async (stage, name) => {
		const label = STAGES[stage - 1] ?? '6 · Stop?'
		await run(join(DIR, 'bin', 'One-More-Clip', 'toucan'), ['exec', '-e', `const e = editor, t = toucan; const s = e.getCurrentPageShapes().find((s) => s.type === 'geo' && t.text(s).trim() === ${JSON.stringify(label)}); if (s) e.updateShape({ id: s.id, type: s.type, props: { color: 'yellow', fill: 'solid' } }); return !!s`]).catch(() => {})
		await run(join(DIR, 'bin', 'One-More-Clip', 'toucan'), ['say', `Stage ${stage}: ${name}`]).catch(() => {})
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
		const stop = game.getByRole('button', { name: /^stop/i })
		if (await stop.count() && await stop.first().isEnabled().catch(() => false) && s.stage >= 6) await stop.first().click().catch(() => {})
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
async function cut() {
	const font = (await run('fc-match', ['-f', '%{file}', 'sans:bold']).catch(() => ({ stdout: '' }))).stdout.trim()
	const ff = font ? `fontfile=${font}:` : ''
	const esc = (s) => s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019').replace(/,/g, '\\,').replace(/%/g, '\\%')
	const d = facts.design.marks, b = facts.build.marks, p = facts.play.marks
	// The speed of each part is whatever brings it near its target length, rounded so the label stays honest.
	const span = (m, from, to, target) => ({ from: m[from], to: m[to], speed: Math.max(1, Math.round((m[to] - m[from]) / target)) })
	// Each part: which raw take, which span of it, how fast, and what the card says.
	const parts = [
		{ take: 'design', ...span(d, 'sketch', 'sketched', 6), title: 'Sam sketches a game', sub: 'by hand, on a toucan board' },
		{ take: 'design', ...span(d, 'sketched', 'done', 18), title: 'Three agents design it with Sam', sub: 'Claude: upgrades · Codex: numbers · Claude: words and look' },
		{ take: 'design', ...span(d, 'done', 'end', 4), title: 'One board, everyone\u2019s part', sub: 'and a reviewer\u2019s questions' },
		{ take: 'build', ...span(b, 'start', 'done', 15), title: 'Two agents build it from the board', sub: 'Claude writes the engine, Codex the pictures, at once' },
		{ take: 'play', ...span(p, 'start', 'done', 20), title: 'Then we played it', sub: 'the game lights its stage on the board' },
		{ take: 'play', ...span(p, 'done', 'end', 4), title: 'Shall it stop? This time, it did.', sub: '' },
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
		`drawtext=${ff}text='${esc(c.sub)}':fontsize=32:fontcolor=0x9ca3af:x=(w-text_w)/2:y=290:${on(c)}`,
		`drawtext=${ff}text='${esc(label(c))}':fontsize=32:fontcolor=0x9ca3af:x=(w-text_w)/2:y=1600:${on(c)}`,
		`drawtext=${ff}text='toucan · a canvas you and your agents share':fontsize=30:fontcolor=0x6b7280:x=(w-text_w)/2:y=1760:${on(c)}`,
	]).join(',')
	const wText = cards.flatMap((c) => c.take === 'play' ? [
		`drawtext=${ff}text='${esc(c.title)}':fontsize=40:fontcolor=white:box=1:boxcolor=0x0b1020@0.8:boxborderw=12:x=40:y=1000:${on(c)}`,
		`drawtext=${ff}text='${esc(label(c))}':fontsize=26:fontcolor=0xd1d5db:box=1:boxcolor=0x0b1020@0.8:boxborderw=10:x=w-text_w-30:y=1030:${on(c)}`,
	] : [
		`drawtext=${ff}text='${esc(c.title)}':fontsize=48:fontcolor=white:x=60:y=380:${on(c)}`,
		`drawtext=${ff}text='${esc(c.sub)}':fontsize=26:fontcolor=0x9ca3af:x=60:y=460:${on(c)}`,
		`drawtext=${ff}text='${esc(label(c))}':fontsize=28:fontcolor=0x9ca3af:x=60:y=540:${on(c)}`,
		`drawtext=${ff}text='toucan':fontsize=34:fontcolor=0x6b7280:x=60:y=980:${on(c)}`,
	]).join(',')
	const inputs = ['design', 'build', 'play-board', 'play-game'].flatMap((n) => ['-i', join(RAW, `${n}.webm`)])
	const encode = (chains, tag, text, file) => run('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${chains.join(';')};${parts.map((_, i) => `[${tag}${i}]setsar=1[${tag}s${i}]`).join(';')};${parts.map((_, i) => `[${tag}s${i}]`).join('')}concat=n=${parts.length}:v=1:a=0[cat];[cat]${text}[out]`, '-map', '[out]', '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-movflags', '+faststart', file], { maxBuffer: 64 << 20 })
	await encode(vert, 'v', vText, join(OUT, 'one-more-clip-9x16.mp4'))
	await encode(wide, 'w', wText, join(OUT, 'one-more-clip-16x9.mp4'))
	await run('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-2', '-i', join(OUT, 'one-more-clip-9x16.mp4'), '-frames:v', '1', '-q:v', '3', join(OUT, 'one-more-clip-poster.jpg')])
	facts.cut = { seconds: +t.toFixed(1), parts: cards.map((c) => ({ take: c.take, title: c.title, speed: c.speed, seconds: +(c.stop - c.start).toFixed(1) })) }
	save()
	console.log(`wrote ${OUT}/one-more-clip-9x16.mp4 and -16x9.mp4 (${t.toFixed(1)} s)`)
}

try {
	if (scenes.some((s) => s !== 'cut')) {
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
		await { design, build, play, cut }[s]()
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
