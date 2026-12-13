// Round-trip verification for embedded Toucan scene JSON in PNG (tEXt + CRC32) and SVG (<metadata data-toucan-scene>).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, embedSceneInPng, embedSceneInSvg, extractSceneFromPng, extractSceneFromSvg, SCENE_KEYWORD } from '../lib/scene-embed.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin/toucan.mjs')

// Minimal valid 1x1 transparent PNG (IHDR + IDAT + IEND)
const MINIMAL_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64',
)

const SAMPLE_SCENE = {
	version: 1,
	canvas: 'demo',
	nodes: [
		{ key: 'api', text: 'API Gateway', detail: 'Routes <https> & checks "tokens" — café 🚀' },
		{ key: 'db', text: 'Postgres', detail: 'Primary store ]]> safe' },
	],
	edges: [{ from: 'api', to: 'db', label: 'SQL' }],
}

const UPDATED_SCENE = {
	version: 1,
	canvas: 'demo',
	nodes: [{ key: 'only', text: 'Replaced node' }],
	edges: [],
}

function listPngChunks(buf) {
	const chunks = []
	let offset = 8
	while (offset + 12 <= buf.length) {
		const length = buf.readUInt32BE(offset)
		const type = buf.subarray(offset + 4, offset + 8).toString('ascii')
		const data = buf.subarray(offset + 8, offset + 8 + length)
		const storedCrc = buf.readUInt32BE(offset + 8 + length)
		const computedCrc = crc32(buf.subarray(offset + 4, offset + 8 + length))
		assert.equal(storedCrc, computedCrc, `CRC32 mismatch for PNG chunk ${type}`)
		chunks.push({ type, data })
		offset += 12 + length
	}
	assert.equal(offset, buf.length, 'PNG chunks must end cleanly at EOF')
	return chunks
}

// 1. PNG lossless round-trip + CRC32 integrity
assert.equal(extractSceneFromPng(MINIMAL_PNG), null, 'plain PNG has no embedded scene')
const embeddedPng = embedSceneInPng(MINIMAL_PNG, SAMPLE_SCENE)
const chunks = listPngChunks(embeddedPng)
assert.equal(chunks[chunks.length - 1].type, 'IEND', 'IEND must remain the final chunk')
const textChunks = chunks.filter((c) => c.type === 'tEXt' && c.data.subarray(0, c.data.indexOf(0)).toString('utf8') === SCENE_KEYWORD)
assert.equal(textChunks.length, 1, 'exactly one toucanScene tEXt chunk')
assert.deepEqual(extractSceneFromPng(embeddedPng), SAMPLE_SCENE, 'PNG round-trip is lossless')

// 2. PNG idempotent re-embed
const reEmbeddedPng = embedSceneInPng(embeddedPng, UPDATED_SCENE)
const chunks2 = listPngChunks(reEmbeddedPng)
const textChunks2 = chunks2.filter((c) => c.type === 'tEXt' && c.data.subarray(0, c.data.indexOf(0)).toString('utf8') === SCENE_KEYWORD)
assert.equal(textChunks2.length, 1, 're-embedding replaces previous toucanScene chunk')
assert.deepEqual(extractSceneFromPng(reEmbeddedPng), UPDATED_SCENE, 're-embedded PNG extracts updated scene')

// 3. PNG CRC mismatch detection & non-PNG handling
const corrupted = Buffer.from(embeddedPng)
const idx = corrupted.indexOf(Buffer.from(SCENE_KEYWORD))
corrupted[idx + SCENE_KEYWORD.length + 5] ^= 0xff
assert.throws(() => extractSceneFromPng(corrupted), /CRC mismatch/)
assert.equal(extractSceneFromPng(Buffer.from('not a png')), null)
assert.throws(() => embedSceneInPng(Buffer.from('not a png'), SAMPLE_SCENE), /Not a valid PNG/)
console.log('ok  scene-embed: PNG tEXt chunk round-trip, CRC32 check, and idempotent re-embed')

// 4. SVG lossless round-trip + idempotent re-embed
const SAMPLE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><title>Demo</title><rect width="100" height="100"/></svg>'
assert.equal(extractSceneFromSvg(SAMPLE_SVG), null, 'plain SVG has no embedded scene')
const embeddedSvg = embedSceneInSvg(SAMPLE_SVG, SAMPLE_SCENE)
assert.match(embeddedSvg, /<metadata data-toucan-scene="1">/, 'SVG contains data-toucan-scene metadata')
assert.doesNotMatch(embeddedSvg, /<https>/, 'XML angle brackets are escaped inside SVG metadata')
assert.deepEqual(extractSceneFromSvg(embeddedSvg), SAMPLE_SCENE, 'SVG round-trip is lossless')

const reEmbeddedSvg = embedSceneInSvg(embeddedSvg, UPDATED_SCENE)
assert.equal((reEmbeddedSvg.match(/data-toucan-scene/g) ?? []).length, 1, 're-embedding SVG replaces old metadata')
assert.deepEqual(extractSceneFromSvg(reEmbeddedSvg), UPDATED_SCENE, 're-embedded SVG extracts updated scene')
assert.throws(() => embedSceneInSvg('<div>not svg</div>', SAMPLE_SCENE), /Not a valid SVG/)
console.log('ok  scene-embed: SVG <metadata data-toucan-scene> round-trip and idempotent re-embed')

// 5. CLI integration: `toucan import` rejects plain PNG/SVG with an actionable error (no stack trace)
const work = mkdtempSync(join(tmpdir(), 'toucan-scene-check-'))
const home = mkdtempSync(join(tmpdir(), 'toucan-scene-home-'))
try {
	const plainPngPath = join(work, 'plain.png')
	const plainSvgPath = join(work, 'plain.svg')
	writeFileSync(plainPngPath, MINIMAL_PNG)
	writeFileSync(plainSvgPath, SAMPLE_SVG)
	const cliEnv = { ...process.env, HOME: home, TOUCAN_NO_AUTOSTART: '1', TOUCAN_URL: 'http://127.0.0.1:1', TOUCAN_TOKEN: 'test-token' }
	for (const k of ['TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete cliEnv[k]
	for (const file of [plainPngPath, plainSvgPath]) {
		const r = spawnSync(process.execPath, [BIN, '--canvas', 'demo', 'import', file], {
			cwd: work,
			env: cliEnv,
			encoding: 'utf8',
		})
		assert.equal(r.status, 1, `import ${file} should exit 1`)
		assert.match(r.stderr, /no embedded toucanScene found/, `actionable error for ${file}`)
		assert.doesNotMatch(r.stderr, /\bat (JSON\.parse|readFileSync|Module\.)/, 'no raw stack trace')
	}
	console.log('ok  scene-embed: CLI import surfaces actionable error for PNG/SVG without embedded scene')
} finally {
	rmSync(work, { recursive: true, force: true })
	rmSync(home, { recursive: true, force: true })
}
