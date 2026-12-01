# Admiralty on the canvas

Lyra Forge pages use the Admiralty identity: navy ink on chart white, slate and mist for supporting text, and chart magenta for the
one hot spot in a figure. On a canvas, as on a chart, the ink is one colour and meaning lives in area tints. Display type is Instrument Serif, text is Source Sans 3, and Fragment Mono is only for data. The identity is
set in the tron repository (`brand/identity/site/README.md` and `tokens.css`), which has a section on canvas figures that matches this
page. This page explains how to draw diagrams, figures and other canvas assets in that identity, so a rendition or export sits in a
Lyra Forge page without restyling.

![The Admiralty specimen: plates, stations, a beacon and soundings, then ordinary shapes: ink, the six tints, status, a proposal, a note, a person and an agent](admiralty/specimen-light.png)

## Start

Pick **Admiralty** as a canvas's palette, for everyone, in any of three places:

- **The index:** each tldraw canvas's card has a **Palette** menu at its foot. **New canvas** has a **Palette, for everyone** field,
  which remembers the last palette picked in that browser.
- **On the canvas:** **Appearance → Canvas palette, for everyone**. **In this browser** still lets one person look at it in another.
- **From the CLI:** `toucan new NAME --palette admiralty`, or `toucan --canvas NAME meta --palette admiralty` for a canvas that already exists.

![The index, with a palette menu on every card](admiralty/index-palettes.png)

```sh
toucan --canvas NAME import examples/admiralty-specimen.tg.json   # the specimen above, to copy from
```

The palette changes how every shape is drawn, so an existing canvas switches without anything being redrawn. It sets:

- **Type.** Every label is Source Sans 3, including shapes in tldraw's default handwritten style, whatever a browser's lettering
  setting. `serif` is Instrument Serif and `mono` is Fragment Mono.
- **Lines.** Chart hairlines (stroke 1.25), boxes with 2px corners, and arrow labels on small square plaques.
- **Frames.** Chart insets: a navy hairline, a white field on the chart-white page, and a chart-white heading.
- **Dark.** Night, `#0b1e36`, with chart-white ink. Every role keeps its meaning, a navy box becomes chart white, and magenta becomes
  `#f06aa8`.

## Colours: one ink, meaning in the tints

An Admiralty chart draws all its linework in one ink and tells areas apart by their tints: land buff, drying green, shallow-water
blue, deep-water white. A canvas works the same way. Lines and labels are navy, categories are fills, and colour as line is kept for the
few things that need to stand out. On this palette a box in one of the tints keeps a navy outline, whatever its colour, so a figure
can have six categories without competing with the hot spot.

| Kind | tldraw colour | Admiralty name | Use it for |
| --- | --- | --- | --- |
| Ink | `black` | Navy `#0f2a4a` | Lines, labels, the ordinary part. `fill: "fill"` with `label: "white"` is a navy box for what's central. |
| Ink | `grey` | Slate `#3d5674` | Supporting parts, links, what's quiet. |
| Tint | `blue` | Shallows `#cfe4ee` | What's underneath (transport, storage). A source note. |
| Tint | `light-blue` | Mist `#e6edf4` | Supporting areas. |
| Tint | `yellow` | Land buff `#f3e8c8` | The outside: other organisations, other systems. |
| Tint | `light-green` | Drying green `#e3ecd6` | Shared ground. |
| Tint | `light-violet` | Rose `#f4e7ef` | What's under review (toucan's review tint). |
| Tint | `light-red` | Sand `#f3ebe4` | Another group, when the others are taken. |
| Hot spot | `violet` | Chart magenta `#c2266f` | The decision or the single action. **One per figure.** |
| Mark | `red` | Port `#e0483e` | The person, always with a solid line. Only where a person did something. |
| Mark | `green` | Starboard `#2fae74` | The agent, always with a dotted line. Only where an agent did something. |
| Mark | `orange` | Amber `#a4521f` | A fault or a warning. |
| | `white` | Inverse ink | A dark box's label. It stays readable when dark mode flips the box to chart white. |

A tint shows only as a fill: give the box `fill: "solid"` for the pale tint, or `fill: "fill"` for a deeper one (keep the navy label).
In a text shape or an arrow, a tint's colour is a dark ink of its hue, but prefer navy. The marks (magenta, port, starboard, amber) are
the only colours drawn as lines. Port and starboard are never used for text, since starboard is too light on white to read.

Navy, slate, mist, shallows, magenta, port and starboard are the identity's tokens. Land buff, drying green, rose, sand and amber are
canvas extensions, after a chart's land, intertidal and caution colours.

## Lines: boxes carry status, arrows carry actors

