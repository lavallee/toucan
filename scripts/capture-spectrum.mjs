// Records the homepage's "who draws?" spectrum from a running toucan: one checkout flow, three ways of sharing the work.
// Nothing is mocked. The person's part is mouse and keyboard in the browser (driven by Playwright), and the agent's
// part is real turns of the built-in Codex chat, so this needs a Codex sign-in and spends usage. What each turn did is
// kept in website/work/spectrum.json.
//
//   npm run build && [CHROMIUM=/usr/bin/chromium] node scripts/capture-spectrum.mjs [--only tune,draft]
//
// Needs CODEX_BIN when `codex` on PATH is a shim that resolves through $HOME (the capture uses a throwaway HOME).
// Writes website/site/assets/home/spectrum-*.jpg.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
const OUT = join(ROOT, 'website/site/assets/home')
mkdirSync(OUT, { recursive: true })
const FACTS = join(ROOT, 'website/work/spectrum.json')
const facts = existsSync(FACTS) ? JSON.parse(readFileSync(FACTS, 'utf8')) : {}

const { chromium } = await import('playwright-core')
const home = mkdtempSync(join(tmpdir(), 'toucan-spectrum-home-')), data = mkdtempSync(join(tmpdir(), 'toucan-spectrum-data-'))
const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
})
const env = { ...process.env, HOME: home, CODEX_HOME: process.env.CODEX_HOME ?? join(homedir(), '.codex'), PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), platform() === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright') }
// A version manager's shim may not run under a throwaway HOME: CODEX_BIN names the real binary, whose directory goes first.
if (process.env.CODEX_BIN) env.PATH = `${dirname(process.env.CODEX_BIN)}:${env.PATH}`
for (const k of ['TOUCAN_URL', 'TOUCAN_CANVAS', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete env[k]
const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { cwd: ROOT, env, stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 1200))
const run = promisify(execFile)
const cli = async (...a) => (await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), ...a], { env, cwd: ROOT, maxBuffer: 64 << 20 })).stdout
const token = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8')).token
// CHROMIUM points at a system browser when Playwright's own download is missing.
const browser = await chromium.launch({ env, executablePath: process.env.CHROMIUM || undefined }).catch((err) => (server.kill(), Promise.reject(err)))
// A smaller window than the tour's, so the labels stay readable at homepage size.
const page = await browser.newPage({ viewport: { width: 1180, height: 720 }, deviceScaleFactor: 1.5 })
await page.goto(`http://127.0.0.1:${port}/#token=${token}`)
await page.waitForTimeout(400)
const sleep = (ms) => page.waitForTimeout(ms)

async function open(canvas) {
	await page.goto(`http://127.0.0.1:${port}/?canvas=${canvas}`)
	await page.waitForFunction(() => window.editor && window.toucan, null, { timeout: 30000 })
	await sleep(900)
	await page.addStyleTag({ content: '.tlui-style-panel__wrapper { visibility: hidden !important }' }).catch(() => {})
	await chat(false)
}
async function chat(show) {
	const btn = page.getByRole('button', { name: show ? 'Show chat' : 'Hide chat' })
	if (await btn.isVisible().catch(() => false)) await btn.click()
	await sleep(300)
}
// Fit the drawing, but never blow a small one up past 1.25×.
const fit = async () => {
	await page.evaluate(() => {
		const e = window.editor
		e.selectNone()
		e.zoomToFit({ animation: { duration: 0 } })
		if (e.getZoomLevel() > 1.25) {
			e.setCamera({ ...e.getCamera(), z: 1.25 }, { immediate: true })
			e.centerOnPoint(e.getCurrentPageBounds().center, { animation: { duration: 0 } })
		}
	})
	await sleep(400)
}
const shot = async (name) => {
	await page.waitForFunction(() => !document.querySelector('.toucan-pulse, .toucan-pulse-tag'), null, { timeout: 8000 }).catch(() => {})
	await page.screenshot({ path: join(OUT, `spectrum-${name}.jpg`), type: 'jpeg', quality: 86 })
}
async function ask(text, { timeout = 300000 } = {}) {
	await chat(true)
	const message = page.getByLabel('Message')
	await message.fill(text)
	await message.press('Enter')
	const stop = page.getByRole('button', { name: 'Stop', exact: true })
	await stop.first().waitFor({ timeout: 30000 }).catch(() => {})
	// The Stop button can blink out between the agent's steps, so a turn is over only once it has stayed gone a while.
	const end = Date.now() + timeout
	let quiet = 0
	while (quiet < 5000) {
		if (Date.now() > end) throw new Error(`the agent's turn took longer than ${timeout / 1000}s`)
		quiet = (await stop.count()) ? 0 : quiet + 500
		await sleep(500)
	}
}
// Wait out the agent's presence (status pill, cursor tags) so it doesn't cover the drawing in a still.
const settle = () => page.waitForFunction(() => !document.body.innerText.match(/looking at the canvas|running |thinking/), null, { timeout: 20000 }).catch(() => {})
const summary = async (c) => JSON.parse(await cli('--canvas', c, 'summary', '--json').catch(() => cli('--canvas', c, 'graph')))

