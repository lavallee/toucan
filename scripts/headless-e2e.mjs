// End-to-end check of headless mode: a server started with --headless and no browser tab open
// builds a canvas through the CLI (new → exec → summary → import Mermaid → screenshot → log), on
// both engines; then a "person" opens each canvas and must see the edits and the away notice.
//
//   npm run build && node scripts/headless-e2e.mjs
//
// Needs playwright-core and its Chromium (`npx playwright-core install chromium`). Runs against a
// throwaway HOME and data directory, so it never touches ~/.config/toucan or real canvases.

import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, platform, tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('build the app first: npm run build')
const { chromium } = await import('playwright-core')

// The browsers live under the real home; the server and CLI get a throwaway one.
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), platform() === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright')
const home = mkdtempSync(join(tmpdir(), 'toucan-home-'))
const data = mkdtempSync(join(tmpdir(), 'toucan-data-'))
const port = await new Promise((r) => {
	const s = createServer().listen(0, '127.0.0.1', () => (r(s.address().port), s.close()))
})
const env = { ...process.env, HOME: home, PLAYWRIGHT_BROWSERS_PATH: browsers, TOUCAN_URL: '', TOUCAN_CANVAS: '' }
delete env.TOUCAN_URL
delete env.TOUCAN_CANVAS
delete env.TOUCAN_CONFIG_DIR
delete env.XDG_CONFIG_HOME

const server = spawn(process.execPath, [join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data, '--headless'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))
for (let i = 0; i < 50 && !serverLog.includes('listening'); i++) await new Promise((r) => setTimeout(r, 100))

const run = promisify(execFile)
const toucan = async (...args) => {
	const t0 = Date.now()
	const { stdout } = await run(process.execPath, [join(ROOT, 'bin/toucan.mjs'), ...args], { env, maxBuffer: 32 << 20 })
	return { out: stdout.trim(), ms: Date.now() - t0 }
}
const json = async (...args) => JSON.parse((await toucan(...args)).out)
const step = (msg) => console.log(`ok  ${msg}`)

/** Resident memory of the headless Chromium processes, in MB. */
async function chromiumRss() {
	const { stdout } = await run('ps', ['-A', '-o', 'rss=,command='])
	return Math.round(stdout.split('\n').filter((l) => /chrome-headless-shell|Chromium/.test(l) && l.includes('ms-playwright')).reduce((sum, l) => sum + Number(l.trim().split(/\s+/)[0]), 0) / 1024)
}

const mermaid = join(home, 'flow.mmd')
writeFileSync(mermaid, 'graph LR\n  a --> c[Gamma]\n  c --> d[Delta]\n')

