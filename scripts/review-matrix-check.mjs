import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import {
	MATRIX_PROTOCOL,
	MAX_ROUTES,
	MAX_VIEWPORTS,
	MatrixValidationError,
	buildMatrixGraph,
	computeMatrixLayout,
	diffMatrixManifests,
	parseMatrixManifest,
} from '../lib/review-matrix.mjs'
import { maxMatrixHistory, reviewMatrixPut } from '../server/review.mjs'
import { describe, styleProblems } from '../lib/tg.mjs'

const root = new URL('../', import.meta.url)
const temp = mkdtempSync(join(tmpdir(), 'toucan-review-matrix-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const origin = `http://127.0.0.1:${socket.address().port}`
await new Promise((done) => socket.close(done))

// Strip TOUCAN_* (including TOUCAN_CONFIG_DIR) and XDG_CONFIG_HOME before isolating to temp.
const env = { ...process.env }
for (const key of Object.keys(env)) {
	if (key.startsWith('TOUCAN_') || key === 'XDG_CONFIG_HOME') delete env[key]
}
Object.assign(env, {
	HOME: temp,
	XDG_CONFIG_HOME: join(temp, '.config'),
	TOUCAN_URL: origin,
})

const reviewProtocol = 'toucan.review/1'
const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP8z8Dwn4GBgYGJgQEKAB4RAgEOBQLmAAAAAElFTkSuQmCC'
const run = promisify(execFile)
const command = async (...args) => (await run(process.execPath, ['bin/toucan.mjs', ...args], { cwd: root, env })).stdout.trim()
const cli = async (...args) => JSON.parse(await command(...args))

// ---- 1. Pure unit checks: 3 routes × 2 viewports (390px / 1440px) ----

const makeManifest = (commit, branch, timestamp, revisions) => ({
	build: { commit, branch, url: `https://preview.example.test/${commit.slice(0, 7)}`, timestamp },
	viewports: [390, 1440],
	routes: [
		{
			id: 'home',
			path: '/',
			label: 'Home',
			captures: {
				390: { revisionId: revisions.home390, url: `/api/canvases/matrix-pilot/review/${revisions.home390}/image`, w: 390, h: 844 },
				1440: { revisionId: revisions.home1440, url: `/api/canvases/matrix-pilot/review/${revisions.home1440}/image`, w: 1440, h: 900 },
			},
		},
		{
			id: 'pricing',
			path: '/pricing',
			label: 'Pricing',
			captures: {
				390: { revisionId: revisions.pricing390, url: `/api/canvases/matrix-pilot/review/${revisions.pricing390}/image`, w: 390, h: 920 },
				1440: { revisionId: revisions.pricing1440, url: `/api/canvases/matrix-pilot/review/${revisions.pricing1440}/image`, w: 1440, h: 960 },
			},
		},
		{
			id: 'settings',
			path: '/settings',
			label: 'Settings',
			captures: {
				390: { revisionId: revisions.settings390, url: `/api/canvases/matrix-pilot/review/${revisions.settings390}/image`, w: 390, h: 780 },
				1440: { revisionId: revisions.settings1440, url: `/api/canvases/matrix-pilot/review/${revisions.settings1440}/image`, w: 1440, h: 900 },
			},
		},
	],
})

const unitBuild1 = makeManifest('a1b2c3d4e5f6', 'main', '2026-04-10T10:00:00Z', {
	home390: 'rev-home-390-v1',
	home1440: 'rev-home-1440-v1',
	pricing390: 'rev-pricing-390-v1',
	pricing1440: 'rev-pricing-1440-v1',
	settings390: 'rev-settings-390-v1',
	settings1440: 'rev-settings-1440-v1',
})

const parsed1 = parseMatrixManifest(unitBuild1)
assert.equal(parsed1.protocol, MATRIX_PROTOCOL)
assert.deepEqual(parsed1.viewports, [390, 1440])
assert.equal(parsed1.routes.length, 3)

// Validation rejects malformed manifests and inline data URIs.
assert.throws(() => parseMatrixManifest(null), MatrixValidationError)
assert.throws(() => parseMatrixManifest({ ...unitBuild1, build: { commit: '' } }), MatrixValidationError)
assert.throws(() => parseMatrixManifest({ ...unitBuild1, build: { commit: 'abc1234', timestamp: 'not-a-date' } }), MatrixValidationError)
assert.throws(() => parseMatrixManifest({ ...unitBuild1, viewports: [390, 390] }), MatrixValidationError)
assert.throws(() => parseMatrixManifest({ ...unitBuild1, routes: [] }), MatrixValidationError)
assert.throws(() => parseMatrixManifest({
	...unitBuild1,
	routes: [{
		id: 'home',
		path: '/',
		captures: {
			390: { revisionId: 'rev-1', url: `data:image/png;base64,${pngBase64}`, w: 390, h: 844 },
		},
	}],
}), MatrixValidationError)
assert.throws(() => parseMatrixManifest({
	...unitBuild1,
	routes: [{
		id: 'home',
		path: '/',
		captures: {
			768: { revisionId: 'rev-1', url: '/api/canvases/c/review/rev-1/image', w: 768, h: 1024 },
		},
	}],
}), MatrixValidationError)

// Regression: reject path traversal in requireKey (route.id & revisionId).
for (const badKey of ['home/../escape', 'home/..', 'a/b/../c']) {
	assert.throws(() => parseMatrixManifest({
		...unitBuild1,
		routes: [{
			id: badKey,
			path: '/',
			captures: { 390: { revisionId: 'rev-1', url: '/api/canvases/c/review/rev-1/image', w: 390, h: 844 } },
		}],
	}), MatrixValidationError, `expected route.id traversal to fail: ${badKey}`)
	assert.throws(() => parseMatrixManifest({
		...unitBuild1,
		routes: [{
			id: 'home',
			path: '/',
			captures: { 390: { revisionId: badKey, url: '/api/canvases/c/review/rev-1/image', w: 390, h: 844 } },
		}],
	}), MatrixValidationError, `expected revisionId traversal to fail: ${badKey}`)
}

// Regression: strict capture URL validation (reject traversal, control chars, unsafe schemes, external origins, credentials).
for (const badCaptureUrl of [
	'javascript:alert(1)',
	'file:///etc/passwd',
	'https://evil.example/tracker.png',
	'http://evil.example/api/canvases/c/review/rev-1/image',
	'//evil.example/api/canvases/c/review/rev-1/image',
	'http://user:pass@localhost:4173/api/canvases/c/review/rev-1/image',
	'/api/canvases/c/review/../../etc/passwd',
	'/api/canvases/c/review/%2e%2e/secret',
	'/api/canvases/c/review/rev-1/image\r\nX-Injected: 1',
	'/api/canvases/c/review/rev-1/image\u0000',
	'/not-api/image.png',
]) {
	assert.throws(() => parseMatrixManifest({
		...unitBuild1,
		routes: [{
			id: 'home',
			path: '/',
			captures: { 390: { revisionId: 'rev-1', url: badCaptureUrl, w: 390, h: 844 } },
		}],
	}), MatrixValidationError, `expected capture url to fail: ${JSON.stringify(badCaptureUrl)}`)
}
// Local http review URL and explicitly allowlisted origin are accepted.
assert.equal(parseMatrixManifest({
	...unitBuild1,
	routes: [{
		id: 'home',
		path: '/',
		captures: { 390: { revisionId: 'rev-1', url: 'http://127.0.0.1:4173/api/canvases/c/review/rev-1/image', w: 390, h: 844 } },
	}],
}).routes[0].captures['390'].url, 'http://127.0.0.1:4173/api/canvases/c/review/rev-1/image')

// Regression: strict build.url validation (only http/https, no credentials, no unsafe schemes).
for (const badBuildUrl of [
	'javascript:alert(1)',
	'data:text/html,<h1>x</h1>',
	'file:///etc/passwd',
	'https://user:pass@preview.example.test/abc',
	'https://preview.example.test/abc\nheader',
	'not a url',
]) {
	assert.throws(() => parseMatrixManifest({
		...unitBuild1,
		build: { ...unitBuild1.build, url: badBuildUrl },
	}), MatrixValidationError, `expected build.url to fail: ${JSON.stringify(badBuildUrl)}`)
}

// Regression: bounded manifest cardinality (viewports <= 16, routes <= 200, history <= 20).
assert.equal(MAX_VIEWPORTS, 16)
assert.equal(MAX_ROUTES, 200)
assert.equal(maxMatrixHistory, 20)
assert.throws(() => parseMatrixManifest({
	...unitBuild1,
	viewports: Array.from({ length: MAX_VIEWPORTS + 1 }, (_, i) => 200 + i * 10),
}), MatrixValidationError, 'expected >16 viewports to fail')
assert.throws(() => parseMatrixManifest({
	...unitBuild1,
	viewports: [390],
	routes: Array.from({ length: MAX_ROUTES + 1 }, (_, i) => ({
		id: `route-${i}`,
		path: `/r/${i}`,
		captures: { 390: { revisionId: `rev-${i}`, url: `/api/canvases/c/review/rev-${i}/image`, w: 390, h: 844 } },
	})),
}), MatrixValidationError, 'expected >200 routes to fail')

{
	const historyDir = join(temp, 'history-cap-test')
	let lastResult
	for (let i = 0; i < maxMatrixHistory + 5; i++) {
		lastResult = reviewMatrixPut(historyDir, {
			build: { commit: `commit-${String(i).padStart(4, '0')}` },
			viewports: [390],
			routes: [{
				id: 'home',
				path: '/',
				captures: { 390: { revisionId: `rev-${i}`, url: `/api/canvases/c/review/rev-${i}/image`, w: 390, h: 844 } },
			}],
		})
	}
	assert.equal(lastResult.history.length, maxMatrixHistory, `matrix history must be capped at ${maxMatrixHistory}`)
}

// Deterministic layout and valid Toucan Graph (TG).
const tg1 = buildMatrixGraph(unitBuild1)
assert.deepEqual(tg1, buildMatrixGraph(unitBuild1), 'buildMatrixGraph must be deterministic')
assert.equal(tg1.tg, 1)
assert.equal(tg1.groups.length, 3)
assert.equal(tg1.nodes.length, 7, '1 build header + 6 route×viewport capture cards')
assert.deepEqual(tg1.edges, [])
assert.deepEqual(tg1.groups.map((g) => g.key), ['matrix:route:home', 'matrix:route:pricing', 'matrix:route:settings'])

const headerNode = tg1.nodes.find((n) => n.key === 'matrix:header')
assert.ok(headerNode)
assert.equal(headerNode.meta.build.commit, 'a1b2c3d4e5f6')
assert.deepEqual(headerNode.meta.viewports, [390, 1440])

for (const node of tg1.nodes) {
	assert.deepEqual(styleProblems(node.style), [], `invalid TG style on ${node.key}`)
	assert.ok(Number.isFinite(node.box.x) && Number.isFinite(node.box.y) && node.box.w > 0 && node.box.h > 0)
}

// Verify frames do not overlap vertically and cards sit inside their frame with aligned columns.
const layout1 = computeMatrixLayout(unitBuild1)
for (let i = 1; i < layout1.groups.length; i++) {
	const prev = layout1.groups[i - 1].box
	const curr = layout1.groups[i].box
	assert.ok(curr.y > prev.y + prev.h, 'route frames must not overlap')
}
const mobileCards = layout1.cards.filter((c) => c.meta.viewport === 390)
const desktopCards = layout1.cards.filter((c) => c.meta.viewport === 1440)
assert.equal(mobileCards.length, 3)
assert.equal(desktopCards.length, 3)
assert.equal(new Set(mobileCards.map((c) => c.box.x)).size, 1, '390px column x must align')
assert.equal(new Set(desktopCards.map((c) => c.box.x)).size, 1, '1440px column x must align')
for (const card of layout1.cards) {
	const frame = layout1.groups.find((g) => g.key === card.group)
	assert.ok(frame, `card ${card.key} must reference an existing route frame`)
	assert.ok(card.box.x >= frame.box.x && card.box.x + card.box.w <= frame.box.x + frame.box.w)
	assert.ok(card.box.y >= frame.box.y && card.box.y + card.box.h <= frame.box.y + frame.box.h)
	assert.match(card.meta.reviewImageUrl, /^\/api\/canvases\/matrix-pilot\/review\/.+\/image$/)
	assert.ok(!JSON.stringify(card).includes('data:image/'), 'TG must not duplicate image bytes')
}
assert.match(describe(tg1), /Home \(\/\)/)

// Build-to-build diffing (2 changed cells, 4 unchanged cells).
const unitBuild2 = makeManifest('f6e5d4c3b2a1', 'feat/pricing-refresh', '2026-04-11T12:30:00Z', {
	home390: 'rev-home-390-v1',
	home1440: 'rev-home-1440-v1',
	pricing390: 'rev-pricing-390-v2',
	pricing1440: 'rev-pricing-1440-v2',
	settings390: 'rev-settings-390-v1',
	settings1440: 'rev-settings-1440-v1',
})
const unitDiff = diffMatrixManifests(unitBuild1, unitBuild2)
assert.equal(unitDiff.sameBuild, false)
assert.deepEqual(unitDiff.summary, {
	totalCells: 6,
	changed: 2,
	unchanged: 4,
	added: 0,
	removed: 0,
	routesAdded: 0,
	routesRemoved: 0,
	routesChanged: 1,
	routesUnchanged: 2,
})
const pricingDiff = unitDiff.routes.find((r) => r.id === 'pricing')
assert.equal(pricingDiff.status, 'changed')
assert.equal(pricingDiff.viewports['390'].status, 'changed')
assert.equal(pricingDiff.viewports['390'].before.revisionId, 'rev-pricing-390-v1')
assert.equal(pricingDiff.viewports['390'].after.revisionId, 'rev-pricing-390-v2')

const tg2 = buildMatrixGraph(unitBuild2, { previous: unitBuild1 })
const changedPricingCard = tg2.nodes.find((n) => n.key === 'matrix:cell:pricing:390')
assert.equal(changedPricingCard.style.color, 'orange')
assert.equal(changedPricingCard.meta.diff.status, 'changed')
assert.equal(tg2.nodes.find((n) => n.key === 'matrix:header').meta.diff.summary.changed, 2)

console.log('ok  review-matrix pure: 3×2 manifest validation, keyed TG layout, and build-to-build diff')

// ---- 2. Live HTTP + CLI persistence checks ----

let server, token
const api = (path, { method = 'GET', body, auth = true } = {}) => fetch(origin + path, {
	method,
	headers: { 'content-type': 'application/json', ...(auth && { authorization: `Bearer ${token}` }) },
	body: body === undefined ? undefined : JSON.stringify(body),
})

async function start() {
	const config = join(temp, '.config/toucan/server.json')
	server = spawn(process.execPath, ['server/index.mjs', '--port', new URL(origin).port, '--data', join(temp, 'data')], {
		cwd: root,
		env,
		stdio: ['ignore', 'ignore', 'inherit'],
	})
	for (let i = 0; i < 100; i++) {
		try {
			token = JSON.parse(readFileSync(config)).token
			if ((await api('/api/health')).ok) return
		} catch {}
		await sleep(50)
	}
	throw new Error('test server did not come up')
}

async function stop() {
	if (!server || server.exitCode !== null || server.signalCode !== null) return
	const exited = once(server, 'exit')
	server.kill()
	await exited
}

async function postReview(canvas, artifact, title, mutation, previous = null) {
	const res = await api(`/api/canvases/${canvas}/review`, {
		method: 'POST',
		body: { protocol: reviewProtocol, mutation, op: 'post', artifact, producer: 'matrix-ci', title, image: pngBase64, previous },
	})
	assert.equal(res.status, 200)
	return (await res.json()).revision
}

try {
	// Verify --help works without requiring a server.
	const helpText = await command('review', 'matrix', '--help')
	assert.match(helpText, /review matrix put/)
	assert.match(helpText, /review matrix graph/)
	assert.match(helpText, /review matrix diff/)

	await start()
	await command('new', 'matrix-pilot')

	// Auth and 404 guards.
	assert.equal((await api('/api/canvases/matrix-pilot/review/matrix', { auth: false })).status, 401)
	assert.equal((await api('/api/canvases/missing/review/matrix')).status, 404)
	assert.equal((await api('/api/canvases/missing/review/matrix', { method: 'PUT', body: unitBuild1 })).status, 404)

	// Empty state before first PUT.
	const empty = await (await api('/api/canvases/matrix-pilot/review/matrix')).json()
	assert.equal(empty.protocol, MATRIX_PROTOCOL)
	assert.equal(empty.current, null)
	assert.deepEqual(empty.history, [])
	assert.equal(empty.diff, null)

	// Invalid PUT returns 400.
	const badPut = await api('/api/canvases/matrix-pilot/review/matrix', {
		method: 'PUT',
		body: { build: { commit: '' }, viewports: [390, 1440], routes: [] },
	})
	assert.equal(badPut.status, 400)

	// Post real review revisions for 3 routes × 2 viewports (Build 1).
	const rHome390v1 = await postReview('matrix-pilot', 'route:home:390', 'Home 390px', 'm-h-390-1')
	const rHome1440v1 = await postReview('matrix-pilot', 'route:home:1440', 'Home 1440px', 'm-h-1440-1')
	const rPricing390v1 = await postReview('matrix-pilot', 'route:pricing:390', 'Pricing 390px', 'm-p-390-1')
	const rPricing1440v1 = await postReview('matrix-pilot', 'route:pricing:1440', 'Pricing 1440px', 'm-p-1440-1')
	const rSettings390v1 = await postReview('matrix-pilot', 'route:settings:390', 'Settings 390px', 'm-s-390-1')
	const rSettings1440v1 = await postReview('matrix-pilot', 'route:settings:1440', 'Settings 1440px', 'm-s-1440-1')

	const liveBuild1 = makeManifest('1111aaaa2222', 'main', '2026-04-12T08:00:00Z', {
		home390: rHome390v1.id,
		home1440: rHome1440v1.id,
		pricing390: rPricing390v1.id,
		pricing1440: rPricing1440v1.id,
		settings390: rSettings390v1.id,
		settings1440: rSettings1440v1.id,
	})
	const put1Res = await api('/api/canvases/matrix-pilot/review/matrix', { method: 'PUT', body: liveBuild1 })
	assert.equal(put1Res.status, 200)
	const put1 = await put1Res.json()
	assert.equal(put1.current.build.commit, '1111aaaa2222')
	assert.equal(put1.history.length, 0)
	assert.equal(put1.diff, null)

	// Idempotent PUT of identical manifest does not grow history.
	const put1Again = await (await api('/api/canvases/matrix-pilot/review/matrix', { method: 'PUT', body: liveBuild1 })).json()
	assert.equal(put1Again.history.length, 0)

	// Build 2 updates Pricing (390px + 1440px) via new review revisions, stored through CLI.
	const rPricing390v2 = await postReview('matrix-pilot', 'route:pricing:390', 'Pricing 390px v2', 'm-p-390-2', rPricing390v1.id)
	const rPricing1440v2 = await postReview('matrix-pilot', 'route:pricing:1440', 'Pricing 1440px v2', 'm-p-1440-2', rPricing1440v1.id)
	const liveBuild2 = makeManifest('3333bbbb4444', 'feat/pricing-v2', '2026-04-12T09:15:00Z', {
		home390: rHome390v1.id,
		home1440: rHome1440v1.id,
		pricing390: rPricing390v2.id,
		pricing1440: rPricing1440v2.id,
		settings390: rSettings390v1.id,
		settings1440: rSettings1440v1.id,
	})
	const b1File = join(temp, 'build1.json')
	const b2File = join(temp, 'build2.json')
	writeFileSync(b1File, JSON.stringify(liveBuild1, null, 2))
	writeFileSync(b2File, JSON.stringify(liveBuild2, null, 2))

	const cliPut2 = await cli('--canvas', 'matrix-pilot', 'review', 'matrix', 'put', b2File)
	assert.equal(cliPut2.current.build.commit, '3333bbbb4444')
	assert.equal(cliPut2.history.length, 1)
	assert.equal(cliPut2.diff.summary.changed, 2)
	assert.equal(cliPut2.diff.summary.unchanged, 4)

	// Restart server and verify persistence.
	await stop()
	await start()
	const afterRestart = await cli('--canvas', 'matrix-pilot', 'review', 'matrix')
	assert.equal(afterRestart.current.build.commit, '3333bbbb4444')
	assert.equal(afterRestart.history.length, 1)
	assert.equal(afterRestart.diff.summary.changed, 2)

	// CLI graph + diff helpers.
	const cliTg = await cli('--canvas', 'matrix-pilot', 'review', 'matrix', 'graph')
	assert.equal(cliTg.tg, 1)
	assert.equal(cliTg.groups.length, 3)
	assert.equal(cliTg.nodes.length, 7)
	const cliDiff = await cli('--canvas', 'matrix-pilot', 'review', 'matrix', 'diff', b1File, b2File)
	assert.equal(cliDiff.summary.changed, 2)
	assert.equal(cliDiff.summary.unchanged, 4)

	// Every capture card's reviewImageUrl resolves to a live authenticated PNG without byte duplication.
	for (const card of cliTg.nodes.filter((n) => n.meta?.kind === 'review-matrix-capture')) {
		const imgRes = await api(card.meta.reviewImageUrl)
		assert.equal(imgRes.status, 200, card.meta.reviewImageUrl)
		assert.equal(imgRes.headers.get('content-type'), 'image/png')
		assert.equal(Buffer.from(await imgRes.arrayBuffer()).toString('base64'), pngBase64)
	}

	console.log('ok  review-matrix HTTP + CLI: PUT/GET persistence, restart survival, diff, TG graph, and authenticated image refs')
} finally {
	await stop()
	rmSync(temp, { recursive: true, force: true })
}
