// Records several agents and a person working on one board at the same time, for the docs site and social posts.
// Nothing is staged. The person's part is mouse and keyboard in the browser, driven by Playwright. Each agent is a real
// agent CLI run as shipped: Codex (`codex exec`) and Claude Code (`claude -p`), each told its part of the job and
// pointed at the canvas by name, using the toucan CLI. They and the person edit at once. The take is cut sped up,
// with the speed shown on screen. What each agent did and said is kept in website/work/ensemble/take.json.
//
//   npm run build && [CHROMIUM=/usr/bin/chromium] [CODEX_BIN=…] node scripts/capture-ensemble.mjs [--no-review]
//
// Needs a signed-in `codex` and `claude` on PATH (they run under your own HOME, so their sign-ins work; toucan's
// server gets a throwaway HOME and data directory), ffmpeg, and Chromium. Spends usage on both agents.
// Writes website/site/assets/home/ensemble.mp4 (+ .jpg poster) and website/work/ensemble/.
import { execFile, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('build the app first: npm run build')
const review = !process.argv.includes('--no-review')
const { chromium } = await import('playwright-core')
const run = promisify(execFile)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const SITE = join(ROOT, 'website/site/assets/home'), WORK = join(ROOT, 'website/work/ensemble')
mkdirSync(SITE, { recursive: true })
mkdirSync(WORK, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'toucan-ensemble-home-')), data = mkdtempSync(join(tmpdir(), 'toucan-ensemble-data-')), work = mkdtempSync(join(tmpdir(), 'toucan-ensemble-'))
const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
})
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('TOUCAN_')))
const env = { ...clean, HOME: home, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), platform() === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright') }
delete env.XDG_CONFIG_HOME
const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
server.stdout.on('data', (d) => (log += d))
server.stderr.on('data', (d) => (log += d))
for (let i = 0; i < 80 && !existsSync(join(home, '.config/toucan/server.json')); i++) await sleep(100)
await sleep(500)
const token = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8')).token
const cli = async (...a) => (await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), ...a], { env, cwd: ROOT, maxBuffer: 64 << 20 })).stdout

// The agents run under the real HOME (their sign-ins live there). Each gets its own `toucan` on PATH: this checkout,
// with this server, canvas and name baked in, because an agent's shell may not pass every variable through (Codex
// drops ones named like *TOKEN*), and a toucan that can't see TOUCAN_URL would talk to your own server instead.
const canvas = 'delivery'
const agentEnv = (name) => {
	const bin = join(work, `bin-${name}`)
	mkdirSync(bin, { recursive: true })
	const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`
	writeFileSync(join(bin, 'toucan'), `#!/bin/sh\nexport TOUCAN_URL=${q(`http://127.0.0.1:${port}`)} TOUCAN_TOKEN=${q(token)} TOUCAN_CANVAS=${q(canvas)} TOUCAN_AGENT=${q(name)}\nexec ${q(process.execPath)} ${q(join(ROOT, 'bin/toucan.mjs'))} "$@"\n`)
	chmodSync(join(bin, 'toucan'), 0o755)
	return { ...clean, PATH: `${bin}:${process.env.CODEX_BIN ? `${dirname(process.env.CODEX_BIN)}:` : ''}${process.env.PATH}`, TOUCAN_URL: `http://127.0.0.1:${port}`, TOUCAN_TOKEN: token, TOUCAN_CANVAS: canvas, TOUCAN_AGENT: name }
}

const W = 1280, H = 800
const marks = {}, agents = {}
let browser, born = 0
const at = (label) => (marks[label] = (Date.now() - born) / 1000)

const BRIEF = (name, others, part) => `You are ${name}, working on the toucan canvas "${canvas}" at the same time as Sam (a person, in the browser) and ${others}. ` +
	`The toucan CLI is on PATH and already pointed at the canvas. Start with \`toucan guide collaboration\` and \`toucan summary\`. ` +
	`Before each change, tell people what you're about to do with \`toucan say "…" --at KEY\`. Leave shapes you didn't make alone, even if they move or change while you work: others are editing too. ` +
	`Your part: ${part} When you're done, run \`toucan describe\` to check your part reads well, then stop with one sentence on what you did.`
