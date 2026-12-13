// Guards lazy-load boundaries so heavy libraries (elkjs, shiki, streamdown, mermaid, Excalidraw, tldraw)
// never leak back into the initial entry or shared canvas chrome chunk.
// Runs static source checks always, and also verifies built chunk budgets when dist/assets is present.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function walk(dir) {
	const out = []
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry)
		if (statSync(full).isDirectory()) out.push(...walk(full))
		else if (/\.(?:[cm]?js|tsx?)$/.test(entry)) out.push(full)
	}
	return out
}

// Match static `import ... from 'spec'` or `import 'spec'` (excluding `import type ...`).
const STATIC_IMPORT = /^\s*import\s+(?!type\b)(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm

function staticImports(file) {
	const src = readFileSync(file, 'utf8')
	const specs = []
	for (const m of src.matchAll(STATIC_IMPORT)) specs.push(m[1])
	return specs
}

const appFiles = walk(join(ROOT, 'app'))
const libFiles = walk(join(ROOT, 'lib'))
const allFiles = [...appFiles, ...libFiles]

const violations = []
const sharedNeutral = new Set([
	'app/main.tsx',
	'app/Index.tsx',
	'app/CanvasFrame.tsx',
	'app/Details.tsx',
	'app/relay.ts',
	'app/Chat.tsx',
	'app/References.tsx',
	'app/Threads.tsx',
	'app/ExcalidrawApp.tsx',
])

for (const file of allFiles) {
	const rel = relative(ROOT, file).replaceAll('\\', '/')
	for (const spec of staticImports(file)) {
		if (spec === 'elkjs' || spec.startsWith('elkjs/')) {
			violations.push(`${rel}: static import of "${spec}" (use lazy getElk() from lib/elk.mjs)`)
		}
		if (spec === 'mermaid' || spec.startsWith('mermaid/')) {
			violations.push(`${rel}: static import of "${spec}" (must be dynamically imported)`)
		}
		if (spec === 'shiki' || spec.startsWith('shiki/')) {
			violations.push(`${rel}: static import of "${spec}" (must be dynamically imported inside app/lib/highlighter.tsx)`)
		}
		if ((spec === 'streamdown' || spec.startsWith('streamdown/')) && rel !== 'app/components/markdown-impl.tsx') {
			violations.push(`${rel}: static import of "${spec}" (only allowed in lazy app/components/markdown-impl.tsx)`)
		}
		if ((spec === '@excalidraw/excalidraw' || spec.startsWith('@excalidraw/excalidraw/')) && rel !== 'app/ExcalidrawApp.tsx') {
			violations.push(`${rel}: static import of "${spec}" (only allowed in lazy app/ExcalidrawApp.tsx)`)
		}
		if (sharedNeutral.has(rel) && (spec === 'tldraw' || spec.startsWith('tldraw/') || spec === './kits')) {
			violations.push(`${rel}: engine-neutral module statically imports "${spec}"`)
		}
	}
}

assert.deepEqual(violations, [], `bundle boundary violations:\n  ${violations.join('\n  ')}`)

// Verify key dynamic import boundaries exist.
const mainSrc = readFileSync(join(ROOT, 'app/main.tsx'), 'utf8')
assert.match(mainSrc, /import\(['"]\.\/App['"]\)/, 'app/main.tsx lazy-loads ./App')
assert.match(mainSrc, /import\(['"]\.\/ExcalidrawApp['"]\)/, 'app/main.tsx lazy-loads ./ExcalidrawApp')

const mdSrc = readFileSync(join(ROOT, 'app/components/markdown.tsx'), 'utf8')
assert.match(mdSrc, /import\(['"]\.\/markdown-impl['"]\)/, 'app/components/markdown.tsx lazy-loads ./markdown-impl')

const elkSrc = readFileSync(join(ROOT, 'lib/elk.mjs'), 'utf8')
assert.match(elkSrc, /import\(['"]elkjs\/lib\/elk\.bundled\.js['"]\)/, 'lib/elk.mjs lazy-loads elkjs')

console.log(`ok  bundle: static lazy-load boundaries clean across ${allFiles.length} modules`)

// Verify built chunk sizes and static chunk imports when dist/assets is present.
const assetsDir = join(ROOT, 'dist/assets')
if (existsSync(assetsDir)) {
	const jsFiles = readdirSync(assetsDir).filter((f) => f.endsWith('.js'))
	const findChunk = (prefix) => jsFiles.find((f) => f.startsWith(prefix))

	const indexChunk = findChunk('index-')
	const detailsChunk = findChunk('Details-')
	const appChunk = findChunk('App-')
	const excalidrawChunk = findChunk('ExcalidrawApp-')
	const elkChunk = findChunk('elk.bundled-')
	const markdownChunk = findChunk('markdown-impl-')

	assert.ok(indexChunk, 'dist/assets has index-*.js')
	assert.ok(detailsChunk, 'dist/assets has Details-*.js')
	assert.ok(appChunk, 'dist/assets has App-*.js')
	assert.ok(excalidrawChunk, 'dist/assets has ExcalidrawApp-*.js')
	assert.ok(elkChunk, 'dist/assets has lazy elk.bundled-*.js')
	assert.ok(markdownChunk, 'dist/assets has lazy markdown-impl-*.js')

	const sizeKB = (f) => statSync(join(assetsDir, f)).size / 1024
	const detailsKB = sizeKB(detailsChunk)
	const indexKB = sizeKB(indexChunk)
	assert.ok(detailsKB < 500, `Details chunk too large: ${detailsKB.toFixed(1)} kB (limit: 500 kB)`)
	assert.ok(indexKB < 500, `index chunk too large: ${indexKB.toFixed(1)} kB (limit: 500 kB)`)

	const chunkStaticImports = (f) => {
		const code = readFileSync(join(assetsDir, f), 'utf8')
		return [...code.matchAll(/import\s*(?:[^'"]*?\s+from\s*)?["']\.\/([^"']+)["']/g)].map((m) => m[1])
	}

	const forbiddenFor = (name, chunk, disallowed) => {
		const imps = chunkStaticImports(chunk)
		for (const bad of disallowed) {
			if (!bad) continue
			assert.ok(!imps.includes(bad), `${name} (${chunk}) must not statically import ${bad}`)
		}
	}

	forbiddenFor('index', indexChunk, [appChunk, excalidrawChunk, elkChunk, markdownChunk])
	forbiddenFor('Details', detailsChunk, [appChunk, excalidrawChunk, elkChunk, markdownChunk])
	forbiddenFor('App', appChunk, [excalidrawChunk, elkChunk, markdownChunk])
	forbiddenFor('ExcalidrawApp', excalidrawChunk, [appChunk, elkChunk, markdownChunk])

	console.log(`ok  bundle: dist budgets clean (index=${indexKB.toFixed(1)} kB, Details=${detailsKB.toFixed(1)} kB; elk & markdown split)`)
}