| | Solid | Dotted | Dashed |
| --- | --- | --- | --- |
| A box's outline | It exists. Filled when it's live; an outline when it's earlier (a trial, being built). | It's to come. | A proposal, until a person accepts it (toucan's own proposals). |
| An arrow | A relation. In port red: the person did it. | Still to come, in slate. In starboard green: the agent did it. | Not used. |

Actors are encoded twice, by colour and by line, so a figure works in greyscale and for colour-blind readers.

## Type

| Role | Font | Size | Where |
| --- | --- | --- | --- |
| Figure title | Instrument Serif | the `plate` kit | one per figure |
| Section heading | `serif` | L | a text shape over a part of the figure |
| Box label | sans | M, the first line bold (`meta.look.title`) | every box |
| Annotation | sans | S, slate | a note beside a part, a caption |
| Data | `mono` | S | an index number, coordinates, a date |

Every label is Source Sans 3, including tldraw's default handwritten style. Write kickers and sources in sentence case: no uppercase
mono labels joined with dots, which is one of the generic generated looks the identity steers away from.

## Working canvas and figure

A canvas is a working surface first. Notes, comments, loose sketches and proposals can go anywhere, and none of it is published. A
**figure** is a frame headed by a `plate`, follows every rule on this page, and is what becomes a rendition. "One hot spot" counts
per figure, not per canvas. A note on an Admiralty canvas is a chart's notice, in its colour's tint (buff by default) with navy text.

## Kits

Four built-in kits draw the richer pieces. They use palette tokens and the palette's fonts, so they work on any palette, but they're
designed for this one. `toucan kit show ID` prints one, and `toucan kit use ID --set field=…` places one.

| Kit | What it is | Fields | Tones |
| --- | --- | --- | --- |
| `plate` | A figure's title block, as a chart's cartouche: double rule, kicker, serif title, a line of text, a source | `kicker`, `title`, `body`, `source` | `default`, `dark`, `quiet` |
| `station` | A part of a system: a rule in its tone, a mono index number, a bold title, a line, tags | `step`, `title`, `sub`, `tiles` | `default`, `neutral`, `accent` (the hot spot), `dark`, and the tints `shallows`, `mist`, `buff`, `drying`, `rose`, `sand` |
| `beacon` | The one thing to notice in a view: a magenta bar, a kicker, the text | `kicker`, `body` | `default`, `source` (a shallows source note), `quiet`, `dark` |
| `sounding` | A number worth reading: the figure in display type, what it counts, its source | `value`, `label`, `source` | `default`, `accent` |

```sh
toucan kit use plate --key title --w 520 --set kicker="Fig. 2 · Toucan" --set title="How a canvas reaches a page" --set source="toucan 0.24, December 2026"
toucan kit use station --key relay --tone shallows --set step=02 --set title=Relay --set sub="Every tab in sync" --set "tiles=ws|sync"
toucan kit use beacon --key why --set kicker=Decision --set body="A rendition is redrawn only when a person asks."
toucan kit use sounding --key canvases --set value=26 --set label=canvases --set source="live server, December 2026"
```

A `station` in the `accent` tone and a `beacon` in the `default` tone are both the hot spot. Use one of them per view. A canvas can
restyle any kit for itself with `toucan kit put ID FILE`. In a new kit, a text row can set `font` (`sans`, `serif`, `mono`, `draw`)
and `caps: true`. A frame can have an `inset`, a second hairline inside its edge:
`"frame": { "inset": { "stroke": "text", "gap": 4, "width": 0.75 } }`.

## Diagrams from an engine

A diagram laid out by an engine is drawn in Admiralty with a house style:

```sh
toucan diagram draw examples/admiralty-diagram.json --mode native --style admiralty            # boxes with bold titles
toucan diagram draw examples/admiralty-diagram.json --mode native --style admiralty-stations   # panels as station kits
```

![The same open-diagram layout in the admiralty and admiralty-stations styles](admiralty/native-diagram.png)

Panel tones map to roles: `accent` is magenta, `dark` is navy, `neutral` is unfilled slate, and a `resource` is land buff. Status
follows the identity: `live` is filled, `trial` and `building` are outlines, `planned` is a dotted outline, and `retiring` is an amber
outline. A `planned` link is dotted. Links are squared off, like a chart's tracks.

## Making a figure for a page

1. Set the palette. Draw from a template, a graph or the kits. Keep box text short, and put longer text in `meta.detail`.
2. Give the figure a `plate`, or a serif text shape, as its heading, rather than relying on a frame's name. tldraw draws frame headings
   in a fixed font (Inter on screen, Arial in exports), and it's the one part of the canvas the palette can't set.
3. Give each figure one magenta piece. If everything is highlighted, nothing is. Show categories with tints, not more line colours.
4. Use port and starboard only for what a person or an agent did, and always with their line: solid for the person, dotted for the
   agent.
5. Check it with `toucan routine run check-diagram` and a screenshot in light and dark.
6. Publish it as a rendition (`toucan rendition set NAME --frame KEY --format svg`, then `rendition publish NAME`) and include it in
   the page by name. The SVG carries the Admiralty fonts, so it looks the same in a page that doesn't load them.

The fonts are bundled under `app/fonts`, with their SIL Open Font Licence texts.

![The specimen in dark mode](admiralty/specimen-dark.png)