const AGENTS = [
	{
		name: 'Codex', delay: 0,
		cmd: (prompt) => ['codex', ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '-c', 'sandbox_workspace_write.network_access=true', '-c', 'model_reasoning_effort="low"', prompt]],
		prompt: BRIEF('Codex', 'Claude (another agent)', 'the backend behind the box labelled "Orders API": payments, courier dispatch, restaurant notifications and the orders database, about six boxes, drawn below that box and connected to it with `toucan draw`.'),
	},
	{
		name: 'Claude', delay: 4000,
		cmd: (prompt) => ['claude', ['-p', prompt, '--allowedTools', 'Bash(toucan:*)', 'Bash(toucan *)', '--strict-mcp-config', '--model', 'sonnet']],
		prompt: BRIEF('Claude', 'Codex (another agent)', 'the customer journey behind the box labelled "Customer app": browse restaurants, build a basket, check out, track the order, rate it, about five steps, drawn below that box and connected to it with `toucan draw`.'),
	},
	...(review ? [{
		name: 'Reviewer', delay: 70000,
		cmd: (prompt) => ['claude', ['-p', prompt, '--allowedTools', 'Bash(toucan:*)', 'Bash(toucan *)', '--strict-mcp-config', '--model', 'sonnet']],
		prompt: BRIEF('Reviewer', 'Codex and Claude (two other agents, still drawing)', 'review the board as it stands and raise the two riskiest gaps (say, a payment that fails, or no courier accepting) as comment threads on the shapes they concern, with `toucan threads new "…" --on KEY`. Don\'t draw.'),
	}] : []),
]

function startAgent(a) {
	const [file, args] = a.cmd(a.prompt)
	const rec = (agents[a.name] = { cli: file, prompt: a.prompt, start: null, end: null, out: '' })
	return new Promise((done) => setTimeout(() => {
		rec.start = at(`${a.name}-start`)
		const p = spawn(file, args, { cwd: work, env: agentEnv(a.name), stdio: ['ignore', 'pipe', 'pipe'] })
		p.stdout.on('data', (d) => (rec.out += d))
		p.stderr.on('data', (d) => (rec.err = ((rec.err ?? '') + d).slice(-4000)))
		const kill = setTimeout(() => p.kill(), 10 * 60000)
		p.on('close', (code) => (clearTimeout(kill), (rec.code = code), (rec.end = at(`${a.name}-end`)), done()))
	}, a.delay))
}

