// The `kit` shape: one tldraw shape type that draws any kit (lib/kits.mjs), in the canvas palette. It measures and wraps
// its text in the browser, grows to show everything, takes arrows, resizes, exports to SVG like any shape, and on a
// double-click opens a small form for its fields and tone.

import { useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Textarea } from '@lyra-forge/leyline/ui/textarea'
import { cn } from '@/lib/utils'
import {
	BaseBoxShapeUtil, Rectangle2d, SVGContainer, computed, getColorValue, resizeBox, stopEventPropagation, useEditor, useValue,
	type Computed, type Editor, type TLBaseShape, type TLResizeInfo, type TLShapePartial,
} from 'tldraw'
import { fieldsOf, kitFonts, layoutKit, toneOf } from '../lib/kits.mjs'
import { KIT_SHAPE, kitShapeProps } from '../lib/kit-schema.mjs'
import { isLowDetailZoom, kitSummaryLabel, LOD_ZOOM_THRESHOLD } from '../lib/canvas-lod.mjs'
import { kitsAtom, type Kit } from './kits'

export { LOD_ZOOM_THRESHOLD }

type KitProps = { w: number; h: number; kit: string; tone: string; fields: Record<string, string | string[]> }
declare module '@tldraw/tlschema' {
	interface TLGlobalShapePropsMap {
		kit: KitProps
	}
}
export type TLKitShape = TLBaseShape<'kit', KitProps>

// A kit nobody has defined here (yet): its fields on a plain card, so nothing disappears.
const MISSING: Kit = {
	id: 'missing', title: 'Unknown kit', description: '', w: 240, fields: {}, tones: {},
	frame: { fill: 'solid', stroke: 'grey.solid', width: 1, radius: 4 },
	rows: [{ type: 'text', text: '', size: 12, pad: [10, 12, 10, 12] }],
} as any

const LINE_HEIGHT = 1.35

function kitFor(id: string): Kit {
	return kitsAtom.get()[id] ?? MISSING
}

/** A kit font (sans, serif, mono, draw) as the palette's CSS font family. */
const familyOf = (editor: Editor, font = 'sans') => {
	const fonts = editor.getCurrentTheme().fonts as any
	return (fonts[font] ?? fonts.sans)?.fontFamily ?? 'sans-serif'
}

/** Lines of text as the browser would wrap them at `width`: [{ text, w }]. */
function measurer(editor: Editor) {
	return (text: string, { size, weight, font, width }: { size: number; weight: string; font?: string; width: number }) => {
		const spans = editor.textMeasure.measureTextSpans(text, {
			fontFamily: familyOf(editor, font), fontSize: size, fontWeight: weight === 'bold' ? '600' : '400', fontStyle: 'normal', lineHeight: LINE_HEIGHT,
			width: Math.max(1, width), padding: 0, textAlign: 'start', overflow: 'wrap',
		} as any)
		const lines: { text: string; x0: number; x1: number; y: number }[] = []
		for (const { text: t, box } of spans) {
			const last = lines.at(-1)
			if (last && Math.abs(last.y - box.y) < 1) (last.text += t), (last.x1 = Math.max(last.x1, box.x + box.w))
			else lines.push({ text: t, x0: box.x, x1: box.x + box.w, y: box.y })
		}
		return lines.map((l) => ({ text: l.text.replace(/\s+$/, ''), w: l.x1 - l.x0 }))
	}
}

const layouts = new WeakMap<object, { kit: Kit; theme: unknown; out: ReturnType<typeof layoutKit> }>()
function layoutOf(editor: Editor, shape: TLKitShape) {
	const kit = kitFor(shape.props.kit)
	const theme = editor.getCurrentTheme()
	const hit = layouts.get(shape.props)
	if (hit && hit.kit === kit && hit.theme === theme) return hit.out
	const fields = kit === MISSING ? { _: Object.values(shape.props.fields ?? {}).flat().join('\n') } : fieldsOf(kit, shape.props.fields)
	const template = kit === MISSING ? { ...MISSING, fields: { _: { kind: 'text' } }, rows: [{ type: 'text', field: '_', size: 12, pad: [10, 12, 10, 12] }] } : kit
	const out = layoutKit(template, { w: shape.props.w, h: shape.props.h, tone: shape.props.tone, fields }, measurer(editor))
	layouts.set(shape.props, { kit, theme, out })
	return out
}

