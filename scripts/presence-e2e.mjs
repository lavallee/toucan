// End-to-end check of "agent at work": a person has a canvas open; an agent (the CLI, named with --as)
// reads it, says what it is about to do and points at shapes, then imports. The person's tab must show
// the status pill and ring while the agent works, the agent's cursor on the shapes it pointed at and
// then on the ones it changed, and must clear them once the agent goes quiet. Both engines.
//
//   npm run build && node scripts/presence-e2e.mjs [--shots DIR]
//
// Needs playwright-core and its Chromium. Throwaway HOME and data directory, like test:headless.

import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform, tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('build the app first: npm run build')
const { chromium } = await import('playwright-core')
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })

const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), platform() === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright')
const home = mkdtempSync(join(tmpdir(), 'toucan-home-'))
const data = mkdtempSync(join(tmpdir(), 'toucan-data-'))
const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
})
const env = { ...process.env, HOME: home, PLAYWRIGHT_BROWSERS_PATH: browsers }
for (const k of ['TOUCAN_URL', 'TOUCAN_CANVAS', 'TOUCAN_AGENT', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete env[k]

const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))
for (let i = 0; i < 50 && !serverLog.includes('listening'); i++) await new Promise((r) => setTimeout(r, 100))

const run = promisify(execFile)
const toucan = (...args) => run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), ...args], { env, maxBuffer: 32 << 20 }).then((r) => r.stdout.trim())
const step = (msg) => console.log(`ok  ${msg}`)
// app/pulses.tsx LINGER_MS, kept in step by hand.
const LINGER = 8000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const plan = join(data, 'plan.mmd')
// In a frame: tldraw frames are opaque, so the overlay has to draw in front of them (check the --shots).
writeFileSync(plan, 'flowchart LR\n  subgraph app[Django app]\n    sign_in[Sign-in]\n    login_page[Login page]\n    bookings[Bookings]\n  end\n  web[Web app] --> sign_in\n  web --> login_page\n  web --> bookings\n')
const plan2 = join(data, 'plan2.mmd')
writeFileSync(plan2, 'flowchart LR\n  web[Web app] --> sign_in[Sign-in]\n  web --> bookings[Bookings]\n  bookings --> db[Postgres]\n')

let browser
try {
	const token = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8')).token
	browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
	for (const engine of (process.env.ENGINES ?? 'tldraw,excalidraw').split(',')) {
		const name = `presence-${engine}`
		await toucan('new', name, '--engine', engine)
		const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage()
		await page.goto(`http://127.0.0.1:${port}/?canvas=${name}#token=${token}`)
		await page.waitForFunction(() => window.toucan, null, { timeout: 30000 })
		await sleep(1500)
		await toucan('--canvas', name, 'import', plan)
		await sleep(LINGER + 1000) // let that import's presence fade
		assert.equal(await page.locator('.toucan-agent-status').count(), 0, `${engine}: nothing shown while no agent is at work`)

		await toucan('--canvas', name, '--agent', 'Claude', 'notes').catch(() => {}) // excalidraw has no notes; still a call
		await toucan('--canvas', name, '--agent', 'Claude', 'say', 'Merging Sign-in and Login page', '--at', 'sign_in,login_page')
		const pill = page.locator('.toucan-agent-status')
		await pill.getByText('Merging Sign-in and Login page').waitFor({ timeout: 5000 })
		assert.match(await pill.innerText(), /Claude\s+Merging Sign-in and Login page/, `${engine}: the pill names the agent and what it said`)
		assert.equal(await page.locator('.toucan-agent-ring').count(), 1, `${engine}: the ring is up`)
		const cursor = page.locator('.toucan-agent-cursor')
		await cursor.waitFor({ timeout: 3000 })
		assert.match(await cursor.innerText(), /Claude/, `${engine}: the cursor is signed`)
		const at = await cursor.boundingBox()
		step(`${engine}: say --at shows the pill, the ring and a signed cursor`)
		if (shots) await sleep(900), await page.screenshot({ path: join(shots, `${engine}-say.png`) })

		await sleep(600)
		await toucan('--canvas', name, '--agent', 'Claude', 'import', plan2)
		assert.ok(at)
		await page.waitForFunction(({ x, y }) => {
			const moved = document.querySelector('.toucan-agent-cursor')?.getBoundingClientRect()
			return moved && (Math.abs(x - moved.x) > 2 || Math.abs(y - moved.y) > 2)
		}, at, { timeout: 5000 })
		step(`${engine}: the cursor follows the agent's edits`)
		if (shots) await page.screenshot({ path: join(shots, `${engine}-edit.png`) })

		// The person keeps their camera and can keep typing while an agent adds something out of view.
		const input = page.getByRole('textbox', { name: 'Message' })
		await input.focus()
		await input.fill('Keep this draft')
		const view = () => page.evaluate(() => {
			const e = window.editor
			if (e.getCamera) {
				const { x, y, z } = e.getCamera()
				return [x, y, z]
			}
			const { scrollX, scrollY, zoom } = e.getAppState()
			return [scrollX, scrollY, zoom.value]
		})
		const before = await view()
		const selection = await page.evaluate((engine) => {
			const e = window.editor, t = window.toucan
			if (engine === 'tldraw') e.select(t.idFor('sign_in'))
			else e.updateScene({ appState: { selectedElementIds: { [t.get('sign_in').id]: true } } })
			return ['sign_in']
		}, engine)
		await input.focus()
		await sleep(650) // let the relay report the person's current selection
		const isolated = /^(1|true|yes)$/i.test(env.TOUCAN_HEADLESS ?? '')
		const command = `const selection = toucan.selection().here.map(s => s.key)
await toucan.applyGraph({ nodes: [{ key: 'far_away', text: 'Far away', box: { x: 24000, y: 16000, w: 200, h: 100 } }] })
toucan.zoomTo(['far_away'])
if (window.__toucanHeadless && toucan.engine === 'tldraw') editor.focus()
return { selection, isolated: Boolean(window.__toucanHeadless) }`
		const result = JSON.parse(await toucan('--canvas', name, '--agent', 'Claude', 'exec', '-e', command))
		assert.deepEqual(result, { selection, isolated })
		await page.waitForFunction(() => window.toucan.get('far_away'))
		await sleep(400)
		assert.deepEqual(await view(), before, `${engine}: the agent's edit and zoom leave the person's camera in place`)
		assert.equal(await input.evaluate((el) => document.activeElement === el), true)
		await page.keyboard.type(' intact')
		assert.equal(await input.inputValue(), 'Keep this draft intact')
		await page.getByRole('button', { name: 'Show changes by Claude' }).click()
		await sleep(550)
		assert.notDeepEqual(await view(), before, `${engine}: the person can explicitly jump to the changes`)
		step(`${engine}: background edits preserve focus and camera, inherit the selection, and reveal changes on request`)

		await sleep(LINGER + 1500)
		assert.equal(await page.locator('.toucan-agent-status').count(), 0, `${engine}: the pill clears once the agent goes quiet`)
		assert.equal(await page.locator('.toucan-agent-cursor').count(), 0, `${engine}: the cursor clears too`)
		step(`${engine}: presence clears after the agent goes quiet`)
		await page.context().close()
	}
} catch (e) {
	console.error(serverLog)
	throw e
} finally {
	await browser?.close()
	server.kill()
	rmSync(home, { recursive: true, force: true })
	rmSync(data, { recursive: true, force: true })
}