try {
	await cli('new', canvas, '--title', 'Food delivery')
	browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
	const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: work, size: { width: W, height: H } } })
	await context.addInitScript(() => localStorage.setItem('toucan.name', 'Sam'))
	// A screen recording has no mouse pointer, so Sam's is drawn where the real one is: it follows the pointer events
	// Playwright sends, and does nothing else.
	await context.addInitScript(() => addEventListener('DOMContentLoaded', () => {
		const c = document.createElement('div')
		c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 7.5-6.5 1.8L8.7 18z" fill="#d92d20" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span style="position:absolute;left:18px;top:16px;background:#d92d20;color:#fff;font:600 12px/1 system-ui,sans-serif;padding:3px 6px;border-radius:4px;white-space:nowrap">Sam</span>'
		Object.assign(c.style, { position: 'fixed', left: '-50px', top: '-50px', zIndex: 2147483647, pointerEvents: 'none' })
		document.body.append(c)
		addEventListener('pointermove', (e) => Object.assign(c.style, { left: `${e.clientX - 3}px`, top: `${e.clientY - 2}px` }), { capture: true, passive: true })
	}))
	const page = await context.newPage()
	born = Date.now()
	await page.goto(`http://127.0.0.1:${port}/?canvas=${canvas}#token=${token}`)
	await page.waitForFunction(() => window.editor && window.toucan, null, { timeout: 30000 })
	await page.waitForTimeout(900)
	await page.addStyleTag({ content: '.tlui-style-panel__wrapper { visibility: hidden !important }' })
	const hide = page.getByRole('button', { name: 'Hide chat' })
	if (await hide.isVisible().catch(() => false)) await hide.click()
	await page.evaluate(() => { window.editor.setCamera({ x: 120, y: 160, z: 1 }, { immediate: true }) })
	await sleep(400)

	// ---- a person's hands (one at a time: the camera never moves under a drag) ---------------------------------------
	let hands = Promise.resolve()
	const turn = (f) => (hands = hands.then(f, f))
	const toScreen = (x, y) => page.evaluate(([x, y]) => window.editor.pageToScreen({ x, y }), [x, y])
	const drag = async (from, to, steps = 14) => {
		await page.mouse.move(from.x, from.y, { steps: 6 })
		await page.mouse.down()
		await page.mouse.move(to.x, to.y, { steps })
		await page.mouse.up()
		await sleep(150)
	}
	const box = async (x, y, w, h, label) => {
		await page.keyboard.press('r')
		await drag(await toScreen(x, y), await toScreen(x + w, y + h))
		await page.keyboard.press('Enter')
		await sleep(350)
		await page.keyboard.type(label, { delay: 45 })
		await page.keyboard.press('Escape')
		await page.keyboard.press('Escape')
		await sleep(200)
	}
	const arrow = async (a, b) => {
		await page.keyboard.press('a')
		await drag(await toScreen(a.x, a.y), await toScreen(b.x, b.y))
		await page.keyboard.press('Escape')
		await sleep(150)
	}
	// Where a box with this label is now, wherever the agents have moved things.
	const find = (re) => page.evaluate((src) => {
		const e = window.editor, t = window.toucan, r = new RegExp(src, 'i')
		const s = e.getCurrentPageShapes().find((s) => s.type === 'geo' && r.test(t.text(s)))
		if (!s) return null
		const b = e.getShapePageBounds(s)
		return { id: s.id, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h }
	}, re.source)
	const rename = async (re, text) => {
		const b = await find(re)
		if (!b) return false
		const p = await toScreen(b.x, b.y)
		await page.keyboard.press('Escape')
		await page.mouse.move(p.x, p.y, { steps: 10 })
		await page.mouse.click(p.x, p.y)
		await sleep(250)
		const picked = await page.evaluate(() => window.editor.getSelectedShapeIds())
		if (picked.length !== 1 || picked[0] !== b.id) return false
		await page.keyboard.press('Enter')
		await sleep(350)
		await page.keyboard.press('ControlOrMeta+a')
		await page.keyboard.type(text, { delay: 45 })
		await page.keyboard.press('Escape')
		await page.keyboard.press('Escape')
		await sleep(200)
		return true
	}
	// Keep the whole board in view as it grows, the way a person zooms out.
	const follow = () => page.evaluate(() => {
		const e = window.editor, b = e.getCurrentPageBounds()
		if (b) e.zoomToBounds(b, { inset: 90, targetZoom: 1, animation: { duration: 700 } })
	})

	// Sam sketches the idea.
	at('sketch')
	const S = { customer: [0, 0, 180, 76], orders: [330, 0, 180, 76], restaurant: [660, 0, 200, 76] }
	await box(...S.customer, 'Customer app')
	await box(...S.orders, 'Orders API')
	await box(...S.restaurant, 'Restaurant tablet')
	await arrow({ x: 90, y: 38 }, { x: 420, y: 38 })
	await arrow({ x: 420, y: 38 }, { x: 760, y: 38 })
	await page.mouse.move(W - 110, H / 2, { steps: 8 }) // out of the way, label still on screen
	at('sketched')

	// Everyone at once.
	const running = Promise.all(AGENTS.map(startAgent))
	let done = false
	running.then(() => (done = true))
	const sam = (async () => {
		await sleep(25000)
		// Sam keeps going: a courier app, wired to the API, and a rename.
		await turn(async () => {
			const o = await find(/Orders API/), r = await find(/Restaurant/)
			const base = r ? { x: r.x + r.w / 2 + 40, y: r.y - r.h / 2 - 170 } : { x: 900, y: -170 }
			// Make room first, as a person scrolls before drawing somewhere new.
			await page.evaluate(([x, y]) => {
				const e = window.editor, b = e.getCurrentPageBounds()
				const l = Math.min(b.x, x), t = Math.min(b.y, y), rr = Math.max(b.maxX, x + 170), bb = Math.max(b.maxY, y + 70)
				e.zoomToBounds({ x: l, y: t, w: rr - l, h: bb - t }, { inset: 110, targetZoom: 1, animation: { duration: 600 } })
			}, [base.x, base.y]).then(() => {})
			await sleep(900)
			await box(base.x, base.y, 170, 70, 'Courier app')
			if (o) await arrow({ x: o.x + 30, y: o.y - o.h / 2 + 14 }, { x: base.x + 30, y: base.y + 40 })
			at('courier')
		})
		await sleep(30000)
		await turn(async () => {
			if (await rename(/Restaurant tablet/, 'Restaurant app')) at('renamed')
		})
	})()
	// Zoom out as the board grows, between Sam's moves.
	while (!done) {
		await sleep(6000)
		await turn(follow)
	}
	await sam
	await page.waitForFunction(() => !document.querySelector('.toucan-agent-status'), null, { timeout: 30000 }).catch(() => {})
	await turn(async () => {
		await page.evaluate(() => { window.editor.selectNone() })
		await follow()
	})
	await sleep(1200)
	at('done')
	if (review) {
		// Sam opens the reviewer's threads.
		const threads = page.getByRole('button', { name: /^Threads/ })
		const b = await threads.boundingBox().catch(() => null)
		if (b) {
			await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 16 })
			await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
			await sleep(2500)
		}
	}
	await sleep(3000)
	at('end')
	await page.screenshot({ path: join(WORK, 'final.png') })
	const video = page.video()
	await context.close()
	const raw = await video.path()
	const take = {
		marks,
		agents: Object.fromEntries(Object.entries(agents).map(([k, v]) => [k, { cli: v.cli, code: v.code, seconds: v.end - v.start, prompt: v.prompt, said: v.out.trim().split('\n').slice(-6).join('\n'), err: v.code ? v.err : undefined }])),
		threads: JSON.parse(await cli('--canvas', canvas, 'threads', '--json').catch(() => '[]')),
		describe: await cli('--canvas', canvas, 'describe').catch(() => ''),
	}
	writeFileSync(join(WORK, 'take.json'), JSON.stringify(take, null, 2) + '\n')
	console.log(JSON.stringify({ marks, agents: Object.fromEntries(Object.entries(take.agents).map(([k, v]) => [k, { code: v.code, seconds: v.seconds, said: v.said }])) }, null, 2))
	await cut(raw)
} catch (e) {
	console.error(log.slice(-3000))
	for (const [k, v] of Object.entries(agents)) console.error(k, v.code, (v.err ?? '').slice(-800))
	throw e
} finally {
	await browser?.close()
	server.kill()
	rmSync(home, { recursive: true, force: true })
	rmSync(data, { recursive: true, force: true })
}

