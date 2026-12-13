import { useCallback, useEffect, useRef, useState } from 'react'
import { TimerIcon, XIcon } from 'lucide-react'
import { Button } from '@lyra-forge/leyline/ui/button'
import * as tl from 'tldraw'
import { DefaultDashStyle, Tldraw, inlineBase64AssetStore, loadSnapshot, react, useEditor, useValue, type Editor, type TLComponents, type TLShapeId } from 'tldraw'
import 'tldraw/tldraw.css'
import { useSync } from '@tldraw/sync'
import { makeHelpers } from './helpers.js'
import { wsUrl, headless, api, canvasName } from './net'
import { tldrawDiagrams } from './diagram.js'
import { connectRelay, keepThumbnail, applySeed } from './relay'
import { tldrawThumbSignature } from '../lib/thumb-delta.mjs'
import { makeCopy } from './sandbox'
import { CanvasFrame } from './CanvasFrame'
import { AgentCursor, PulseBoxes, useAgents, usePulses } from './pulses'
import { ProposalBar } from './ProposalBar'
import { ThreadsLayer } from './Threads'
import { DetailsCard } from './Details'
import { LivePreview } from './LivePreview'
import { ReviewRituals } from './ReviewRituals'
import { keepPicturesWhole, overviewShowing, overviewVisibility, SystemOverview, systemFormat } from './Overview'
import { useFormat } from './formats'
import { myName, startComment } from './threads-store'
import { canvasThemes } from './canvas-palettes'
import { canvasShapeUtils, schemaShapeUtils } from './looks'
import { loadKits } from './kits'
import { bakeTools } from './bake.js'
import { getAppearance, setTheme, useAppearance, type Theme } from './theme'
import { cullToViewport, DEFAULT_CULL_MARGIN, intersectsViewport } from '../lib/canvas-lod.mjs'
import geist from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url'
import geistItalic from '@fontsource-variable/geist/files/geist-latin-wght-italic.woff2?url'

declare global {
	interface Window {
		editor: any
		toucan: any
	}
}

// "Clean" lettering: tldraw's default handwritten font files are swapped for Geist, so every canvas reads
// plainly (and measures and exports consistently) without touching a single shape. New shapes get clean outlines too.
const clean = getAppearance().lettering === 'clean'
const assetUrls = clean ? { fonts: { tldraw_draw: geist, tldraw_draw_bold: geist, tldraw_draw_italic: geistItalic, tldraw_draw_italic_bold: geistItalic } } : undefined
if (clean) DefaultDashStyle.setDefaultValue('solid')

/** Halos on shapes an agent just changed, and the cursors of agents at work, drawn in front of the canvas. */
function AgentPulses() {
	const pulses = usePulses()
	const agents = useAgents()
	// Avoid subscribing to camera updates on every pan/zoom frame when no pulses or agents are active.
	if (!pulses.length && !agents.length) return null
	return <ActiveAgentPulses pulses={pulses} agents={agents} />
}

