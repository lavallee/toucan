// CLI ergonomics: --version, subcommand --help/-h without server autostart or creating files,
// and actionable errors (no raw Node stack traces) on missing or malformed input files.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin/toucan.mjs')
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version

const work = mkdtempSync(join(tmpdir(), 'toucan-cli-check-'))
const home = mkdtempSync(join(tmpdir(), 'toucan-cli-home-'))
const env = {
	...process.env,
	HOME: home,
	TOUCAN_NO_AUTOSTART: '1',
	TOUCAN_URL: 'http://127.0.0.1:1',
	TOUCAN_TOKEN: 'test-token',
}
for (const k of ['TOUCAN_CANVAS', 'TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME']) delete env[k]

const run = (args, extraEnv = {}) =>
	spawnSync(process.execPath, [BIN, ...args], {
		cwd: work,
		env: { ...env, ...extraEnv },
		encoding: 'utf8',
	})

try {
	// --version / -v
	for (const flag of ['--version', '-v', 'version']) {
		const r = run([flag])
		assert.equal(r.status, 0, `${flag} exit status`)
		assert.equal(r.stdout.trim(), VERSION, `${flag} output`)
	}
	console.log(`ok  cli: --version/-v/version print ${VERSION}`)

	// Root --help and subcommand --help/-h never start a server or create files
	for (const args of [['--help'], ['-h'], ['help'], ['help', 'draw'], ['draw', '--help'], ['draw', '-h'], ['screenshot', '--help'], ['import', '-h'], ['start', '--help'], ['stop', '--help']]) {
		const r = run(args, { TOUCAN_URL: '', TOUCAN_TOKEN: '' })
		assert.equal(r.status, 0, `toucan ${args.join(' ')} exit status (stderr: ${r.stderr})`)
		assert.ok(r.stdout.trim().length > 0, `toucan ${args.join(' ')} stdout`)
		assert.equal(existsSync(join(work, '--help')), false, `toucan ${args.join(' ')} must not create --help file`)
		assert.equal(existsSync(join(work, '-h')), false, `toucan ${args.join(' ')} must not create -h file`)
	}
	assert.match(run(['draw', '--help']).stdout, /draw FILE\|-/, 'draw --help shows draw usage')
	assert.match(run(['screenshot', '--help']).stdout, /screenshot \[OUT\.png\]/, 'screenshot --help shows screenshot usage')
	console.log('ok  cli: subcommand --help/-h prints usage, exits 0, and never creates files or starts a server')

	// Actionable errors on missing / invalid JSON files (no raw stack traces)
	const badJson = join(work, 'bad.json')
	writeFileSync(badJson, '{not valid json')

	for (const [args, pattern] of [
		[['draw', join(work, 'missing.json')], /toucan: file not found:/],
		[['draw', badJson], /toucan: invalid JSON in /],
		[['import', join(work, 'missing.tg.json')], /toucan: file not found:/],
		[['import', badJson], /toucan: could not parse /],
	]) {
		const r = run(['--canvas', 'demo', ...args])
		assert.equal(r.status, 1, `toucan ${args.join(' ')} should exit 1`)
		assert.match(r.stderr, pattern, `toucan ${args.join(' ')} actionable error`)
		assert.doesNotMatch(r.stderr, /\bat (JSON\.parse|readFileSync|Module\.)/, `toucan ${args.join(' ')} must not print raw stack trace`)
	}
	console.log('ok  cli: missing and malformed files fail with actionable errors and no stack traces')
} finally {
	rmSync(work, { recursive: true, force: true })
	rmSync(home, { recursive: true, force: true })
}
