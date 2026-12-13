import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXCLUDE = new Set(['install-check.mjs'])

const checks = readdirSync(join(ROOT, 'scripts'))
	.filter((f) => f.endsWith('-check.mjs') && !EXCLUDE.has(f))
	.sort()

for (const file of checks) {
	const r = spawnSync(process.execPath, [join(ROOT, 'scripts', file)], { cwd: ROOT, stdio: 'inherit' })
	if (r.status !== 0) process.exit(r.status ?? 1)
}
