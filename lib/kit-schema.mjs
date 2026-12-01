// The `kit` shape's record (lib/kits.mjs has what a kit is): the same validators on the server, whose rooms check every
// shape against them (server/index.mjs), and in the app, which draws it (app/kit-shape.tsx). A shape keeps only what it
// says, not how it looks: its kit's id, its tone, its fields, and its size.
import { T } from '@tldraw/validate'

export const KIT_SHAPE = 'kit'
export const kitShapeProps = {
	w: T.nonZeroNumber,
	h: T.nonZeroNumber,
	kit: T.string,
	tone: T.string,
	fields: T.jsonValue,
}
