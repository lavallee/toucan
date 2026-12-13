// Deterministic regression checks for live browser UI wiring:
//   1. app/ExportMenu.tsx exposes OCIF v0.7 export in FILES.
//   2. app/Review.tsx wires LivePreviewTrigger onto handoff cards when appUrl is present.
//   3. app/App.tsx wires ReviewRituals into the canvas top bar chrome (idle until clicked)
//      passing active selected shape/frame keys from the editor.
// Run: node scripts/ui-wiring-check.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildHandoffCard } from '../lib/spatial-browse.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')

// 1. ExportMenu.tsx includes OCIF v0.7 in FILES
{
	const src = read('app/ExportMenu.tsx')
	const filesMatch = src.match(/const\s+FILES\s*=\s*\[([\s\S]*?)\]/)
	assert.ok(filesMatch, 'app/ExportMenu.tsx defines FILES array')
	const filesBody = filesMatch[1]
	assert.match(
		filesBody,
		/\{\s*format:\s*['"]ocif['"],\s*ext:\s*['"]ocif\.json['"],\s*label:\s*['"]OCIF v0\.7['"],\s*about:\s*['"]Open Canvas Interchange Format['"]\s*\}/,
		'app/ExportMenu.tsx FILES includes OCIF v0.7 entry',
	)
}

// 2. Review.tsx wires LivePreviewTrigger onto handoff cards when appUrl is present
{
	const src = read('app/Review.tsx')
	assert.match(
		src,
		/import\s*\{[^}]*\bLivePreviewTrigger\b[^}]*\}\s*from\s*['"]\.\/LivePreview['"]/,
		'app/Review.tsx imports LivePreviewTrigger from ./LivePreview',
	)
	assert.match(
		src,
		/handoffCard\.links\.app\s*&&\s*<LivePreviewTrigger\b[^>]*url=\{handoffCard\.links\.app\}/,
		'app/Review.tsx gates LivePreviewTrigger on handoffCard.links.app',
	)

	// Verify handoff card contract that drives LivePreviewTrigger visibility
	const withApp = buildHandoffCard({ route: '/dashboard', appUrl: 'http://localhost:3000/dashboard' })
	assert.equal(withApp.links.app, 'http://localhost:3000/dashboard')
	const withoutApp = buildHandoffCard({ route: '/dashboard' })
	assert.equal(withoutApp.links.app, null)
	const unsafeApp = buildHandoffCard({ route: '/dashboard', appUrl: 'javascript:alert(1)' })
	assert.equal(unsafeApp.links.app, null)
}

// 3. App.tsx wires ReviewRituals into canvas top chrome (idle until clicked) with editor selection keys
{
	const src = read('app/App.tsx')
	assert.match(
		src,
		/import\s*\{[^}]*\bReviewRituals\b[^}]*\}\s*from\s*['"]\.\/ReviewRituals['"]/,
		'app/App.tsx imports ReviewRituals from ./ReviewRituals',
	)
	assert.match(
		src,
		/import\s*\{[^}]*\bLivePreview\b[^}]*\}\s*from\s*['"]\.\/LivePreview['"]/,
		'app/App.tsx imports LivePreview from ./LivePreview',
	)
	assert.match(src, /<LivePreview\s*\/>/, 'app/App.tsx mounts <LivePreview />')
	assert.match(src, /TopPanel:\s*ReviewRitualsTopBar/, 'app/App.tsx wires ReviewRitualsTopBar into TLComponents.TopPanel')
	assert.match(src, /function\s+ReviewRitualsTopBar\b[\s\S]*?useState\(false\)/, 'ReviewRitualsTopBar starts collapsed/idle')
	assert.match(src, /if\s*\(\s*headless\s*\)\s*return\s+null/, 'ReviewRitualsTopBar stays hidden in headless mode')
	assert.match(src, /editor\s*\.getSelectedShapes\(\)/, 'ActiveReviewRituals reads selected shapes from editor')
	assert.match(src, /<ReviewRituals\b[^>]*selectedKeys=\{selectedKeys\}/, 'ActiveReviewRituals passes selectedKeys to ReviewRituals')
}

// 4. ExcalidrawApp.tsx mounts <LivePreview /> for Review parity with App.tsx
{
	const src = read('app/ExcalidrawApp.tsx')
	assert.match(
		src,
		/import\s*\{[^}]*\bLivePreview\b[^}]*\}\s*from\s*['"]\.\/LivePreview['"]/,
		'app/ExcalidrawApp.tsx imports LivePreview from ./LivePreview',
	)
	assert.match(src, /<LivePreview\s*\/>/, 'app/ExcalidrawApp.tsx mounts <LivePreview />')
}

console.log('ok  ui-wiring: ExportMenu OCIF v0.7, Review LivePreviewTrigger, App & ExcalidrawApp LivePreview, App ReviewRituals top bar verified')
