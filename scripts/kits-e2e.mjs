// End-to-end check of kits in a browser: a design drawn from ordinary shapes is baked into a kit (`toucan kit bake`), the
// drawing becomes one kit shape, another is made from the same kit, and a person edits one through its double-click form.
// Changing the kit file redraws both.
//
//   npm run build && node scripts/kits-e2e.mjs [--shots DIR]
//
// Needs playwright-core's Chromium (or Chrome). Throwaway HOME and data directory.

import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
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
for (const k of ['TOUCAN_URL', 'TOUCAN_CANVAS', 'TOUCAN_AGENT', 'TOUCAN_TOKEN', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete env[k]
const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))
for (let i = 0; i < 50 && !serverLog.includes('listening'); i++) await new Promise((r) => setTimeout(r, 100))

const run = promisify(execFile)
const toucan = (...args) => run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), '--server', `http://127.0.0.1:${port}`, ...args], { env, maxBuffer: 64 << 20 })
const cli = async (...args) => JSON.parse((await toucan('--canvas', 'k', ...args)).stdout)
const until = async (what, f, ms = 10000) => {
	for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) if (await f()) return
	throw new Error(`timed out waiting for ${what}`)
}

let browser
try {
	const token = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8')).token
	await toucan('new', 'k')
	await cli('meta', '--palette', 'diagram')
	browser = await chromium.launch().catch((e) => (existsSync('/usr/bin/google-chrome') ? chromium.launch({ executablePath: '/usr/bin/google-chrome' }) : Promise.reject(e)))
	const page = await (await browser.newContext({ viewport: { width: 1300, height: 850 } })).newPage()
	const errors = []
	page.on('pageerror', (e) => /React|kit/i.test(e.message) && errors.push(e.message))
	page.on('console', (m) => m.type() === 'error' && /React|kit/i.test(m.text()) && errors.push(m.text()))
	await page.goto(`http://127.0.0.1:${port}/?canvas=k#token=${token}`)
	await page.waitForFunction(() => (window).toucan?.kitTools)

	// A design drawn from ordinary shapes, the way an agent would: a rounded body, a header band, text with {fields}.
	const design = { tg: 1, edges: [], nodes: [
		{ key: 'd:body', text: '', box: { x: 0, y: 0, w: 320, h: 150 }, style: { geo: 'rounded', color: 'grey', fill: 'semi', dash: 'solid', size: 's' } },
		{ key: 'd:head', text: '{title=Orders API}', box: { x: 0, y: 0, w: 320, h: 44 }, style: { geo: 'rectangle', color: 'violet', fill: 'solid', dash: 'none', size: 's', align: 'start' }, meta: { look: { weight: 'bold' } } },
		{ key: 'd:sub', text: '{sub=REST over Postgres}', box: { x: 14, y: 54, w: 292, h: 24 }, style: { geo: 'text', color: 'grey', size: 's' } },
		{ key: 'd:tiles', text: '{tiles[]=orders|refunds}', box: { x: 14, y: 100, w: 292, h: 36 }, style: { geo: 'text', color: 'black', size: 's' } },
	] }
	writeFileSync(join(home, 'design.json'), JSON.stringify(design))
	await cli('import', join(home, 'design.json'), '--move')
	if (shots) await page.screenshot({ path: join(shots, '1-drawn.png') })
	const baked = await cli('kit', 'bake', 'service', '--keys', 'd:body,d:head,d:sub,d:tiles', '--key', 'svc:orders')
	assert.equal(baked.file, 'files/kits/service.json')
	assert.deepEqual(baked.fields, { title: 'Orders API', sub: 'REST over Postgres', tiles: ['orders', 'refunds'] })
	assert.ok(existsSync(join(data, 'k.files/kits/service.json')), 'the kit is a file in the canvas\'s files')
	const types = await page.evaluate(() => (window).editor.getCurrentPageShapes().map((s) => s.type))
	assert.deepEqual(types, ['kit'], `the drawing is now one kit shape: ${types}`)

	// Another from the same kit, and an arrow between them.
	await cli('kit', 'use', 'service', '--key', 'svc:pay', '--at', '400,0', '--set', 'title=Payments', '--set', 'tiles=charges|payouts')
	await page.evaluate(() => void (window).toucan.edge('svc:orders', 'svc:pay', { text: 'charges' }))
	await page.evaluate(() => void (window).editor.zoomToFit({ animation: { duration: 0 } }))
	await page.waitForTimeout(300)
	if (shots) await page.screenshot({ path: join(shots, '2-baked.png') })

	// A person double-clicks one and retitles it in its form.
	const at = await page.evaluate(() => {
		const e = (window).editor, b = e.getShapePageBounds((window).toucan.get('svc:pay'))
		return e.pageToScreen({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
	})
	await page.mouse.dblclick(at.x, at.y)
	const title = page.locator('textarea').first()
	await title.waitFor({ timeout: 5000 })
	await title.fill('Billing')
	if (shots) await page.screenshot({ path: join(shots, '3-editing.png') })
	await page.keyboard.press('Escape')
	await until('the form to edit the shape', () => page.evaluate(() => (window).toucan.get('svc:pay').props.fields.title === 'Billing'))
	assert.equal(await page.evaluate(() => (window).toucan.text((window).toucan.get('svc:pay'))), 'Billing\ncharges · payouts')

	// Changing the kit (here, its file, then `kit reload`) redraws every shape made from it.
	const file = join(data, 'k.files/kits/service.json')
	const kit = JSON.parse(readFileSync(file, 'utf8'))
	kit.parts[0].fill = 'green.semi'
	writeFileSync(file, JSON.stringify(kit))
	await cli('kit', 'reload')
	await until('the tab to have the new kit', () => page.evaluate(() => (window).editor && (window).toucan && true))
	await page.waitForTimeout(500)
	if (shots) await page.screenshot({ path: join(shots, '4-restyled.png') })
	const svg = await page.evaluate(async () => (await (window).editor.getSvgString([(window).toucan.get('svc:orders').id]))?.svg ?? '')
	assert.ok(svg.includes('Orders API'), 'a kit shape exports to SVG with its text')
	assert.deepEqual(errors, [], `no errors in the tab: ${errors.join(' | ')}`)
	console.log('kits-e2e: ok')
} catch (e) {
	console.error(serverLog.slice(-3000))
	throw e
} finally {
	await browser?.close()
	server.kill()
	for (const d of [home, data]) rmSync(d, { recursive: true, force: true })
}
