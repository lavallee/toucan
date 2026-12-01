import { DEFAULT_THEME, type TLTheme, type TLThemeColors } from 'tldraw'

declare module '@tldraw/tlschema' {
	interface TLThemes { press: TLTheme; admiralty: TLTheme; diagram: TLTheme }
}

function ink(colors: TLThemeColors['black'], solid: string, semi: string) {
	return { ...colors, solid, semi, fill: solid, pattern: solid, linedFill: solid, frameStroke: solid, frameFill: semi, frameHeadingStroke: solid, frameHeadingFill: semi, frameText: solid }
}

function pressColors(dark: boolean): TLThemeColors {
	const colors = DEFAULT_THEME.colors[dark ? 'dark' : 'light']
	const background = dark ? '#202522' : '#f7f2e6'
	const text = dark ? '#f4e9d3' : '#302f28'
	return {
		...colors, background, text,
		black: ink(colors.black, text, dark ? '#394039' : '#e5dfd0'),
		blue: ink(colors.blue, dark ? '#9ecddd' : '#315f78', dark ? '#283e48' : '#d9e5e6'),
		green: ink(colors.green, dark ? '#aad2a7' : '#366248', dark ? '#304337' : '#dce5d5'),
		violet: ink(colors.violet, dark ? '#d8b4d2' : '#73536f', dark ? '#463846' : '#e8dce3'),
		orange: ink(colors.orange, dark ? '#f3b28a' : '#984a29', dark ? '#4f382d' : '#eedacc'),
	}
}

// Lyra Forge chart colors. Magenta marks the timing or decision that needs attention.
function admiraltyColors(dark: boolean): TLThemeColors {
	const colors = DEFAULT_THEME.colors[dark ? 'dark' : 'light']
	const background = dark ? '#0b1e36' : '#f4f7f8'
	const text = dark ? '#f4f7f8' : '#0f2a4a'
	return {
		...colors, background, text,
		black: ink(colors.black, text, dark ? '#2a4568' : '#c9d6e0'),
		blue: ink(colors.blue, dark ? '#a9bdd4' : '#3d5674', dark ? '#0f2a4a' : '#cfe4ee'),
		violet: ink(colors.violet, dark ? '#f06aa8' : '#c2266f', dark ? '#482845' : '#f4e7ef'),
	}
}

// open-diagram's colours (its Theme): charcoal ink on white, quiet greys, one soft yellow for what matters. A colour's
// `solid` is its line and text; `semi` is what a solid fill shows, so each is the pale tint of its own line. Frames are
// drawn like open-diagram's groups: a pale fill, a grey edge, a white heading. Dark keeps the same roles.
function diagramColor(colors: TLThemeColors['black'], line: string, tint: string, frame: { stroke: string; fill: string; heading: string; text: string }) {
	return { ...colors, solid: line, semi: tint, fill: line, pattern: line, linedFill: line, frameStroke: frame.stroke, frameFill: frame.fill, frameHeadingStroke: frame.stroke, frameHeadingFill: frame.heading, frameText: frame.text }
}
function diagramColors(dark: boolean): TLThemeColors {
	const colors = DEFAULT_THEME.colors[dark ? 'dark' : 'light']
	const background = dark ? '#15181c' : '#fbfbfc'
	const text = dark ? '#e6e8eb' : '#1f2328'
	const frame = dark ? { stroke: '#4a525c', fill: '#1b1f24', heading: '#22272d', text } : { stroke: '#a3a8b0', fill: '#f2f3f5', heading: '#ffffff', text }
	const c = (name: keyof TLThemeColors, light: [string, string], darker: [string, string]) => diagramColor((colors as any)[name], ...(dark ? darker : light), frame)
	return {
		...colors, background, text, negativeSpace: background, solid: dark ? '#1d2126' : '#ffffff',
		black: c('black', ['#2b3036', '#e2e5e9'], ['#e6e8eb', '#2b3036']),
		grey: c('grey', ['#8a939d', '#f2f3f5'], ['#8a939d', '#22272d']),
		yellow: c('yellow', ['#b8860b', '#ffe08a'], ['#ffd36b', '#4a3d16']),
		orange: c('orange', ['#b26b00', '#fff5e5'], ['#f0a64a', '#3d2a12']),
		red: c('red', ['#b42318', '#fef0ee'], ['#f2877e', '#3d1c19']),
		violet: c('violet', ['#6b4fd8', '#f4f1fe'], ['#b4a3f5', '#2a2346']),
		blue: c('blue', ['#2f63a8', '#e6eef8'], ['#8fb6e8', '#1b2a3d']),
		green: c('green', ['#2f7d57', '#e4f2ea'], ['#8fd1ad', '#183126']),
		'light-blue': c('light-blue', ['#4a8fc9', '#eef5fb'], ['#a9cdea', '#1b2a3d']),
		'light-green': c('light-green', ['#4c9a6a', '#eef7f1'], ['#a9dcbc', '#183126']),
		'light-red': c('light-red', ['#d0574d', '#fdf2f1'], ['#f5aaa3', '#3d1c19']),
		'light-violet': c('light-violet', ['#8f78e0', '#f7f5fe'], ['#cbbff7', '#2a2346']),
	}
}

export const canvasThemes = {
	press: { ...DEFAULT_THEME, id: 'press', strokeWidth: 1.6, colors: { light: pressColors(false), dark: pressColors(true) } },
	admiralty: { ...DEFAULT_THEME, id: 'admiralty', strokeWidth: 1.6, colors: { light: admiraltyColors(false), dark: admiraltyColors(true) } },
	// Hairlines and a slightly smaller type, as in open-diagram; app/looks.ts rounds its corners and pills its labels.
	diagram: { ...DEFAULT_THEME, id: 'diagram', strokeWidth: 1.15, fontSize: 15, lineHeight: 1.3, colors: { light: diagramColors(false), dark: diagramColors(true) } },
} satisfies Record<'press' | 'admiralty' | 'diagram', TLTheme>
