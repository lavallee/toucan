// tldraw's own shapes, drawn a little better. Two things feed in, both on top of tldraw's defaults:
//
//   the canvas palette   on `diagram` (app/canvas-palettes.ts) boxes get rounded corners and arrow labels become pills,
//                        as in open-diagram, so that ordinary shapes sit beside an engine's drawing without fighting it
//   a shape's meta.look  per shape: corner radius, label size, line width, padding (lib/looks.mjs; its bold is written
//                        into the label's text instead, since tldraw's labels take their weight from the text)
//
// The shapes stay geo, arrow, text and note shapes: nothing new in the document, nothing another tldraw can't open.

import { ArrowShapeUtil, DEFAULT_THEME, GeoShapeUtil, NoteShapeUtil, PathBuilder, TextShapeUtil, defaultShapeUtils, getColorValue, type TLShape, type TLTheme } from 'tldraw'
import { KitShapeUtil } from './kit-shape'
import { checkLook, DEFAULT_RADIUS } from '../lib/looks.mjs'

type Look = { radius?: number; weight?: 'normal' | 'bold'; title?: 'normal' | 'bold'; stroke?: number; text?: number; padding?: number }
const cache = new WeakMap<object, Look>()
const lookOf = (shape: TLShape): Look => {
	const raw = (shape.meta as any)?.look
	if (!raw) return {}
	let hit = cache.get(raw)
	if (!hit) cache.set(raw, (hit = checkLook(raw).look as Look))
	return hit
}
const refined = (theme: TLTheme) => theme.id === 'diagram'
// Admiralty is drawn like a chart: square-cornered boxes (2px, just off sharp), arrow labels on small plaques, and one ink.
// A box in one of its tints (app/canvas-palettes.ts) keeps a navy outline: the tint is the fill, the meaning; lines stay ink.
const chart = (theme: TLTheme) => theme.id === 'admiralty'
const TINTS = new Set(['blue', 'light-blue', 'yellow', 'light-green', 'light-violet', 'light-red'])
const drop = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

/** A rectangle with round corners: `geo: 'rounded'`, its radius from meta.look (8 by default), never more than half a side. */
function roundedPath(w: number, h: number, shape: TLShape) {
	const r = Math.max(0, Math.min(lookOf(shape).radius ?? DEFAULT_RADIUS, w / 2, h / 2))
	const opts = { geometry: { isFilled: (shape.props as any).fill !== 'none' } }
	const p = new PathBuilder().moveTo(r, 0, opts).lineTo(w - r, 0)
	if (r) p.circularArcTo(r, false, true, w, r)
	p.lineTo(w, h - r)
	if (r) p.circularArcTo(r, false, true, w - r, h)
	p.lineTo(r, h)
	if (r) p.circularArcTo(r, false, true, 0, h - r)
	p.lineTo(0, r)
	if (r) p.circularArcTo(r, false, true, r, 0)
	return p.close()
}

export const lookShapeUtils = [
	GeoShapeUtil.configure({
		customGeoTypes: { rounded: { snapType: 'polygon', icon: 'geo-rectangle', getPath: roundedPath } },
		// A box's label sits on its own fill: the outline tldraw draws round text, for text over lines, only blurs it there.
		showTextOutline: false,
		getCustomDisplayValues(_editor, shape, theme, colorMode) {
			const look = lookOf(shape)
			const ink = chart(theme) && TINTS.has((shape.props as any).color) ? getColorValue(theme.colors[colorMode] as any, 'black', 'solid') : undefined
			const sizeScale = { s: 0.8, m: 1, l: 1.4, xl: 2 }[(shape.props as any).size as 's'] ?? 1
			return drop({
				// open-diagram's 6px corners, a little rounder as boxes get bigger strokes.
				strokeRoundness: look.radius ?? (refined(theme) ? 6 * sizeScale : chart(theme) ? 2 * sizeScale : undefined),
				strokeWidth: look.stroke,
				labelFontSize: look.text,
				labelPadding: look.padding,
				strokeColor: ink,
			})
		},
	}),
	ArrowShapeUtil.configure({
		getCustomDisplayValues(_editor, shape, theme) {
			const look = lookOf(shape)
			return drop({
				strokeWidth: look.stroke,
				labelFontSize: look.text ?? (refined(theme) || chart(theme) ? theme.fontSize * 0.75 : undefined),
				labelBorderRadius: look.radius ?? (refined(theme) ? 999 : chart(theme) ? 2 : undefined),
				labelPadding: look.padding ?? (refined(theme) ? 6 : chart(theme) ? 5 : undefined),
			})
		},
	}),
	TextShapeUtil.configure({
		getCustomDisplayValues(_editor, shape) {
			const look = lookOf(shape)
			return drop({ fontSize: look.text })
		},
	}),
	NoteShapeUtil.configure({
		getCustomDisplayValues(_editor, shape) {
			const look = lookOf(shape)
			return drop({ labelFontSize: look.text, labelPadding: look.padding })
		},
	}),
]

// tldraw embeds a theme's own font faces only for fonts it doesn't know; for its four (draw, sans, serif, mono) it always
// embeds its defaults, even when a palette (Admiralty) letters them in other faces. Then an export, a rendition or a
// thumbnail of an ordinary shape falls back to Arial outside the tab. These embed the palette's faces when it has its own.
function themedFaces<T extends abstract new (...args: any[]) => any>(Base: T): T {
	abstract class Themed extends Base {
		getFontFaces(shape: TLShape) {
			const own = super.getFontFaces(shape)
			const font = (shape.props as any).font
			const theme = this.editor.getCurrentTheme()
			const themed = font && (theme.fonts as any)[font]
			if (!own.length || !themed || themed === (DEFAULT_THEME.fonts as any)[font]) return own
			// A note also asks for tldraw's sans for its author line; keep anything that isn't the shape's own font.
			return [...(themed.faces ?? []), ...own.filter((f: any) => !String(f.family).startsWith(`tldraw_${font}`))]
		}
	}
	return Themed as unknown as T
}
const [ThemedGeo, ThemedArrow, ThemedText, ThemedNote] = lookShapeUtils.map((u) => themedFaces(u as any))
const themedShapeUtils = [ThemedGeo, ThemedArrow, ThemedText, ThemedNote] as unknown as typeof lookShapeUtils

/** Every shape util a toucan editor uses: tldraw's own, drawn as above, and kit shapes (app/kit-shape.tsx). */
export const canvasShapeUtils = [...themedShapeUtils, KitShapeUtil]
/** What the document's schema is built from (useSync): tldraw's shapes and kits. Kept stable, so the schema is built once. */
export const schemaShapeUtils = [...defaultShapeUtils, KitShapeUtil]
