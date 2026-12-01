import { DEFAULT_THEME, type TLTheme, type TLThemeColors } from 'tldraw'
import sourceSans from './fonts/source-sans-3-normal.woff2?url'
import instrumentSerif from './fonts/instrument-serif-normal.woff2?url'
import fragmentMono from './fonts/fragment-mono-normal.woff2?url'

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

// Lyra Forge Admiralty, after an Admiralty chart: navy ink on chart white, slate and mist for what's secondary, shallows for
// water, and magenta, a chart's colour for lights and cautions, for the one thing that needs attention. The chart's land buff
// and drying green are there for areas a diagram shades (a boundary, a zone, a stage), and red only for a real fault.
// Every colour keeps three roles: `solid` its line and text, `semi` the pale tint a solid fill shows, `fill` the strong fill
// a dark box shows (with a white label). Frames are drawn as chart insets: a navy hairline, a chart-white heading.
// The values are docs/project-pages-style-guide.md's; the extensions are named in docs/admiralty.md.
function admiraltyColors(dark: boolean): TLThemeColors {
	const colors = DEFAULT_THEME.colors[dark ? 'dark' : 'light']
	const background = dark ? '#0b1e36' : '#f4f7f8'
	const text = dark ? '#f4f7f8' : '#0f2a4a'
	const frame = dark ? { stroke: '#a9bdd4', fill: '#0f2a4a', heading: '#0b1e36', text } : { stroke: '#0f2a4a', fill: '#ffffff', heading: '#f4f7f8', text }
	// [line, pale tint, strong fill] in light, then dark.
	const c = (name: keyof TLThemeColors, light: [string, string, string], darker: [string, string, string]) => {
		const [line, tint, strong] = dark ? darker : light
		return { ...(colors as any)[name], solid: line, semi: tint, fill: strong, pattern: line, linedFill: line, frameStroke: frame.stroke, frameFill: frame.fill, frameHeadingStroke: frame.stroke, frameHeadingFill: frame.heading, frameText: frame.text }
	}
	return {
		...colors, background, text, negativeSpace: background, solid: dark ? '#102c4d' : '#ffffff',
		// navy: the ink; a solid fill is the chart's quiet blue-grey, a dark box is navy
		black: c('black', ['#0f2a4a', '#e3eaf0', '#0f2a4a'], ['#f4f7f8', '#1c3a5e', '#f4f7f8']),
		// slate and mist: supporting parts, secondary lines
		grey: c('grey', ['#3d5674', '#edf1f4', '#3d5674'], ['#a9bdd4', '#16304f', '#a9bdd4']),
		// sea blue and shallows: a system, a place, water
		blue: c('blue', ['#1f5f8b', '#cfe4ee', '#1f5f8b'], ['#8fc0dc', '#173f5f', '#8fc0dc']),
		'light-blue': c('light-blue', ['#4f86ad', '#e6f1f6', '#a9cfe2'], ['#a9cfe2', '#16324f', '#a9cfe2']),
		// magenta and beacon: the decision, the timing, the thing to look at
		violet: c('violet', ['#c2266f', '#f4e7ef', '#c2266f'], ['#f06aa8', '#482845', '#f06aa8']),
		'light-violet': c('light-violet', ['#d9478b', '#fbf0f5', '#f06aa8'], ['#f7a3c8', '#3a2240', '#f7a3c8']),
		// land buff: ground, the outside, people and organisations
		yellow: c('yellow', ['#7a5c16', '#f3e8c8', '#d8b75a'], ['#e5cb85', '#3d3420', '#e5cb85']),
		orange: c('orange', ['#a4521f', '#f8e6d8', '#a4521f'], ['#efa77a', '#43301f', '#efa77a']),
		// drying green: what's live or shared ground
		green: c('green', ['#3f6a3c', '#e1ebd5', '#3f6a3c'], ['#a5cf9b', '#1f3a28', '#a5cf9b']),
		'light-green': c('light-green', ['#5e8a4f', '#eef4e6', '#a5c98f'], ['#c3e0b5', '#1d3424', '#c3e0b5']),
		// red: only for a real fault or a danger
		red: c('red', ['#a3302b', '#f7e3e1', '#a3302b'], ['#f2958d', '#45201f', '#f2958d']),
		'light-red': c('light-red', ['#c9564d', '#fcefed', '#e59b94'], ['#f5b6b0', '#3a1f22', '#f5b6b0']),
		// white is the inverse ink: a dark box's label (`fill: "fill"`, `label: "white"`) stays readable when the mode flips
		// the box to chart white.
		white: c('white', ['#ffffff', '#ffffff', '#ffffff'], ['#0b1e36', '#f4f7f8', '#0b1e36']),
	}
}

// The Admiralty typefaces, everywhere on the canvas: Source Sans 3 for labels (also standing in for the handwritten font, so
// a box drawn with the default style reads as Lyra Forge), Instrument Serif for display, Fragment Mono for data and paths.
// Bundled with the app (SIL Open Font Licence, app/fonts), so exports carry them.
const face = (family: string, url: string, weight: string, style = 'normal') => ({ family, src: { url, format: 'woff2' }, weight, style })
const admiraltySans = { fontFamily: "'admiralty_sans', 'Source Sans 3', Arial, sans-serif", faces: [face('admiralty_sans', sourceSans, 'normal'), face('admiralty_sans', sourceSans, 'bold'), face('admiralty_sans', sourceSans, 'normal', 'italic'), face('admiralty_sans', sourceSans, 'bold', 'italic')] }
const admiraltyFonts = {
	...DEFAULT_THEME.fonts,
	draw: admiraltySans,
	sans: admiraltySans,
	serif: { fontFamily: "'admiralty_serif', 'Instrument Serif', Georgia, serif", faces: [face('admiralty_serif', instrumentSerif, 'normal'), face('admiralty_serif', instrumentSerif, 'bold'), face('admiralty_serif', instrumentSerif, 'normal', 'italic'), face('admiralty_serif', instrumentSerif, 'bold', 'italic')] },
	mono: { fontFamily: "'admiralty_mono', 'Fragment Mono', ui-monospace, monospace", faces: [face('admiralty_mono', fragmentMono, 'normal'), face('admiralty_mono', fragmentMono, 'bold'), face('admiralty_mono', fragmentMono, 'normal', 'italic'), face('admiralty_mono', fragmentMono, 'bold', 'italic')] },
} as TLTheme['fonts']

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
	// Chart hairlines and Source Sans 3's slightly larger x-height: thinner strokes, type a touch smaller.
	admiralty: { ...DEFAULT_THEME, id: 'admiralty', strokeWidth: 1.25, fontSize: 15, lineHeight: 1.3, fonts: admiraltyFonts, colors: { light: admiraltyColors(false), dark: admiraltyColors(true) } },
	// Hairlines and a slightly smaller type, as in open-diagram; app/looks.ts rounds its corners and pills its labels.
	diagram: { ...DEFAULT_THEME, id: 'diagram', strokeWidth: 1.15, fontSize: 15, lineHeight: 1.3, colors: { light: diagramColors(false), dark: diagramColors(true) } },
} satisfies Record<'press' | 'admiralty' | 'diagram', TLTheme>