/** A paint token (lib/kits.mjs) as a colour in the current palette and mode. */
function paint(editor: Editor, kit: Kit, tone: string, token: string | undefined, dark: boolean, depth = 0): string {
	if (!token || token === 'none') return 'none'
	if (token.startsWith('#') || token.startsWith('rgb')) return token
	if (token.startsWith('tone.')) {
		const t = (toneOf(kit, tone) as any)[token.slice(5)] ?? (toneOf(kit, 'default') as any)[token.slice(5)]
		return depth > 4 ? 'none' : paint(editor, kit, tone, t ?? (token === 'tone.body' ? 'text' : undefined), dark, depth + 1)
	}
	const colors = editor.getCurrentTheme().colors[dark ? 'dark' : 'light'] as any
	const [name, variant = 'solid'] = token.split('.')
	if (typeof colors[name] === 'string') return colors[name]
	if (colors[name]) return getColorValue(colors, name as any, variant as any)
	return 'none'
}

const lodSignals = new WeakMap<Editor, Computed<boolean>>()
/** One shared boolean signal per editor: only fires when zoom crosses LOD_ZOOM_THRESHOLD, never per pan/zoom frame. */
function lowDetailFor(editor: Editor): Computed<boolean> {
	let sig = lodSignals.get(editor)
	if (!sig) {
		sig = computed('kit lod', () => isLowDetailZoom(editor.getZoomLevel()))
		lodSignals.set(editor, sig)
	}
	return sig
}

/** A kit shape on the canvas: its drawing, and its form while it's being edited. Hooks live here, in a component of its own. */
function KitComponent({ shape }: { shape: TLKitShape }) {
	const editor = useEditor()
	const editing = useValue('editing kit', () => editor.getEditingShapeId() === shape.id, [editor, shape.id])
	const dark = useValue('dark', () => editor.getColorMode() === 'dark', [editor])
	const lowDetail = useValue(lowDetailFor(editor))
	useValue('kits', () => kitsAtom.get(), [])
	return (
		<>
			<SVGContainer>{lowDetail && !editing ? drawKitLowDetail(editor, shape, dark) : drawKit(editor, shape, dark)}</SVGContainer>
			{editing ? <KitEditor shape={shape} /> : null}
		</>
	)
}

/** Accent token for a kit's low-detail header strip, if the kit defines a band or bar. */
function accentTokenOf(kit: Kit): string | undefined {
	const band = (kit.rows as any[])?.find((r) => r?.type === 'band' && r.fill && r.fill !== 'none')
	if (band) return band.fill
	const rule = (kit.rows as any[])?.find((r) => r?.type === 'rule' && r.color && r.color !== 'none')
	if (rule) return rule.color
	const part = (kit as any).parts?.find((pt: any) => pt?.fill && pt.fill !== 'none')
	if (part) return part.fill
	return undefined
}

/** Lightweight zoomed-out Kit card: frame + optional accent strip + title/key only (omits clipPath/badges/body/chips). */
function drawKitLowDetail(editor: Editor, shape: TLKitShape, dark: boolean) {
	const kit = kitFor(shape.props.kit)
	const { h } = layoutOf(editor, shape)
	const w = shape.props.w
	const f = kit.frame ?? {}
	const p = (t?: string) => paint(editor, kit, shape.props.tone, t, dark)
	const r = f.radius ?? 0
	const strokeW = f.stroke && f.stroke !== 'none' ? f.width ?? 1 : 0
	const accentToken = accentTokenOf(kit)
	const accent = accentToken ? p(accentToken) : 'none'
	const accentH = accent !== 'none' ? Math.max(4, Math.min(12, h * 0.18)) : 0
	const fields = kit === MISSING ? shape.props.fields : fieldsOf(kit, shape.props.fields)
	const fallback = String((shape.meta as any)?.key || kit.title || shape.props.kit || '')
	const maxChars = Math.max(10, Math.floor((w - 24) / 9.5))
	const label = kitSummaryLabel(fields, fallback, maxChars)
	const titleColor = p('tone.title') !== 'none' ? p('tone.title') : p('text')
	const fontSize = Math.min(20, Math.max(13, Math.round(Math.min(w * 0.08, h * 0.24))))
	return (
		<g data-lod="low">
			<rect width={w} height={h} rx={r} ry={r} fill={p(f.fill)} stroke={strokeW > 0 ? p(f.stroke) : 'none'} strokeWidth={strokeW} />
			{accentH > 0 && <rect x={0} y={0} width={w} height={accentH} rx={r > 0 ? Math.min(r, accentH / 2) : 0} fill={accent} />}
			{label && (
				<text x={12} y={accentH + Math.min(fontSize + 10, (h - accentH) / 2 + fontSize * 0.35)} fontFamily={familyOf(editor, 'sans')} fontSize={fontSize} fontWeight={600} fill={titleColor}>
					{label}
				</text>
			)}
		</g>
	)
}

