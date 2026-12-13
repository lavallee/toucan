export interface Box {
	x: number
	y: number
	w: number
	h: number
}

export interface TgStyle {
	geo?: string
	color?: string
	fill?: string
	dash?: string
	size?: string
	label?: string
	align?: string
	valign?: string
	route?: string
	bend?: number
	elbowMid?: number
	[key: string]: unknown
}

export interface TgGroup {
	key: string
	label?: string
	parent?: string | null
	box?: Box
	rotation?: number
	style?: TgStyle
	detail?: string
	refs?: unknown
	meta?: Record<string, unknown>
}

export interface TgNode {
	key: string
	text?: string
	group?: string | null
	box?: Box
	rotation?: number
	style?: TgStyle
	kit?: { id: string; tone?: string; fields?: Record<string, unknown> }
	detail?: string
	refs?: unknown
	meta?: Record<string, unknown>
	extra?: Record<string, unknown>
}

export interface TgEdge {
	key: string
	from: string
	to: string
	label?: string
	style?: TgStyle
	detail?: string
	refs?: unknown
	meta?: Record<string, unknown>
	extra?: Record<string, unknown>
}

export interface ToucanGraph {
	tg: 1
	groups?: TgGroup[]
	nodes: TgNode[]
	edges: TgEdge[]
	skipped?: Record<string, unknown>
}

export interface StyleProblem {
	field: string
	value: unknown
	allowed: string[]
}

export interface FormatCodec {
	ext: string
	export: (tg: ToucanGraph, opts?: Record<string, unknown>) => string
	import?: (src: string) => ToucanGraph
}

export const COLORS: Record<string, string>
export const STYLE_VALUES: {
	geo: string[]
	color: string[]
	fill: string[]
	dash: string[]
	size: string[]
	label: string[]
	align: string[]
	valign: string[]
}

export function styleProblems(style?: TgStyle): StyleProblem[]
export function colorName(hex: string): string | undefined
export function richTextToPlain(rt: unknown): string
export function fromTldraw(records: unknown[], opts?: { page?: string; raw?: boolean }): ToucanGraph
export function wrap(text: string, width: number): string[]
export function toExcalidrawElements(tg: ToucanGraph): unknown[]
export function fromExcalidraw(elements: unknown[]): ToucanGraph
export function toJsonCanvas(tg: ToucanGraph): Record<string, unknown>
export function fromJsonCanvas(jc: Record<string, unknown>): ToucanGraph
export function toOcif(tg: ToucanGraph): Record<string, unknown>
export function fromOcif(ocif: Record<string, unknown>): ToucanGraph
export function toMermaid(tg: ToucanGraph, opts?: { direction?: string }): string
export function fromMermaid(src: string): ToucanGraph
export function toDot(tg: ToucanGraph, opts?: { rankdir?: string }): string
export function withBoxes(tg: ToucanGraph, opts?: { w?: number; h?: number; gap?: number }): ToucanGraph
export function layoutMissing(
	tg: ToucanGraph,
	opts?: { existing?: Record<string, Box> | Map<string, Box>; elk?: unknown; direction?: string },
): Promise<ToucanGraph>
export function describe(tg: ToucanGraph, opts?: { title?: string; statuses?: Record<string, { label?: string }> }): string

export const FORMATS: Record<'tg' | 'ocif' | 'jsoncanvas' | 'mermaid' | 'dot' | 'text' | 'excalidraw', FormatCodec>
