// End-to-end check of diagrams an engine lays out: a person has a canvas open; the CLI draws a diagram from a spec with
// the open-diagram engine (examples/toucan-diagram-open-diagram), exact and native. The person drags a panel to another
// column, retitles a box and draws an arrow between two panels, and each gesture ends up in the spec by itself, laid out
// again by the engine. tldraw only (an Excalidraw canvas draws diagrams native and syncs on `toucan diagram sync`).
//
//   npm run build && node scripts/diagram-e2e.mjs [--shots DIR]
//
// Needs playwright-core's Chromium (or Chrome), and python3 with open-diagram (`pip install open-diagram`): without them it
// says so and passes. Throwaway HOME and data directory, like test:headless.

import assert from 'node:assert/strict'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('build the app first: npm run build')
if (spawnSync('python3', ['-c', 'import open_diagram']).status !== 0) {
	console.log('diagram-e2e: skipped (needs python3 with open-diagram: pip install open-diagram)')
	process.exit(0)
}
const { chromium } = await import('playwright-core')
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })

const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), platform() === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright')
const home = mkdtempSync(join(tmpdir(), 'toucan-home-'))
const data = mkdtempSync(join(tmpdir(), 'toucan-data-'))
// The engine goes in a folder the operator vouches for (TOUCAN_PLUGIN_PATH): private to this user, outside toucan and its data.
const plug = mkdtempSync(join(tmpdir(), 'toucan-plugins-'))
copyFileSync(join(ROOT, 'examples/toucan-diagram-open-diagram'), join(plug, 'toucan-diagram-open-diagram'))
chmodSync(join(plug, 'toucan-diagram-open-diagram'), 0o755)
const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
})
const env = { ...process.env, HOME: home, PLAYWRIGHT_BROWSERS_PATH: browsers, TOUCAN_PLUGIN_PATH: plug }
for (const k of ['TOUCAN_URL', 'TOUCAN_CANVAS', 'TOUCAN_AGENT', 'TOUCAN_TOKEN', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete env[k]
const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))
for (let i = 0; i < 50 && !serverLog.includes('listening'); i++) await new Promise((r) => setTimeout(r, 100))

const run = promisify(execFile)
const cli = async (...args) => JSON.parse((await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), '--server', `http://127.0.0.1:${port}`, '--canvas', 'sys', ...args], { env, maxBuffer: 64 << 20 })).stdout)
const spec = {
	title: 'Checkout',
	columns: [[{ id: 'web', title: 'Web app', tiles: ['Cart', 'Pay'] }], [{ id: 'api', title: 'Orders API', tone: 'accent' }, { id: 'jobs', title: 'Jobs' }], [{ id: 'db', title: 'Database', tone: 'dark' }]],
	links: [{ from: 'web', to: 'api', label: 'orders' }, { from: 'api', to: 'db' }],
}
const specFile = join(data, 'sys.files/diagrams/checkout.json')
const readSpec = () => JSON.parse(readFileSync(specFile, 'utf8'))
const until = async (what, f, ms = 15000) => {
	for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) if (await f()) return
	throw new Error(`timed out waiting for ${what}`)
}