function drawKit(editor: Editor, shape: TLKitShape, dark: boolean) {
	const kit = kitFor(shape.props.kit)
	const { h, items } = layoutOf(editor, shape)
	const w = shape.props.w
	const f = kit.frame ?? {}
	const p = (t?: string) => paint(editor, kit, shape.props.tone, t, dark)
	const r = f.radius ?? 0
	const clip = `kit-clip-${shape.id.replace(/[^\w-]/g, '_')}`
	const strokeW = f.width ?? 1
	const inset = f.inset && f.inset.stroke && f.inset.stroke !== 'none' ? { gap: f.inset.gap ?? 4, width: f.inset.width ?? 1, stroke: p(f.inset.stroke) } : null
	return (
		<g>
			<defs>
				<clipPath id={clip}>
					<rect width={w} height={h} rx={r} ry={r} />
				</clipPath>
			</defs>
			{f.depth ? <rect x={f.depth} y={-f.depth} width={w} height={h} rx={r} ry={r} fill={p(f.stroke)} opacity={0.35} /> : null}
			<rect width={w} height={h} rx={r} ry={r} fill={p(f.fill)} />
			<g clipPath={`url(#${clip})`}>
				{items.map((it: any, i: number) =>
					it.type === 'rect' ? (
						<rect key={i} x={it.x} y={it.y} width={it.w} height={it.h} rx={it.radius ?? 0} ry={it.radius ?? 0} fill={p(it.fill)} stroke={p(it.stroke)} strokeWidth={it.stroke && it.stroke !== 'none' ? it.width ?? 1 : 0} strokeDasharray={it.dash === 'dashed' ? '6 4' : it.dash === 'dotted' ? '1 3' : undefined} />
					) : (
						<text key={i} fontFamily={familyOf(editor, it.font)} fontSize={it.size} fontWeight={it.weight === 'bold' ? 600 : 400} fill={p(it.color)}>
							{it.lines.map((l: any, j: number) => (
								<tspan key={j} x={l.x} y={l.y + (it.size * LINE_HEIGHT - it.size) / 2 + it.size * 0.8}>{l.text}</tspan>
							))}
						</text>
					),
				)}
			</g>
			{f.stroke && f.stroke !== 'none' && strokeW > 0 && <rect width={w} height={h} rx={r} ry={r} fill="none" stroke={p(f.stroke)} strokeWidth={strokeW} />}
			{inset && <rect x={inset.gap} y={inset.gap} width={Math.max(0, w - inset.gap * 2)} height={Math.max(0, h - inset.gap * 2)} rx={Math.max(0, r - inset.gap)} ry={Math.max(0, r - inset.gap)} fill="none" stroke={inset.stroke} strokeWidth={inset.width} />}
		</g>
	)
}

/**
 * The fields and tone of one kit shape: what a double-click opens. A popover beside the shape, in toucan's own UI, at screen
 * size whatever the zoom, and above every shape: it's drawn in the editor's container, not in the shape's layer.
 */
