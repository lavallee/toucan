// Config directory discovery (lib/paths.mjs): TOUCAN_CONFIG_DIR, then XDG_CONFIG_HOME/toucan, then ~/.config/toucan.
// Never touches the real home directory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { configHome } from '../lib/paths.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PATHS_URL = pathToFileURL(join(ROOT, 'lib/paths.mjs')).href

// Pure configHome() precedence
assert.equal(
	configHome({ env: { TOUCAN_CONFIG_DIR: '/custom/cfg', XDG_CONFIG_HOME: '/xdg' }, home: '/h' }),
	resolve('/custom/cfg'),
	'TOUCAN_CONFIG_DIR wins over XDG_CONFIG_HOME and home',
)
assert.equal(
	configHome({ env: { TOUCAN_CONFIG_DIR: '', XDG_CONFIG_HOME: '/xdg' }, home: '/h' }),
	join('/xdg', 'toucan'),
	'empty TOUCAN_CONFIG_DIR falls through to XDG_CONFIG_HOME',
)
assert.equal(
	configHome({ env: { XDG_CONFIG_HOME: '/xdg' }, home: '/h' }),
	join('/xdg', 'toucan'),
	'XDG_CONFIG_HOME appends toucan',
)
assert.equal(
	configHome({ env: { XDG_CONFIG_HOME: '' }, home: '/h' }),
	join('/h', '.config/toucan'),
	'empty XDG_CONFIG_HOME falls through to home/.config/toucan',
)
assert.equal(
	configHome({ env: {}, home: '/h' }),
	join('/h', '.config/toucan'),
	'default falls back to home/.config/toucan',
)
assert.equal(
	configHome({ env: { TOUCAN_CONFIG_DIR: 'relative/toucan-cfg' }, home: '/h' }),
	resolve('relative/toucan-cfg'),
	'relative TOUCAN_CONFIG_DIR is resolved',
)
console.log('ok  paths: configHome() precedence (TOUCAN_CONFIG_DIR > XDG_CONFIG_HOME > home)')

// Module-level exports and ensureToken() isolation in fresh processes
const tmp = mkdtempSync(join(tmpdir(), 'toucan-paths-check-'))
const probe = (extraEnv) => {
	const env = { ...process.env }
	for (const k of ['TOUCAN_CONFIG_DIR', 'XDG_CONFIG_HOME', 'HOME', 'USERPROFILE']) delete env[k]
	Object.assign(env, extraEnv)
	const code = `
		import { CONFIG_DIR, CONFIG, PROJECTS, AGENTS, ensureToken } from ${JSON.stringify(PATHS_URL)};
		const token = ensureToken();
		console.log(JSON.stringify({ CONFIG_DIR, CONFIG, PROJECTS, AGENTS, token }));
	`
	return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' }))
}

try {
	// 1. TOUCAN_CONFIG_DIR isolates writes away from both XDG_CONFIG_HOME and HOME
	const home1 = join(tmp, 'case1-home')
	const xdg1 = join(tmp, 'case1-xdg')
	const custom1 = join(tmp, 'case1-custom')
	const r1 = probe({ HOME: home1, USERPROFILE: home1, XDG_CONFIG_HOME: xdg1, TOUCAN_CONFIG_DIR: custom1 })
	assert.equal(r1.CONFIG_DIR, custom1)
	assert.equal(r1.CONFIG, join(custom1, 'server.json'))
	assert.equal(r1.PROJECTS, join(custom1, 'projects.json'))
	assert.equal(r1.AGENTS, join(custom1, 'agents.json'))
	assert.equal(JSON.parse(readFileSync(join(custom1, 'server.json'), 'utf8')).token, r1.token)
	assert.equal(existsSync(join(xdg1, 'toucan/server.json')), false, 'XDG_CONFIG_HOME untouched when TOUCAN_CONFIG_DIR is set')
	assert.equal(existsSync(join(home1, '.config/toucan/server.json')), false, 'HOME untouched when TOUCAN_CONFIG_DIR is set')

	// 2. XDG_CONFIG_HOME isolates writes away from HOME
	const home2 = join(tmp, 'case2-home')
	const xdg2 = join(tmp, 'case2-xdg')
	const r2 = probe({ HOME: home2, USERPROFILE: home2, XDG_CONFIG_HOME: xdg2 })
	assert.equal(r2.CONFIG_DIR, join(xdg2, 'toucan'))
	assert.equal(r2.CONFIG, join(xdg2, 'toucan/server.json'))
	assert.equal(r2.PROJECTS, join(xdg2, 'toucan/projects.json'))
	assert.equal(r2.AGENTS, join(xdg2, 'toucan/agents.json'))
	assert.equal(JSON.parse(readFileSync(join(xdg2, 'toucan/server.json'), 'utf8')).token, r2.token)
	assert.equal(existsSync(join(home2, '.config/toucan/server.json')), false, 'HOME untouched when XDG_CONFIG_HOME is set')

	// 3. Default fallback uses HOME/.config/toucan
	const home3 = join(tmp, 'case3-home')
	const r3 = probe({ HOME: home3, USERPROFILE: home3 })
	assert.equal(r3.CONFIG_DIR, join(home3, '.config/toucan'))
	assert.equal(r3.CONFIG, join(home3, '.config/toucan/server.json'))
	assert.equal(r3.PROJECTS, join(home3, '.config/toucan/projects.json'))
	assert.equal(r3.AGENTS, join(home3, '.config/toucan/agents.json'))
	assert.equal(JSON.parse(readFileSync(join(home3, '.config/toucan/server.json'), 'utf8')).token, r3.token)

	console.log('ok  paths: CONFIG_DIR/CONFIG/PROJECTS/AGENTS and ensureToken() respect TOUCAN_CONFIG_DIR, XDG_CONFIG_HOME, and default fallback')
} finally {
	rmSync(tmp, { recursive: true, force: true })
}
