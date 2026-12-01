// The `kit` shape: one tldraw shape type that draws any kit (lib/kits.mjs), in the canvas palette. It measures and wraps
// its text in the browser, grows to show everything, takes arrows, resizes, exports to SVG like any shape, and on a
// double-click opens a small form for its fields and tone.

import { useCallback } from 'react'
import {
	BaseBoxShapeUtil, HTMLContainer, Rectangle2d, SVGContainer, getColorValue, resizeBox, stopEventPropagation, useEditor, useValue,
	type Editor, type TLBaseShape, type TLResizeInfo, type TLShapePartial,
} from 'tldraw'
import { fieldsOf, layoutKit, toneOf } from '../lib/kits.mjs'
import { KIT_SHAPE, kitShapeProps } from '../lib/kit-schema.mjs'
import { kitsAtom, type Kit } from './kits'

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

/** Lines of text as the browser would wrap them at `width`: [{ text, w }]. */
function measurer(editor: Editor) {
	const theme = editor.getCurrentTheme()
	const fontFamily = (theme.fonts as any).sans?.fontFamily ?? 'sans-serif'
	return (text: string, { size, weight, width }: { size: number; weight: string; width: number }) => {
		const spans = editor.textMeasure.measureTextSpans(text, {
			fontFamily, fontSize: size, fontWeight: weight === 'bold' ? '600' : '400', fontStyle: 'normal', lineHeight: LINE_HEIGHT,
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

/** A kit shape on the canvas: its drawing, and its form while it's being edited. Hooks live here, in a component of its own. */
function KitComponent({ shape }: { shape: TLKitShape }) {
	const editor = useEditor()
	const editing = useValue('editing kit', () => editor.getEditingShapeId() === shape.id, [editor, shape.id])
	const dark = useValue('dark', () => editor.getColorMode() === 'dark', [editor])
	useValue('kits', () => kitsAtom.get(), [])
	return (
		<>
			<SVGContainer>{drawKit(editor, shape, dark)}</SVGContainer>
			{editing ? <KitEditor shape={shape} /> : null}
		</>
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
	const fontFamily = (editor.getCurrentTheme().fonts as any).sans?.fontFamily ?? 'sans-serif'
	const strokeW = f.width ?? 1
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
						<text key={i} fontFamily={fontFamily} fontSize={it.size} fontWeight={it.weight === 'bold' ? 600 : 400} fill={p(it.color)}>
							{it.lines.map((l: any, j: number) => (
								<tspan key={j} x={l.x} y={l.y + (it.size * LINE_HEIGHT - it.size) / 2 + it.size * 0.8}>{l.text}</tspan>
							))}
						</text>
					),
				)}
			</g>
			{f.stroke && f.stroke !== 'none' && strokeW > 0 && <rect width={w} height={h} rx={r} ry={r} fill="none" stroke={p(f.stroke)} strokeWidth={strokeW} />}
		</g>
	)
}

/** The fields and tone of one kit shape, edited in place: what a double-click opens. */
function KitEditor({ shape }: { shape: TLKitShape }) {
	const editor = useEditor()
	const kit = kitFor(shape.props.kit)
	const zoom = useValue('zoom', () => editor.getZoomLevel(), [editor])
	const set = useCallback(
		(patch: Partial<KitProps>) => editor.updateShape({ id: shape.id, type: KIT_SHAPE, props: patch } as TLShapePartial),
		[editor, shape.id],
	)
	// What the shape shows: its own fields, and the kit's defaults where it has none.
	const fields = fieldsOf(kit, shape.props.fields ?? {}) as Record<string, string | string[]>
	const tones = Object.keys(kit.tones ?? {})
	return (
		<HTMLContainer style={{ pointerEvents: 'all' }}>
			<div
				onPointerDown={stopEventPropagation}
				onKeyDown={(e) => {
					if (e.key === 'Escape') editor.setEditingShape(null)
					e.stopPropagation()
				}}
				style={{ transform: `scale(${1 / zoom})`, transformOrigin: 'top left', width: 300, background: 'var(--color-panel, #fff)', color: 'var(--color-text, #111)', border: '1px solid var(--color-muted-1, #ccc)', borderRadius: 8, padding: 10, font: '12px system-ui, sans-serif', boxShadow: '0 6px 24px rgba(0,0,0,.18)', display: 'grid', gap: 6 }}
			>
				<div style={{ fontWeight: 600 }}>{kit.title ?? kit.id}</div>
				{Object.entries(kit.fields ?? {}).map(([name, f]: [string, any]) => {
					const v = fields[name]
					const text = Array.isArray(v) ? v.join('\n') : v ?? ''
					return (
						<label key={name} style={{ display: 'grid', gap: 2 }}>
							<span style={{ opacity: 0.7 }}>{name}{f.kind === 'list' ? ' (one per line)' : ''}</span>
							<textarea
								defaultValue={text}
								rows={Math.min(6, Math.max(1, String(text).split('\n').length))}
								autoFocus={name === Object.keys(kit.fields ?? {})[0]}
								onChange={(e) => set({ fields: { ...shape.props.fields, [name]: f.kind === 'list' ? e.target.value.split('\n').filter((s) => s.trim()) : e.target.value } })}
								style={{ font: 'inherit', resize: 'vertical', border: '1px solid #d0d4d9', borderRadius: 4, padding: '4px 6px', background: 'transparent', color: 'inherit' }}
							/>
						</label>
					)
				})}
				{tones.length > 1 && (
					<label style={{ display: 'grid', gap: 2 }}>
						<span style={{ opacity: 0.7 }}>tone</span>
						<select value={shape.props.tone} onChange={(e) => set({ tone: e.target.value })} style={{ font: 'inherit' }}>
							{tones.map((t) => <option key={t} value={t}>{t}</option>)}
						</select>
					</label>
				)}
			</div>
		</HTMLContainer>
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
	override toSvg(shape: TLKitShape, ctx: { colorMode?: string }) {
		return drawKit(this.editor, shape, (ctx?.colorMode ?? this.editor.getColorMode()) === 'dark')
	}
}
