// What an agent should know about drawing on a canvas in a given palette (app/canvas-palettes.ts). The chat brief and
// `toucan summary` carry it, so an agent drawing on an Admiralty canvas follows its rules instead of the default palette's
// habits (a colour per category, drawn as an outline). docs/admiralty.md has the full guide.

export const PALETTE_GUIDES = {
	press:
		'This canvas uses Letterpress: warm paper and ink. Use black for body text, blue or green for related steps, and orange for a point requiring attention. ' +
		'Keep labels short and give each branch a condition that remains meaningful in a monochrome print.',
	diagram:
		'This canvas uses Diagram: charcoal ink, quiet grey groups and one soft yellow highlight. Use short labels on arrows for the condition or data they carry. ' +
		'Use a yellow solid fill on the decision under review and grey for supporting parts.',

	admiralty:
		'This canvas is in the Admiralty palette (Lyra Forge): one navy ink, with meaning in fills. ' +
		'Show categories as tinted fills, with `fill: "solid"`: blue (shallows), light-blue (mist), yellow (land buff), light-green (drying green), light-violet (rose), light-red (sand). A tinted box keeps a navy outline. ' +
		'Ordinary boxes are black (navy) with `fill: "semi"`. Supporting parts and links are grey (slate). A navy box for what is central is black with `fill: "fill"` and `label: "white"`. ' +
		'violet (chart magenta) is the one hot spot per figure: never a category. red is the person and green the agent (solid and dotted arrows), only where one of them did something; orange is a fault. ' +
		'Status is the outline: solid exists, dotted is to come, dashed is a proposal. Keep labels in the default font (Source Sans 3), with serif for headings and mono only for data. ' +
		'Kits for figures: plate (title block), station (a part; tones shallows, mist, buff, drying, rose, sand, accent, dark), beacon (the hot spot as a callout), sounding (one number). `toucan guide editing` has more.',
}

/** The palette's guide for agents, or null. */
export const paletteGuide = (palette) => PALETTE_GUIDES[palette] ?? null