function KitEditor({ shape }: { shape: TLKitShape }) {
	const editor = useEditor()
	const kit = kitFor(shape.props.kit)
	const set = useCallback(
		(patch: Partial<KitProps>) => {
			const now = editor.getShape(shape.id) as TLKitShape | undefined
			if (now) editor.updateShape({ id: shape.id, type: KIT_SHAPE, props: { ...patch, ...(patch.fields && { fields: { ...now.props.fields, ...patch.fields } }) } } as TLShapePartial)
		},
		[editor, shape.id],
	)
	// Beside the shape, on whichever side has room; level with its top, kept on screen.
	const place = useValue(
		'kit editor place',
		() => {
			const b = editor.getShapePageBounds(shape.id)
			const view = editor.getViewportScreenBounds()
			if (!b) return null
			const right = editor.pageToViewport({ x: b.maxX, y: b.y })
			const left = editor.pageToViewport({ x: b.x, y: b.y })
			const w = 288, gap = 12
			const x = right.x + gap + w <= view.w - 8 ? right.x + gap : Math.max(8, left.x - gap - w)
			const y = Math.min(Math.max(8, right.y), Math.max(8, view.h - 420))
			return { x, y, w }
		},
		[editor, shape.id],
	)
	const container = editor.getContainer()
	if (!place || !container) return null
	// The shape's own fields, with the kit's defaults where it has none.
	const fields = fieldsOf(kit, shape.props.fields ?? {}) as Record<string, string | string[]>
	const tones = Object.keys(kit.tones ?? {})
	const names = Object.keys(kit.fields ?? {})
	return createPortal(
		<div
			role="dialog"
			aria-label={`Edit ${kit.title ?? kit.id}`}
			className="absolute z-[300] space-y-2.5 rounded-lg border border-border bg-popover p-3 font-sans text-popover-foreground shadow-lg"
			style={{ left: place.x, top: place.y, width: place.w }}
			onPointerDown={stopEventPropagation}
			onPointerUp={stopEventPropagation}
			onWheel={stopEventPropagation}
			onKeyDown={(e) => {
				if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
					e.preventDefault()
					editor.setEditingShape(null)
				}
				e.stopPropagation()
			}}
		>
			<div className="flex items-baseline justify-between gap-2">
				<p className="text-xs font-medium">{kit.title ?? kit.id}</p>
				<p className="text-[11px] text-muted-foreground">Esc when done</p>
			</div>
			{names.map((name, i) => {
				const f: any = (kit.fields as any)[name]
				const v = fields[name]
				const text = Array.isArray(v) ? v.join('\n') : v ?? ''
				return (
					<label key={name} className="block space-y-1">
						<span className="text-[11px] font-medium capitalize text-muted-foreground">{name}{f.kind === 'list' ? ' · one per line' : ''}</span>
						<Textarea
							defaultValue={text}
							autoFocus={i === 0}
							className="min-h-0 resize-none border-input px-2 py-1.5 font-sans text-xs md:text-xs"
							rows={f.kind === 'list' ? Math.min(6, Math.max(2, String(text).split('\n').length)) : 1}
							onChange={(e) => set({ fields: { [name]: f.kind === 'list' ? e.target.value.split('\n').filter((l) => l.trim()) : e.target.value } as any })}
						/>
					</label>
				)
			})}
			{tones.length > 1 && (
				<div className="space-y-1">
					<span className="text-[11px] font-medium text-muted-foreground">Tone</span>
					<div role="radiogroup" aria-label="Tone" className="flex flex-wrap gap-1">
						{tones.map((t) => (
							<button
								key={t}
								type="button"
								role="radio"
								aria-checked={shape.props.tone === t}
								onClick={() => set({ tone: t })}
								className={cn('rounded-md border border-border px-2 py-0.5 font-sans text-[11px] capitalize transition-colors', shape.props.tone === t ? 'border-foreground/40 bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60')}
							>
								{t}
							</button>
						))}
					</div>
				</div>
			)}
		</div>,
		container,
	)
}

export class KitShapeUtil extends BaseBoxShapeUtil<TLKitShape> {
	static override type = KIT_SHAPE
	static override props = kitShapeProps as any

	override getDefaultProps(): KitProps {
		return { w: 300, h: 60, kit: 'card', tone: 'default', fields: {} }
	}
	override canEdit() {
		return true
	}
	override getGeometry(shape: TLKitShape) {
		// Reading the kit store here makes the geometry follow a changed kit, as the drawing does.
		kitsAtom.get()
		const { h } = layoutOf(this.editor, shape)
		return new Rectangle2d({ width: shape.props.w, height: h, isFilled: true })
	}
	override onResize(shape: TLKitShape, info: TLResizeInfo<TLKitShape>) {
		return resizeBox(shape, info)
	}
	override component(shape: TLKitShape) {
		return <KitComponent shape={shape} />
	}
	override getIndicatorPath(shape: TLKitShape) {
		const { h } = layoutOf(this.editor, shape)
		const r = kitFor(shape.props.kit).frame?.radius ?? 0
		const path = new Path2D()
		path.roundRect(0, 0, shape.props.w, h, r)
		return path
	}
	// The palette fonts its text uses, so tldraw loads them before measuring and carries them in an export.
	override getFontFaces(shape: TLKitShape) {
		const fonts = this.editor.getCurrentTheme().fonts as any
		return kitFonts(kitFor(shape.props.kit)).flatMap((f) => (fonts[f] ?? fonts.sans)?.faces ?? [])
	}
	override toSvg(shape: TLKitShape, ctx: { colorMode?: string }) {
		return drawKit(this.editor, shape, (ctx?.colorMode ?? this.editor.getColorMode()) === 'dark')
	}
}