// ---- a person's hands ------------------------------------------------------------------------------------------------------
// Screen coordinates of a page point, so the mouse lands where the drawing is.
const toScreen = (x, y) => page.evaluate(([x, y]) => window.editor.pageToScreen({ x, y }), [x, y])
async function drag(from, to, steps = 12) {
	await page.mouse.move(from.x, from.y)
	await page.mouse.down()
	await page.mouse.move(to.x, to.y, { steps })
	await page.mouse.up()
	await sleep(150)
}
/** Draw a labelled box with the rectangle tool, the way a person does: R, drag, type. */
async function box(x, y, w, h, label) {
	await page.keyboard.press('r')
	await drag(await toScreen(x, y), await toScreen(x + w, y + h))
	await page.keyboard.press('Enter')
	await sleep(350)
	await page.keyboard.type(label, { delay: 25 })
	await page.keyboard.press('Escape')
	await page.keyboard.press('Escape')
	await sleep(150)
}
async function arrow(a, b) {
	await page.keyboard.press('a')
	await drag(await toScreen(a.x, a.y), await toScreen(b.x, b.y))
	await page.keyboard.press('Escape')
}
async function note(x, y, text) {
	await page.keyboard.press('n')
	const p = await toScreen(x, y)
	await page.mouse.click(p.x, p.y)
	await sleep(400)
	await page.keyboard.type(text, { delay: 20 })
	await page.keyboard.press('Escape')
	await page.keyboard.press('Escape')
	await sleep(200)
}
const centre = (b) => ({ x: b[0] + b[2] / 2, y: b[1] + b[3] / 2 })