function ActiveAgentPulses({ pulses, agents }: { pulses: ReturnType<typeof usePulses>; agents: ReturnType<typeof useAgents> }) {
	const editor = useEditor()
	const { x, y, z } = useValue('camera', () => editor.getCamera(), [editor])
	const viewport = useValue('pulse viewport', () => editor.getViewportPageBounds(), [editor])
	const cursors = useValue(
		'agent cursors',
		() =>
			agents.flatMap((a) => {
				// The first box it names or adds; an arrow only if it touched nothing else.
				const shapes = a.target.map((id: any) => editor.getShape(id)).filter(Boolean)
				const s = shapes.find((s) => s!.type !== 'arrow') ?? shapes[0]
				const b = s && editor.getShapePageBounds(s)
				const box = b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null
				if (!box || !intersectsViewport(box, viewport, DEFAULT_CULL_MARGIN)) return []
				return [{ a, box }]
			}),
		[editor, agents, viewport],
	)
	const groups = useValue(
		'agent pulses',
		() =>
			pulses.flatMap((p) => {
				const shapes = p.ids.map((id: any) => editor.getShape(id)).filter(Boolean)
				const boxes = cullToViewport(
					shapes.filter((s) => s.type !== 'arrow').map((s) => editor.getShapePageBounds(s)!).map(({ x, y, w, h }) => ({ x, y, w, h })),
					viewport,
					(b) => b,
					DEFAULT_CULL_MARGIN,
				)
				// Arrows glow along their path, not their bounding box.
				const lines = shapes
					.filter((s) => s.type === 'arrow' && intersectsViewport(editor.getShapePageBounds(s), viewport, DEFAULT_CULL_MARGIN))
					.map((s) => editor.getShapePageTransform(s).applyToPoints(editor.getShapeGeometry(s).vertices).map(({ x, y }) => ({ x, y })))
				if (!boxes.length && !lines.length) return []
				return [{ p, boxes, lines }]
			}),
		[editor, pulses, viewport],
	)
	if (!groups.length && !cursors.length) return null
	// In front of the canvas, so frames and filled shapes can't hide them; page space via the camera.
	return (
		<div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 2 }}>
			<div style={{ position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: `scale(${z}) translate(${x}px, ${y}px)` }}>
				{groups.map(({ p, boxes, lines }) => <PulseBoxes key={p.key} pulse={p} boxes={boxes} lines={lines} scale={z} />)}
				{cursors.map(({ a, box }) => <AgentCursor key={a.name} agent={a} box={box} scale={z} />)}
			</div>
		</div>
	)
}
function CanvasPaper() {
	const editor = useEditor()
	const backgroundColor = useValue('canvas paper', () => editor.getCurrentTheme().colors[editor.getColorMode()].background, [editor])
	return <div className="tl-background" style={{ backgroundColor }} />
}
function ActiveReviewRituals({ onClose }: { onClose: () => void }) {
	const editor = useEditor()
	const selectedKeys = useValue(
		'review rituals selection',
		() =>
			editor
				.getSelectedShapes()
				.map((s) => (typeof s.meta?.key === 'string' && s.meta.key.trim() ? s.meta.key : s.id.replace(/^shape:/, ''))),
		[editor],
	)
	return (
		<div className="toucan-ui pointer-events-auto mt-2 flex items-center gap-1">
			<ReviewRituals selectedKeys={selectedKeys} actor={myName() || 'human'} />
			<Button
				type="button"
				variant="ghost"
				size="icon-xs"
				onClick={onClose}
				aria-label="Hide review rituals"
				title="Hide review rituals"
				className="rounded-lg border bg-background shadow-sm"
			>
				<XIcon className="size-3.5" />
			</Button>
		</div>
	)
}
/** Compact top-bar toggle for async review rituals (timer + voting dots); stays idle until clicked. */
function ReviewRitualsTopBar() {
	const [open, setOpen] = useState(false)
	if (headless) return null
	if (!open) {
		return (
			<div className="toucan-ui pointer-events-auto mt-2">
				<Button
					type="button"
					variant="outline"
					size="xs"
					aria-expanded={false}
					onClick={() => setOpen(true)}
					title="Open review rituals (timer and voting dots)"
					className="bg-background shadow-sm"
				>
					<TimerIcon className="size-3.5" />
					<span>Rituals</span>
				</Button>
			</div>
		)
	}
	return <ActiveReviewRituals onClose={() => setOpen(false)} />
}
const components: TLComponents = { InFrontOfTheCanvas: AgentPulses, Background: CanvasPaper, TopPanel: ReviewRitualsTopBar }
const previewComponents: TLComponents = { Background: CanvasPaper }

/** A saved version, read-only: its own little store, stepped through without touching the live canvas. */
function VersionPreview({ data, licenseKey }: { data: any; licenseKey?: string }) {
	const editor = useRef<Editor | null>(null)
	const snapshot = (room: any) => ({ schema: room.schema, store: Object.fromEntries(room.documents.map((d: any) => [d.state.id, d.state])) })
	useEffect(() => {
		if (editor.current) loadSnapshot(editor.current.store, snapshot(data.room))
	}, [data])
	return (
		<Tldraw
			components={previewComponents}
			themes={canvasThemes}
			shapeUtils={canvasShapeUtils}
			initialTheme={getAppearance().palette}
			hideUi
			autoFocus={false}
			assetUrls={assetUrls}
			licenseKey={licenseKey}
			onMount={(e) => {
				editor.current = e
				loadSnapshot(e.store, snapshot(data.room))
				e.updateInstanceState({ isReadonly: true })
				e.zoomToFit({ animation: { duration: 0 } })
			}}
		/>
	)
}

