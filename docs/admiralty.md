# Admiralty on the canvas

Lyra Forge pages use the Admiralty identity: navy ink on chart white, slate and mist for supporting text, and magenta for the one thing
that needs attention. Display type is Instrument Serif, reading type Source Sans 3, and data Fragment Mono
([project-pages style guide](project-pages-style-guide.md)). This page explains how to draw diagrams, figures and other canvas assets in
that identity, so a rendition or export sits in a Lyra Forge page without restyling.

![The Admiralty specimen: plates, stations, a beacon and soundings, then ordinary shapes in every role colour](admiralty/specimen-light.png)

## Start

```sh
toucan --canvas NAME meta --palette admiralty          # everyone sees the canvas in Admiralty
toucan --canvas NAME import examples/admiralty-specimen.tg.json   # the specimen above, to copy from
```

The palette changes how every shape is drawn, so a canvas that already exists switches with nothing redrawn. It sets:

- **Type.** Shapes in the default (handwritten) and sans styles use Source Sans 3, serif uses Instrument Serif, and mono uses Fragment
  Mono. On this palette, the handwritten font is replaced by Source Sans 3, whatever a browser's lettering setting.
- **Lines.** Chart hairlines (stroke 1.25), boxes with 2px corners, and arrow labels on small square plaques.
- **Frames.** Chart insets: a navy hairline, a white field on the chart-white page, and a chart-white heading.
- **Dark.** Night, `#0b1e36`, with chart-white ink. Every role keeps its meaning, and a navy box becomes chart white.

## Colours by role

Each tldraw colour has a job. Pick the job first and the colour follows. A box's `fill: "solid"` shows the pale tint,
`fill: "semi"` shows white, `fill: "fill"` shows the strong colour with a `label: "white"`, and `fill: "none"` leaves the page showing.

| tldraw colour | Admiralty role | Line, tint (light) | Use it for |
| --- | --- | --- | --- |
| `black` | Navy ink | `#0f2a4a`, `#e3eaf0` | The ordinary part. `fill: "fill"` is a navy box for what's central. |
| `grey` | Slate and mist | `#3d5674`, `#edf1f4` | Supporting parts, links, what's quiet or neutral. |
| `blue`, `light-blue` | Sea blue and shallows | `#1f5f8b`, `#cfe4ee` | Systems, places, what is underneath: transport, storage. |
| `violet`, `light-violet` | Magenta and beacon | `#c2266f`, `#f4e7ef` | The decision, the timing, the thing to look at. Use one or two per figure. |
| `yellow` | Land buff | `#7a5c16`, `#f3e8c8` | The outside: people, organisations, other systems. |
| `green`, `light-green` | Drying green | `#3f6a3c`, `#e1ebd5` | What's live, shared ground, a state that's good. |
| `orange` | Amber | `#a4521f`, `#f8e6d8` | A warning short of a fault. |
| `red`, `light-red` | Fault | `#a3302b`, `#f7e3e1` | Only a real fault or danger. |
| `white` | Inverse ink | white, or night in dark | A dark box's label. |

Navy, slate, mist, shallows, magenta, beacon and the rose tint `#f4e7ef` come from the style guide. Land buff, drying green, amber and
fault are this palette's extensions. They follow an Admiralty chart's land, intertidal and caution colours, and keep the same muted
weight. Dashes carry state, as on a map: **dashed** for planned, **dotted** for a link still to build or a weak relation, **solid** for
what exists.

## Kits

Four built-in kits draw the richer pieces. They use palette tokens and the palette's fonts, so they work on any palette, and they're
designed for this one. `toucan kit show ID` prints one, and `toucan kit use ID --set field=…` places one.

| Kit | What it is | Fields | Tones |
| --- | --- | --- | --- |
| `plate` | A figure's title block, as a chart's cartouche: double rule, mono kicker, serif title, a line of text, a source | `kicker`, `title`, `body`, `source` | `default`, `dark`, `quiet` |
| `station` | A part of a system: a rule in its tone, a mono index, a bold title, a line, mono tags | `step`, `title`, `sub`, `tiles` | `default`, `neutral`, `accent`, `water`, `land`, `dark` |
| `beacon` | The one thing to notice: a magenta bar, a kicker, the text | `kicker`, `body` | `default`, `water`, `quiet`, `dark` |
| `sounding` | A number worth reading: the figure in display type, what it counts, its source | `value`, `label`, `source` | `default`, `accent`, `water` |

```sh
toucan kit use plate --key title --w 520 --set kicker="Fig. 2 · Toucan" --set title="How a canvas reaches a page" --set source="toucan 0.24 · Dec 2026"
toucan kit use station --key relay --tone water --set step=02 --set title=Relay --set sub="Every tab in sync" --set "tiles=ws|sync"
toucan kit use beacon --key why --set kicker=Decision --set body="A rendition is redrawn only when a person asks."
toucan kit use sounding --key canvases --set value=26 --set label=canvases --set source="live server · Dec 2026"
```

A canvas restyles any of them for itself with `toucan kit put ID FILE`. When designing a new kit, a text row can use `font` (`sans`, `serif`,
`mono`, `draw`) and `caps: true`. A frame can have an `inset`, a second hairline inside its edge:
`"frame": { "inset": { "stroke": "text", "gap": 4, "width": 0.75 } }`.

## Diagrams from an engine

A diagram laid out by an engine is drawn in Admiralty with a house style:

```sh
toucan diagram draw examples/admiralty-diagram.json --mode native --style admiralty            # boxes with bold titles
toucan diagram draw examples/admiralty-diagram.json --mode native --style admiralty-stations   # panels as station kits
```

![The same open-diagram layout in the admiralty and admiralty-stations styles](admiralty/native-diagram.png)

Panel tones map to roles. `accent` is magenta, `dark` is navy, `neutral` is unfilled slate, and a `resource` is land buff. A `planned`
panel is dashed, and a `planned` link is dotted. Links are squared, as a chart's tracks are.

## Making a figure for a page

1. Set the palette. Draw from a template, a graph or the kits, keeping box text short and longer text in `meta.detail`.
2. Give the figure a `plate`, or a serif text shape as its heading, rather than relying on a frame's name. Frame headings are drawn by
   tldraw in a fixed font (Inter on screen, Arial in exports), which is the one piece of the canvas the palette can't set.
3. Use at most two magenta pieces. If everything is highlighted, nothing is.
4. Check it with `toucan routine run check-diagram` and a screenshot in light and dark.
5. Publish it as a rendition (`toucan rendition set NAME --frame KEY --format svg`, then `rendition publish NAME`) and include it in the page
   by name. The SVG carries the Admiralty fonts, so it renders the same in a page that doesn't load them.

The fonts are bundled under `app/fonts` with their SIL Open Font Licence texts.

![The specimen in dark mode](admiralty/specimen-dark.png)