const SCENES = {
	// You do the drawing. The agent is asked for a tune-up through one sticky note.
	async tune() {
		const c = 'checkout-mine'
		await cli('new', c, '--title', 'Checkout')
		await open(c)
		await page.evaluate(() => { const e = window.editor; e.setCamera({ x: 0, y: 0, z: 1 }, { immediate: true }) })
		// Roughly placed by hand, as a first sketch is.
		const B = { cart: [60, 220, 150, 70], addr: [262, 238, 160, 66], pay: [470, 214, 150, 74], ok: [668, 232, 150, 70], ship: [880, 226, 140, 72] }
		await box(...B.cart, 'Review cart')
		await box(...B.addr, 'Address')
		await box(...B.pay, 'Pay')
		await box(...B.ok, 'Confirm')
		await box(...B.ship, 'Ship it')
		const order = ['cart', 'addr', 'pay', 'ok', 'ship']
		for (let i = 0; i < order.length - 1; i++) await arrow(centre(B[order[i]]), centre(B[order[i + 1]]))
		await note(520, 400, 'Tidy this up, and add what happens when the card is declined.')
		await fit()
		await page.mouse.move(5, 400)
		await shot('tune-before')
		const request = 'Please handle the notes.'
		await ask(request)
		await chat(false)
		await settle()
		await fit()
		await page.mouse.move(5, 400)
		await shot('tune-after')
		facts.tune = { request, notes: JSON.parse(await cli('--canvas', c, 'notes', '--all')).map((n) => ({ text: n.text, reply: n.reply, resolved: n.resolved })) }
	},

	// The agent does the drawing from one sentence. You clean up after it by hand.
	async draft() {
		const c = 'checkout-theirs'
		await cli('new', c, '--title', 'Checkout')
		await open(c)
		const request = 'Draw the checkout flow for an online shop: cart, address, payment, confirmation, shipping, and what happens when a card is declined or an item is out of stock.'
		await ask(request)
		await settle()
		// The chat panel already shows who drew this, so the status pill and cursor tag stay out of this still: they sit on the first box.
		await page.evaluate(() => { window.editor.zoomToBounds(window.editor.getCurrentPageBounds(), { inset: 110, animation: { duration: 0 } }) })
		await page.addStyleTag({ content: '.toucan-agent-cursor, .toucan-agent-status { visibility: hidden !important }' })
		await page.mouse.move(5, 400)
		await shot('draft-agent')
		await chat(false)
		// The person's clean-up, by hand: two steps renamed in their own words.
		const boxes = await page.evaluate(() => {
			const e = window.editor, t = window.toucan
			return e.getCurrentPageShapes().filter((s) => s.type === 'geo' && e.getShapePageBounds(s).w >= 60).map((s) => {
				const b = e.getShapePageBounds(s)
				return { id: s.id, text: t.text(s), x: b.x + b.w / 2, y: b.y + b.h / 2 }
			})
		})
		if (!boxes.length) throw new Error('the agent drew nothing; is Codex signed in, and does CODEX_BIN point at a real binary?')
		const byFlow = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)
		const first = byFlow[0]
		const address = boxes.find((b) => b !== first && /address/i.test(b.text)) ?? null
		const renames = [[first, 'Basket'], ...(address ? [[address, 'Delivery address']] : [])]
		// Frame the top of the drawing, where the edits are, at a readable size.
		await page.evaluate(([fx, fy]) => {
			const e = window.editor, z = 0.62, vp = e.getViewportScreenBounds()
			e.selectNone()
			e.setCamera({ ...e.getCamera(), z }, { immediate: true })
			e.centerOnPoint({ x: fx, y: fy - 90 + vp.h / z / 2 }, { animation: { duration: 0 } })
		}, [boxes.reduce((s, b) => s + b.x, 0) / boxes.length, first.y])
		await sleep(400)
		for (const [b, text] of renames) {
			const p = await toScreen(b.x, b.y)
			await page.keyboard.press('Escape')
			await page.mouse.click(p.x, p.y)
			await sleep(250)
			const picked = await page.evaluate(() => window.editor.getSelectedShapeIds())
			if (picked.length !== 1 || picked[0] !== b.id) throw new Error(`clicking "${b.text}" selected something else`)
			await page.keyboard.press('Enter')
			await sleep(350)
			await page.keyboard.press('ControlOrMeta+a')
			await page.keyboard.type(text, { delay: 25 })
			await page.keyboard.press('Escape')
			await page.keyboard.press('Escape')
			await sleep(300)
		}
		await page.evaluate(() => { window.editor.selectNone() })
		await page.mouse.move(5, 400)
		await shot('draft-person')
		facts.draft = { request, renamed: renames.map(([b, to]) => ({ from: b.text, to })) }
	},
}

try {
	for (const [name, scene] of Object.entries(SCENES)) {
		if (only && !only.includes(name)) continue
		console.log(`scene ${name}`)
		await scene()
		writeFileSync(FACTS, JSON.stringify(facts, null, '\t') + '\n')
	}
} finally {
	await browser.close()
	server.kill()
}