/** The take as it happened, sped up, with a band under it saying what's going on and how fast it plays. */
async function cut(raw) {
	const m = marks
	const parts = [
		{ from: Math.max(0, m.sketch - 0.3), to: m.sketched, speed: 2, caption: 'Sam sketches the idea' },
		{ from: m.sketched, to: m.done, speed: 5, caption: `Sam keeps editing while Codex and Claude${review ? ', then a reviewer,' : ''} work on it` },
		{ from: m.done, to: m.end, speed: 1, caption: review ? 'One board: everyone\u2019s work, and the reviewer\u2019s questions' : 'One board, everyone\u2019s work' },
	].filter((p) => p.to - p.from > 0.2)
	const font = (await run('fc-match', ['-f', '%{file}', 'sans:bold']).catch(() => ({ stdout: '' }))).stdout.trim()
	const esc = (s) => s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019').replace(/,/g, '\\,')
	const ff = font ? `fontfile=${font}:` : ''
	let t = 0
	const chains = [], captions = []
	parts.forEach((p, i) => {
		const len = (p.to - p.from) / p.speed
		chains.push(`[0:v]trim=start=${p.from.toFixed(2)}:end=${p.to.toFixed(2)},setpts=(PTS-STARTPTS)/${p.speed}[p${i}]`)
		captions.push({ text: p.caption, speed: p.speed, from: t, to: t + len })
		t += len
	})
	const band = 72
	const draw = captions.flatMap((c) => {
		const on = `enable='between(t,${c.from.toFixed(2)},${c.to.toFixed(2)})'`
		return [
			`drawtext=${ff}text='${esc(c.text)}':fontsize=30:fontcolor=white:x=32:y=h-${band / 2}-text_h/2:${on}`,
			`drawtext=${ff}text='${c.speed === 1 ? 'real time' : `${c.speed}× speed`}':fontsize=24:fontcolor=0x9ca3af:x=w-text_w-32:y=h-${band / 2}-text_h/2:${on}`,
		]
	}).join(',')
	const graph = `${chains.join(';')};${parts.map((_, i) => `[p${i}]`).join('')}concat=n=${parts.length}:v=1:a=0[cat];[cat]pad=iw:ih+${band}:0:0:color=0x111827,${draw}[out]`
	const mp4 = join(SITE, 'ensemble.mp4')
	await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-filter_complex', graph, '-map', '[out]', '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', mp4], { maxBuffer: 64 << 20 })
	// The poster is the busy board just before everyone's done: every agent's work on it and the reviewer's markers.
	const busy = captions.find((c) => c.speed === 5) ?? captions[0]
	await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', Math.max(0, busy.to - 0.5).toFixed(2), '-i', mp4, '-frames:v', '1', '-q:v', '3', join(SITE, 'ensemble.jpg')])
	console.log(`wrote ${mp4} (${(readFileSync(mp4).length / 1e6).toFixed(1)} MB, ${t.toFixed(1)} s)`)
	for (const f of readdirSync(work)) if (f.endsWith('.webm')) rmSync(join(work, f))
}