/** The tldraw engine. */
export function App({ licenseKey }: { licenseKey?: string }) {
	const [status, setStatus] = useState('connecting')
	const [helpers, setHelpers] = useState<{ toucan: any; subscribe: (f: () => void) => () => void } | null>(null)
	const [editor, setEditor] = useState<Editor | null>(null)
	const { theme, palette } = useAppearance()
	const format = useFormat()
	useEffect(() => {
		systemFormat.set(format?.id === 'system')
	}, [format])
	useEffect(() => {
		editor?.user.updateUserPreferences({ colorScheme: theme })
	}, [editor, theme])

	const onMount = useCallback((editor: Editor) => {
		editor.user.updateUserPreferences({ colorScheme: getAppearance().theme })
		setEditor(editor)
		keepPicturesWhole(editor)
		const toucan = makeHelpers(editor)
		// Diagrams an engine lays out (app/diagram.js): placed and read here, and a person's gesture on one syncs it. The headless
		// page places and reads for agents but doesn't watch: nobody gestures there.
		;(toucan as any).diagram = tldrawDiagrams(editor, toucan, { call: api, canvas: canvasName })
		// Kits made from shapes drawn here (app/bake.js): `toucan kit bake`.
		;(toucan as any).kitTools = bakeTools(editor, toucan)
		const stopDiagrams = headless ? () => {} : (toucan as any).diagram.watch()
		// A hidden copy of the canvas, for trying a reflex without touching the real one (app/sandbox.tsx).
		;(toucan as any)._copy = makeCopy(editor, makeHelpers, assetUrls, licenseKey)
		setHelpers({ toucan, subscribe: (f) => editor.store.listen(f) })
		window.editor = editor
		window.toucan = toucan
		// The server's headless page shows up among the collaborators; say what it is.
		if (headless) editor.user.updateUserPreferences({ name: 'agent (headless)' })
		else if (myName()) editor.user.updateUserPreferences({ name: myName() })
		// The seed is fetched before the relay connects, so the first command can't get in ahead of it.
		const seeded = applySeed(toucan)
		const stopRelay = connectRelay({ editor, tl, toucan, ready: seeded, onKits: loadKits }, setStatus)
		const stopThumbnail = keepThumbnail(
			async () => {
				const ids = [...editor.getCurrentPageShapeIds()]
				const bounds = editor.getCurrentPageBounds()
				if (!ids.length || !bounds) return null
				// Not while the overview is showing: drawing it would flash every shape on screen, and it can wait.
				if (overviewShowing(editor)) return null
				const { blob } = await editor.toImage(ids, { format: 'png', scale: Math.min(1, 640 / bounds.w, 400 / bounds.h), pixelRatio: 2, background: true, darkMode: false, padding: 16 })
				return blob
			},
			(onChange) => editor.store.listen(onChange, { scope: 'document' }),
			() => {
				if (overviewShowing(editor)) return null
				return tldrawThumbSignature(editor.getCurrentPageShapesSorted(), editor.getCurrentPageBounds(), editor.getCurrentPageId(), getAppearance().palette)
			},
		)
		// A choice made in tldraw's own menu counts as the theme override too.
		const stopTheme = react('toucan theme', () => {
			const chosen = editor.user.getUserPreferences().colorScheme as Theme | undefined
			if (chosen && chosen !== getAppearance().theme) setTheme(chosen)
		})
		editor.zoomToFit({ animation: { duration: 0 } })
		return () => {
			stopRelay()
			stopThumbnail()
			stopTheme()
			stopDiagrams()
		}
	}, [])

	// One authoritative document per canvas on the server; every tab stays in sync.
	const store = useSync({ uri: wsUrl('/ws/sync'), assets: inlineBase64AssetStore, shapeUtils: schemaShapeUtils })
	useEffect(() => {
		loadKits()
	}, [])
	const preview = useCallback(({ data }: { data: any }) => <VersionPreview data={data} licenseKey={licenseKey} />, [licenseKey])
	const showChanges = (ids: string[]) => {
		if (!editor) return
		const shapes = ids.map((id) => editor.getShape(id as TLShapeId)).filter(Boolean)
		const here = editor.getCurrentPageId()
		const page = shapes.some((s) => editor.getAncestorPageId(s) === here) ? here : shapes[0] && editor.getAncestorPageId(shapes[0])
		if (!page) return
		if (page !== here) editor.setCurrentPage(page)
		const bounds = editor.getShapesPageBounds(shapes.filter((s) => editor.getAncestorPageId(s) === page).map((s) => s.id))
		if (bounds) editor.zoomToBounds(bounds, { inset: 80, animation: { duration: 250 } })
	}

	return (
		<CanvasFrame live={status === 'live' && store.status === 'synced-remote'} engine="tldraw" preview={preview} onComment={(source) => startComment(helpers?.toucan, source)} onShowChanges={showChanges}>
			{helpers && <ProposalBar {...helpers} />}
			{helpers && <ThreadsLayer {...helpers} />}
			{editor && <SystemOverview editor={editor} />}
			{helpers && <DetailsCard {...helpers} />}
			<LivePreview />
			<Tldraw themes={canvasThemes} shapeUtils={canvasShapeUtils} initialTheme={palette} store={store} onMount={onMount} components={components} assetUrls={assetUrls} getShapeVisibility={overviewVisibility} colorScheme="system" licenseKey={licenseKey} />
		</CanvasFrame>
	)
}