let human
try {
	for (const engine of ['tldraw', 'excalidraw']) {
		const name = `hl-${engine}`
		await toucan('new', name, '--engine', engine, '--title', `Headless ${engine}`)
		const before = await json('canvases')
		assert.equal(before.find((c) => c.name === name).open, 0, 'no tab open')

		const make = engine === 'tldraw'
			? `toucan.node("a",{x:0,y:0,text:"Alpha"}); toucan.node("b",{x:300,y:0,text:"Beta"}); toucan.edge("a","b"); return toucan.summary().count`
			: `return (await toucan.applyGraph({groups:[],nodes:[{key:"a",text:"Alpha",box:{x:0,y:0,w:180,h:64}},{key:"b",text:"Beta",box:{x:300,y:0,w:180,h:64}}],edges:[{from:"a",to:"b"}]})) && toucan.summary().count`
		const cold = await toucan('--canvas', name, 'exec', '-e', make)
		assert.ok(Number(cold.out) >= 3, `exec made shapes (${cold.out})`)
		step(`${engine}: exec with no tab open (cold start ${cold.ms} ms incl. CLI) → ${cold.out} shapes`)

		const warm = await toucan('--canvas', name, 'summary')
		const keys = JSON.parse(warm.out).shapes.map((s) => s.key)
		assert.ok(keys.includes('a') && keys.includes('b'), 'summary sees the new shapes')
		step(`${engine}: summary (warm ${warm.ms} ms) → keys ${keys.join(', ')}`)

		if (engine === 'tldraw') {
			// An agent styling a sticky note with box-only props (fill), and naming it by its shape id, must change the
			// note, not fail validation (which takes the person's tab down) or make a stray box.
			const notes = 'hl-notes'
			await toucan('new', notes)
			const out = (await toucan('--canvas', notes, 'exec', '-e', `editor.createShape({ id: 'shape:n1', type: 'note', x: 0, y: 0, props: { color: 'yellow' } }); toucan.node('shape:n1', { color: 'green', fill: 'semi' }); const s = editor.getShape('shape:n1'); return { color: s.props.color, type: s.type, count: editor.getCurrentPageShapes().length }`)).out
			assert.deepEqual(JSON.parse(out), { color: 'green', type: 'note', count: 1 }, `node() on a note by its id: ${out}`)
			step('tldraw: node() on a sticky note, named by its id, with a box-only prop → the note turns green, nothing else made')
		}

		const imp = await json('--canvas', name, 'import', mermaid)
		step(`${engine}: import flow.mmd → ${JSON.stringify(imp)}`)
		const said = (await toucan('--canvas', name, 'describe')).out
		assert.match(said, /Boxes, left to right:\n- Alpha\n/)
		assert.match(said, /Arrows:\n(- .*\n)*- Gamma -> Delta/)
		const after = JSON.parse((await toucan('--canvas', name, 'summary')).out).shapes.map((s) => s.key)
		assert.ok(after.includes('c') && after.includes('d'), 'import added c and d')

		const png = join(home, `${name}.png`)
		await toucan('--canvas', name, 'screenshot', png)
		const buf = readFileSync(png)
		assert.equal(buf.subarray(1, 4).toString(), 'PNG')
		step(`${engine}: screenshot → ${buf.length} bytes, ${buf.readUInt32BE(16)}×${buf.readUInt32BE(20)} px`)

		// Out again, as a picture that says what it shows and as words: `export` picks the kind by the file's ending.
		const svgOut = join(home, `${name}.svg`)
		await toucan('--canvas', name, 'export', svgOut)
		const svg = readFileSync(svgOut, 'utf8')
		assert.match(svg, /^<svg[^>]*>\s*<title>Headless (tldraw|excalidraw)<\/title><desc>[^<]*Alpha -&gt; Beta/, 'the SVG opens with the canvas title and what it says in words')
		assert.ok(svg.includes('Gamma') || svg.length > 2000, 'the SVG has the drawing in it')
		const mmdOut = join(home, `${name}.mmd`)
		await toucan('--canvas', name, 'export', mmdOut)
		assert.match(readFileSync(mmdOut, 'utf8'), /^flowchart /)
		step(`${engine}: export → ${svg.length} bytes of SVG with its title and description, and a Mermaid file; describe says it in words`)

		const log = await json('--canvas', name, 'log')
		assert.equal(log.length, 2, 'two edits on the trail (exec, import); reads are not logged')
		assert.ok(log.every((e) => e.source === 'headless'))
		assert.deepEqual(log[1].what, 'import flow.mmd')
		assert.ok(log[1].added.includes('c') && log[1].added.includes('d'))
		step(`${engine}: log → ${log.map((e) => `[${e.what.slice(0, 40)}… +${e.added.length} ~${e.updated.length} −${e.removed.length}]`).join(' ')}`)

		assert.equal((await json('--canvas', name, 'log', '--since', log[0].t)).length, 1, '--since filters by time')
		assert.equal((await json('--canvas', name, 'log', '--since', '1h')).length, 2, '--since takes an age')
		const listed = (await json('canvases')).find((c) => c.name === name)
		assert.equal(listed.open, 0, 'the headless page is not counted as an open tab')
		assert.equal(listed.headless, true)
		console.log(`    headless Chromium resident memory with ${engine === 'tldraw' ? 1 : 2} canvas page(s): ${await chromiumRss()} MB`)
	}
	for (const engine of ['tldraw', 'excalidraw']) {
		const hist = `hist-${engine}`
		await toucan('new', hist, '--engine', engine)
		await toucan('--canvas', hist, 'exec', '--label', 'first boxes', '-e', 'await toucan.applyGraph({groups:[],nodes:[{key:"a",text:"Alpha",box:{x:0,y:0,w:180,h:64}}],edges:[]}); return 1')
		// History and routines work with nobody watching too.
		await new Promise((r) => setTimeout(r, 2500)) // a version lands just after the run it records
		if (engine === 'tldraw') {
			// A helper update changes only what it's given; a new box with no position goes somewhere free.
			const kept = await json('--canvas', hist, 'exec', '-e', 'toucan.node("a",{text:"Alpha",w:300,h:100,color:"red",move:true,x:0,y:0}); toucan.node("a",{color:"blue"}); toucan.node("spot",{text:"Free"}); const a=toucan.get("a"), s=toucan.get("spot"); return {text:toucan.text(a),w:a.props.w,color:a.props.color,clear:s.x>=a.x+a.props.w}')
			assert.deepEqual(kept, { text: 'Alpha', w: 300, color: 'blue', clear: true }, 'node() keeps what it is not given, and places new boxes clear')
			await new Promise((r) => setTimeout(r, 2500))
		}
		const versions = await json('--canvas', hist, 'versions')
		assert.equal(versions[0].source, 'agent', 'agent edits became a version')
		const checkpoint = (await json('--canvas', hist, 'versions', 'save', 'checkpoint')).n
		const shapeCount = 'return toucan.summary().shapes.length'
		const atCheckpoint = (await toucan('--canvas', hist, 'exec', '-e', shapeCount)).out
		await toucan('--canvas', hist, 'exec', '--label', 'add z', '-e', 'await toucan.applyGraph({groups:[],nodes:[{key:"z",text:"Zed",box:{x:0,y:400,w:180,h:64}}],edges:[]}); return 1')
		await new Promise((r) => setTimeout(r, 2500))
		assert.equal((await json('--canvas', hist, 'versions'))[0].label, 'add z', 'exec --label names the version')
		const restored = await json('--canvas', hist, 'versions', 'restore', String(checkpoint))
		assert.equal(restored.source, 'restore')
		await new Promise((r) => setTimeout(r, 1500)) // the page reconnects, or takes the merge
		assert.equal((await toucan('--canvas', hist, 'exec', '-e', shapeCount)).out, atCheckpoint, 'restore put the canvas back')
		assert.ok((await json('--canvas', hist, 'log')).some((e) => e.source === 'restore'), 'a restore nobody watched goes on the trail')
		const files = await json('--canvas', hist, 'files')
		assert.ok(files.dir.endsWith(`${hist}.files`) && files.files.length === 0, 'a canvas has a place for files, empty until used')
		mkdirSync(join(files.dir, 'notes'), { recursive: true })
		writeFileSync(join(files.dir, 'notes', 'a.md'), 'hi')
		assert.deepEqual((await json('--canvas', hist, 'files')).files, ['notes/a.md'])
		// Threads need no tab at all, and an agent answers through the CLI.
		const made = await json('--canvas', hist, 'threads', 'new', 'Is', 'this', 'right?', '--on', 'a', '--as', 'Marc')
		assert.deepEqual(made.anchor.shapes, ['a'])
		await toucan('--canvas', hist, 'threads', 'reply', String(made.id), 'Yes.')
		const seen = (await json('--canvas', hist, 'threads'))[0]
		assert.deepEqual(seen.messages.map((m) => [m.author.kind, m.author.name]), [['person', 'Marc'], ['agent', 'Agent']])
		assert.equal(seen.attached.on[0].text, 'Alpha', 'a thread says what it is on')
		await toucan('--canvas', hist, 'threads', 'close', String(made.id), '--reply', 'Done.')
		assert.equal((await json('--canvas', hist, 'threads')).length, 0, 'a closed thread leaves the open list')
		assert.equal((await json('--canvas', hist, 'threads', '--all')).length, 1)
		const ran = await json('--canvas', hist, 'routine', 'run', 'straighten-lines')
		assert.equal(typeof ran.summary, 'string')
		step(`${engine}: versions: named, edited, restored; routine → ${ran.summary}`)
	}

	// A person opens each canvas through the sign-in link.
	const token = JSON.parse(readFileSync(join(home, '.config/toucan/server.json'), 'utf8')).token
	// A canvas made from a template is drawn by its first tab. The first command, arriving as that page opens, waits for it.
	for (const engine of ['tldraw', 'excalidraw']) {
		await toucan('new', `cold-${engine}`, '--engine', engine, '--template', 'flowchart')
		const count = Number((await toucan('--canvas', `cold-${engine}`, 'exec', '-e', 'return toucan.summary().count')).out)
		assert.ok(count >= 9, `${engine}: the first command on a new template canvas saw ${count} shapes`)
		step(`${engine}: the first command on a canvas just made from a template sees the template (${count} shapes)`)
	}

	human = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
	for (const engine of ['tldraw', 'excalidraw']) {
		const name = `hl-${engine}`
		const page = await (await human.newContext({ viewport: { width: 1400, height: 900 } })).newPage()
		await page.goto(`http://127.0.0.1:${port}/?canvas=${name}#token=${token}`)
		await page.waitForFunction(() => window.toucan?.summary().count >= 6, null, { timeout: 30000 })
		const seen = await page.evaluate(() => window.toucan.summary().shapes.map((s) => s.key).sort())
		step(`${engine}: a person's tab sees ${seen.join(', ')}`)
		const notice = page.getByRole('button', { name: /agent edits? while you were away/ })
		await notice.waitFor({ timeout: 10000 })
		step(`${engine}: notice reads "${await notice.innerText()}"`)
		await notice.click()
		const list = await page.locator('ol li').allInnerTexts()
		assert.equal(list.length, 2)
		await page.screenshot({ path: join(home, `${name}-human.png`) })
		// The Export menu hands the person the same files.
		await page.keyboard.press('Escape')
		await page.getByRole('button', { name: 'Export' }).click()
		for (const [label, ending, starts] of [['SVG', '.svg', '<svg'], ['Mermaid', '.mmd', 'flowchart']]) {
			const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: new RegExp(`^${label}`) }).first().click()])
			assert.ok(file.suggestedFilename().endsWith(ending), file.suggestedFilename())
			const saved = join(home, `menu-${name}${ending}`)
			await file.saveAs(saved)
			assert.ok(readFileSync(saved, 'utf8').startsWith(starts), `${label} from the menu`)
		}
		await page.keyboard.press('Escape')
		step(`${engine}: the Export menu downloads an SVG and a Mermaid file`)
		step(`${engine}: notice lists ${list.length} edits: ${list.map((l) => l.replace(/\s+/g, ' ').slice(0, 70)).join(' | ')}`)

		// With a person's tab open, exec stays isolated and the away trail doesn't grow.
		const result = await json('--canvas', name, 'exec', '-e', engine === 'tldraw' ? 'toucan.node("e",{x:0,y:300,text:"Echo"}); return Boolean(window.__toucanHeadless)' : 'await toucan.applyGraph({groups:[],nodes:[{key:"e",text:"Echo",box:{x:0,y:300,w:180,h:64}}],edges:[]}); return Boolean(window.__toucanHeadless)')
		assert.equal(result, true, 'background exec stayed in the headless editor')
		await page.waitForFunction(() => window.toucan.get('e'), null, { timeout: 5000 })
		assert.equal((await json('--canvas', name, 'log')).length, 2, 'edits with a person watching are not on the trail')
		step(`${engine}: isolated exec syncs to a person's open tab and stays out of the away trail`)

		await page.getByRole('button', { name: 'Mark seen' }).click()
		await page.reload()
		await page.waitForFunction(() => window.toucan?.summary().count >= 7, null, { timeout: 30000 })
		await page.waitForTimeout(1000)
		assert.equal(await notice.count(), 0, 'no notice once seen')
		step(`${engine}: after "Mark seen" and a reload, no notice`)
		await page.context().close()
	}
	console.log('\nheadless e2e passed')
} catch (e) {
	console.error(serverLog)
	throw e
} finally {
	await human?.close()
	server.kill('SIGTERM')
	await new Promise((r) => server.once('exit', r))
	if (!process.env.KEEP) rmSync(home, { recursive: true, force: true }), rmSync(data, { recursive: true, force: true })
	else console.log(`kept ${home} and ${data}`)
}
console.log(serverLog.split('\n').filter((l) => l.startsWith('headless')).join('\n'))