let browser
try {
	const token = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8')).token
	await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), '--server', `http://127.0.0.1:${port}`, 'new', 'sys'], { env })
	// Playwright's own Chromium, or else an installed Chrome.
	browser = await chromium.launch().catch((e) => (existsSync('/usr/bin/google-chrome') ? chromium.launch({ executablePath: '/usr/bin/google-chrome' }) : Promise.reject(e)))
	const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage()
	page.on('console', (m) => (process.env.DEBUG || m.text().startsWith('[diagram]')) && console.log('  tab:', m.text()))
	await page.goto(`http://127.0.0.1:${port}/?canvas=sys#token=${token}`)
	await page.waitForFunction(() => (window).toucan?.diagram)

	// ---- exact: the engine's own drawing, one picture per piece -------------------------------------------------------
	writeFileSync(join(home, 'checkout.json'), JSON.stringify(spec))
	const drawn = await cli('diagram', 'draw', join(home, 'checkout.json'), '--mode', 'exact', '--at', '0,0')
	assert.equal(drawn.engine, 'open-diagram')
	assert.deepEqual(drawn.problems, [])
	assert.equal(drawn.placed.created.length, 6, 'four panels and two links')
	const pictures = await page.evaluate(() => (window).editor.getCurrentPageShapes().filter((s) => s.meta?.diagram?.name === 'checkout').map((s) => s.type))
	assert.ok(pictures.length === 6 && pictures.every((t) => t === 'image'), `exact pieces are pictures: ${pictures}`)
	if (shots) await page.screenshot({ path: join(shots, '1-exact.png') })

	// A person drags Jobs, from the middle column, to the left of everything: it becomes a column of its own.
	const at = await page.evaluate(() => {
		const e = (window).editor, s = (window).toucan.get('diagram:checkout:panel:jobs'), web = (window).toucan.get('diagram:checkout:panel:web')
		const b = e.getShapePageBounds(s), w = e.getShapePageBounds(web)
		const all = e.getCurrentPageBounds()
		e.zoomToBounds({ x: all.x - 500, y: all.y - 100, w: all.w + 600, h: all.h + 200 }, { animation: { duration: 0 } })
		const from = e.pageToScreen({ x: b.x + b.w / 2, y: b.y + b.h / 2 }), to = e.pageToScreen({ x: w.x - 300, y: b.y + b.h / 2 })
		return { from, to }
	})
	await page.mouse.move(at.from.x, at.from.y)
	await page.mouse.down()
	for (let i = 1; i <= 12; i++) await page.mouse.move(at.from.x + ((at.to.x - at.from.x) * i) / 12, at.from.y + ((at.to.y - at.from.y) * i) / 12)
	await page.mouse.up()
	if (process.env.DEBUG) console.log('after drag', at, await page.evaluate(() => ({ b: (window).editor.getShapePageBounds((window).toucan.get('diagram:checkout:panel:jobs')), path: (window).editor.getPath() })))
	await until('the drag to reach the spec', () => readSpec().columns[0]?.[0]?.id === 'jobs')
	assert.equal(readSpec().columns.length, 4, 'Jobs dropped past the left edge is a new first column')
	await page.waitForTimeout(500)
	if (shots) await page.screenshot({ path: join(shots, '2-exact-dragged.png') })

	// ---- native: shapes in the house style, which a person can retitle and connect ------------------------------------------
	const native = await cli('diagram', 'set', 'checkout', '--mode', 'native')
	assert.equal(native.mode, 'native')
	const types = await page.evaluate(() => [...new Set((window).editor.getCurrentPageShapes().filter((s) => s.meta?.diagram?.name === 'checkout').map((s) => s.type))].sort())
	assert.deepEqual(types, ['arrow', 'geo'], `native pieces are boxes and arrows: ${types}`)
	const accent = await page.evaluate(() => (window).toucan.get('diagram:checkout:panel:api').props.color)
	assert.equal(accent, 'yellow', 'the house style draws the accent tone yellow')
	if (shots) await page.screenshot({ path: join(shots, '3-native.png') })

	// Retitled by hand.
	await page.evaluate(() => {
		const s = (window).toucan.get('diagram:checkout:panel:db')
		;(window).editor.updateShape({ id: s.id, type: 'geo', props: { richText: (window).tldrawRichText?.('Postgres') ?? { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Postgres' }] }] } } })
	})
	await until('the retitle to reach the spec', () => readSpec().columns.flat().find((p) => p.id === 'db')?.title === 'Postgres')

	// An arrow drawn from Jobs to the database becomes a link, and the person's arrow gives way to the diagram's.
	await page.evaluate(() => (window).toucan.edge('diagram:checkout:panel:jobs', 'diagram:checkout:panel:db', { text: 'nightly' }))
	await until('the arrow to become a link', () => readSpec().links.some((l) => l.from === 'jobs' && l.to === 'db' && l.label === 'nightly'))
	const arrows = () => page.evaluate(() => (window).editor.getCurrentPageShapes().filter((s) => s.type === 'arrow').map((s) => s.meta?.diagram?.piece ?? 'loose').sort())
	await until('the drawn arrow to be the diagram\'s', async () => (await arrows()).join() === 'link:api->db,link:jobs->db,link:web->api').catch(async (e) => assert.fail(`${e.message}: ${await arrows()}`))
	if (shots) await page.screenshot({ path: join(shots, '4-native-edited.png') })

	// Kit panels (`--style panels`): the same diagram as open-diagram's panels, still edited by hand.
	const kitted = await cli('diagram', 'set', 'checkout', '--style', 'panels')
	assert.equal(kitted.style, 'panels')
	const kinds = await page.evaluate(() => [...new Set((window).editor.getCurrentPageShapes().filter((s) => s.meta?.diagram?.kind === 'panel').map((s) => s.type))])
	assert.deepEqual(kinds, ['kit'], `panels are kit shapes: ${kinds}`)
	if (shots) await page.screenshot({ path: join(shots, '5-kit-panels.png') })
	await page.evaluate(() => {
		const s = (window).toucan.get('diagram:checkout:panel:web')
		;(window).editor.updateShape({ id: s.id, type: 'kit', props: { fields: { ...s.props.fields, title: 'Storefront' } } })
	})
	await until("the kit panel's new title to reach the spec", () => readSpec().columns.flat().find((p) => p.id === 'web')?.title === 'Storefront')

	// An edit to the spec file shows on `redraw`; release leaves the shapes.
	const s = readSpec()
	s.columns.at(-1).push({ id: 'cache', title: 'Cache' })
	writeFileSync(specFile, JSON.stringify(s))
	const again = await cli('diagram', 'redraw', 'checkout')
	assert.ok(again.placed.created === 1 || again.placed.created?.length === 1, 'the new panel is drawn')
	assert.equal((await cli('diagram', 'list')).length, 1)
	await cli('diagram', 'release', 'checkout')
	assert.equal((await cli('diagram', 'list')).length, 0)
	console.log('diagram-e2e: ok')
} catch (e) {
	console.error(serverLog.slice(-3000))
	throw e
} finally {
	await browser?.close()
	server.kill()
	for (const d of [home, data, plug]) rmSync(d, { recursive: true, force: true })
}
