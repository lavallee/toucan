# Admiralty on the canvas

Lyra Forge pages use the Admiralty identity: navy ink on chart white, slate and mist for supporting text, and chart magenta for the
one hot spot in a view. Display type is Instrument Serif, text is Source Sans 3, and Fragment Mono is only for data. The identity is
set in the tron repository (`brand/identity/site/README.md` and `tokens.css`), which has a section on canvas figures that matches this
page. This page explains how to draw diagrams, figures and other canvas assets in that identity, so a rendition or export sits in a
Lyra Forge page without restyling.

![The Admiralty specimen: plates, stations, a beacon and soundings, then ordinary shapes by role and status, a person and an agent](admiralty/specimen-light.png)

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

## Colours by role

Each tldraw colour has a job. Pick the job first, and the colour follows. On a box, `fill: "solid"` shows the pale tint and
`fill: "semi"` shows white. `fill: "fill"` shows the strong colour, with `label: "white"`. `fill: "none"` leaves the page showing.

| tldraw colour | Admiralty role | Line, tint (light) | Use it for |
| --- | --- | --- | --- |
| `black` | Navy ink | `#0f2a4a`, `#e3eaf0` | The ordinary part. `fill: "fill"` is a navy box for what's central. |
| `grey` | Slate and mist | `#3d5674`, `#edf1f4` | Supporting parts, links, what's quiet. |
| `blue`, `light-blue` | Sea blue and shallows | `#1f5f8b`, `#cfe4ee` | Systems and places underneath, such as transport and storage. A source note. |
| `violet`, `light-violet` | Chart magenta | `#c2266f`, `#f4e7ef` | The one hot spot: the decision or the single action. One per view. |
| `red` | Port | `#e0483e`, `#fbe4e2` | The person, always drawn with a solid line. Only where a person did something. |
| `green` | Starboard | `#2fae74`, `#dcf2e7` | The agent, always drawn with a dotted line. Only where an agent did something. |
| `yellow` | Land buff | `#7a5c16`, `#f3e8c8` | The outside: other organisations, other systems. |
| `orange` | Amber | `#a4521f`, `#f8e6d8` | A fault or a warning. |
| `white` | Inverse ink | white, or night in dark | A dark box's label. |

Navy, slate, mist, shallows, magenta, port and starboard are the identity's tokens. Land buff and amber are this palette's
extensions, after a chart's land and caution colours. Actors are encoded twice, by colour and by line, so a figure works in
greyscale and for colour-blind readers.

**Status** is shown by the outline and fill, as in the identity: **live** is a solid, filled box; **earlier** (a trial, something
being built) is an outline; **to come** is a dotted outline. A link still to build is dotted.

## Type

- **Instrument Serif** for display: a figure's title (`plate`) and a figure worth reading (`sounding`).
- **Source Sans 3** for everything else: box labels, kickers, tags, sources.
- **Fragment Mono** only for data: an index number, coordinates, a timestamp, dates in a table.
- **No uppercase mono labels** joined with dots. That's one of the generic generated looks the identity steers away from. Write
  kickers and sources in sentence case.

## Kits

Four built-in kits draw the richer pieces. They use palette tokens and the palette's fonts, so they work on any palette, but they're
designed for this one. `toucan kit show ID` prints one, and `toucan kit use ID --set field=…` places one.

| Kit | What it is | Fields | Tones |
| --- | --- | --- | --- |
| `plate` | A figure's title block, as a chart's cartouche: double rule, kicker, serif title, a line of text, a source | `kicker`, `title`, `body`, `source` | `default`, `dark`, `quiet` |
| `station` | A part of a system: a rule in its tone, a mono index number, a bold title, a line, tags | `step`, `title`, `sub`, `tiles` | `default`, `neutral`, `accent`, `water`, `land`, `dark` |
| `beacon` | The one thing to notice in a view: a magenta bar, a kicker, the text | `kicker`, `body` | `default`, `source` (a shallows source note), `quiet`, `dark` |
| `sounding` | A number worth reading: the figure in display type, what it counts, its source | `value`, `label`, `source` | `default`, `accent`, `water` |

```sh
toucan kit use plate --key title --w 520 --set kicker="Fig. 2 · Toucan" --set title="How a canvas reaches a page" --set source="toucan 0.24, December 2026"
toucan kit use station --key relay --tone water --set step=02 --set title=Relay --set sub="Every tab in sync" --set "tiles=ws|sync"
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
follows the identity: `live` is filled, `trial` and `building` are outlines, and `planned` is a dotted outline. A `planned` link is
dotted. Links are squared off, like a chart's tracks.

## Making a figure for a page

1. Set the palette. Draw from a template, a graph or the kits. Keep box text short, and put longer text in `meta.detail`.
2. Give the figure a `plate`, or a serif text shape, as its heading, rather than relying on a frame's name. tldraw draws frame headings
   in a fixed font (Inter on screen, Arial in exports), and it's the one part of the canvas the palette can't set.
3. Give each view one magenta piece. If everything is highlighted, nothing is.
4. Use port and starboard only for what a person or an agent did, and always with their line: solid for the person, dotted for the
   agent.
5. Check it with `toucan routine run check-diagram` and a screenshot in light and dark.
6. Publish it as a rendition (`toucan rendition set NAME --frame KEY --format svg`, then `rendition publish NAME`) and include it in
   the page by name. The SVG carries the Admiralty fonts, so it looks the same in a page that doesn't load them.

The fonts are bundled under `app/fonts`, with their SIL Open Font Licence texts.

![The specimen in dark mode](admiralty/specimen-dark.png)
