// Inject the site's Google Tag Manager / Analytics snippet into every built HTML page
// right before GitHub Pages upload (after `artoo verify`, which enforces offline-only artifacts).
//   node scripts/inject-analytics.mjs [DIR]   (default: website/site)
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const GTM_ID = 'GTM-5KKW832H'
const SNIPPET = `<script async src="https://www.googletagmanager.com/gtm.js?id=${GTM_ID}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>`

const dir = process.argv[2] || 'website/site'
const walk = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : [p])
const htmlFiles = walk(dir).filter((f) => f.endsWith('.html'))

let updated = 0
for (const file of htmlFiles) {
	const src = readFileSync(file, 'utf8')
	if (src.includes(GTM_ID)) continue
	const idx = src.indexOf('</head>')
	if (idx === -1) continue
	const next = `${src.slice(0, idx)}${SNIPPET}\n${src.slice(idx)}`
	writeFileSync(file, next, 'utf8')
	updated += 1
}

console.log(`ok  injected ${GTM_ID} into ${updated}/${htmlFiles.length} HTML files in ${dir}`)
