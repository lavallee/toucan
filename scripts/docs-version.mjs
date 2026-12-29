// The package version owns the version shown in the site's shared header, including builds served offline.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const badge = `<span class="lf-ver">v${version}</span>`
// The header partial goes into every page artoo builds; the explorer is written by hand and tracked with its own copy.
for (const path of ['website/shell/header.html', 'website/site/explorer.html']) {
	const file = new URL(`../${path}`, import.meta.url)
	const source = readFileSync(file, 'utf8')
	const badges = source.match(/<span class="lf-ver">[^<]*<\/span>/g) ?? []
	assert.equal(badges.length, 1, `${path} must have exactly one version badge`)
	if (process.argv.includes('--write')) {
		if (badges[0] !== badge) writeFileSync(file, source.replace(badges[0], badge))
	} else assert.equal(badges[0], badge, `${path} version is stale. Run npm run docs:version.`)
}
