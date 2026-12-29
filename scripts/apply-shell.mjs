// Puts the shared Lyra Forge head, header and footer into every page of the built site. artoo writes the pages, so this runs
// after `artoo build website` and before the checks and the analytics snippet; running it again changes nothing.
//
//   node scripts/apply-shell.mjs            insert website/shell/*.html into website/site/*.html
//   node scripts/apply-shell.mjs --check    fail if a built page is missing the shell or has an old one
//   node scripts/apply-shell.mjs --update   take the partials from explorer.html, after the shared shell itself has changed
//
// The shell comes from the kit repository, which keeps explorer.html (the one tracked page) and website/site/lf/ up to date.
// website/shell/ holds the same three regions, so a build needs nothing outside this repository.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const WEBSITE = resolve(dirname(fileURLToPath(import.meta.url)), '../website')
const SITE = join(WEBSITE, 'site'), SHELL = join(WEBSITE, 'shell')
const PARTS = ['head', 'header', 'footer']
const partial = (part) => join(SHELL, `${part}.html`)
const region = (part) => new RegExp(`<!-- lf:${part} -->\\n?([\\s\\S]*?)\\n?<!-- /lf:${part} -->`)

if (process.argv.includes('--update')) {
	const explorer = readFileSync(join(SITE, 'explorer.html'), 'utf8')
	for (const part of PARTS) {
		const found = explorer.match(region(part))
		assert.ok(found?.[1], `explorer.html has no lf:${part} region`)
		// The header marks the page it came from; each page gets its own mark below.
		writeFileSync(partial(part), `${part === 'header' ? found[1].replaceAll(' aria-current="page"', '') : found[1]}\n`)
	}
	console.log('ok  website/shell updated from explorer.html')
}

const shell = Object.fromEntries(PARTS.map((part) => [part, readFileSync(partial(part), 'utf8').trimEnd()]))

function apply(html, name) {
	const block = (part) => {
		const body = part === 'header' ? shell.header.replace(`<a href="${name}">`, `<a href="${name}" aria-current="page">`) : shell[part]
		return `<!-- lf:${part} -->\n${body}\n<!-- /lf:${part} -->`
	}
	if (PARTS.every((part) => region(part).test(html))) {
		for (const part of PARTS) html = html.replace(region(part), () => block(part))
		return html
	}
	// A page fresh from artoo: its icon, share card and navigation give way to the shared ones.
	html = html
		.replace(/[ \t]*<link rel="icon"[^>]*>\n?/g, '')
		.replace(/[ \t]*<meta (?:name|property)="(?:twitter:card|twitter:image|og:image)(?::[a-z]+)?"[^>]*>\n?/g, '')
		.replace(/<nav class="site-nav"[\s\S]*?<\/nav>\n?/, '')
	if (!html.includes('admiralty-oss.css')) html = html.replace('<html', '<html data-lf="page"')
	html = html
		.replace('</head>', () => `${block('head')}\n</head>`)
		.replace(/<body[^>]*>/, (body) => `${body}\n${block('header')}`)
	const end = html.lastIndexOf('</body>')
	return `${html.slice(0, end)}${block('footer')}\n${html.slice(end)}`
}

const check = process.argv.includes('--check')
const pages = readdirSync(SITE).filter((f) => f.endsWith('.html')).sort()
const stale = []
for (const name of pages) {
	const file = join(SITE, name), html = readFileSync(file, 'utf8'), next = apply(html, name)
	for (const part of PARTS) assert.ok(region(part).test(next), `${name}: could not place the shared ${part}`)
	assert.ok(!next.includes('class="site-nav"'), `${name}: artoo's own navigation is still there`)
	if (next === html) continue
	stale.push(name)
	if (!check) writeFileSync(file, next)
}
if (check) assert.deepEqual(stale, [], 'pages without the current shell. Run node scripts/apply-shell.mjs')
console.log(`ok  shared shell on ${pages.length} pages${check ? '' : ` (${stale.length} written)`}`)
