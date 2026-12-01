// The kits this tab knows: the built-in ones (lib/kits.mjs), the canvas's own and the shared ones, from the server when
// the canvas opens and again whenever someone saves or removes one (a `kits` message on the relay). Kit shapes read their
// template from here, so a changed kit redraws every shape made from it.

import { atom } from 'tldraw'
import { BUILTIN_KITS, checkKit } from '../lib/kits.mjs'
import { api, canvasName } from './net'

/** A kit template (lib/kits.mjs), loosely typed: its shape is checked by checkKit, not by TypeScript. */
export type Kit = {
	id: string; title?: string; description?: string; w?: number; h?: number; source?: string
	fields?: Record<string, { kind?: string; default?: unknown }>
	tones?: Record<string, Record<string, string>>
	frame?: { fill?: string; stroke?: string; width?: number; radius?: number; depth?: number; inset?: { stroke?: string; gap?: number; width?: number } }
	rows?: any[]; parts?: any[]
}
const builtins = () => ({ ...BUILTIN_KITS }) as unknown as Record<string, Kit>
export const kitsAtom = atom<Record<string, Kit>>('toucan kits', builtins())

export async function loadKits() {
	if (!canvasName) return
	try {
		const { kits } = await api(`/api/canvases/${encodeURIComponent(canvasName)}/kits`)
		const next = builtins()
		for (const k of kits ?? []) {
			const checked = checkKit(k.kit)
			if (!(checked instanceof Error)) next[checked.id] = { ...checked, source: k.source }
		}
		kitsAtom.set(next)
	} catch {
		// Built-in kits still draw; a canvas's own show as plain boxes until the server answers.
	}
}
