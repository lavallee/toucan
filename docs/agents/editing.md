# Editing diagrams

## Graphs: the engine-neutral path

A canvas reads and writes as a *toucan graph* (TG, `lib/tg.mjs`): `groups` (frames), `nodes` (boxes) and
`edges` (arrows), each with a stable `key`, optional `box` (page coordinates), `style` (tldraw's
vocabulary: color, fill, dash, geo; an arrow's also route, anchors, bend, elbowMid) and `meta`. Every engine's `toucan` has `graph()` and
`await applyGraph(tg, {move, prune})`, and the CLI's `graph`/`import` speak TG, JSON Canvas (Obsidian),
Mermaid flowcharts, DOT (export only) and `.excalidraw`.

- **Import is a keyed upsert.** Existing shapes get only the fields the file carries and keep their
  position unless `--move`; a missing field means "leave it" (a bare Mermaid reference `a --> b` doesn't
  relabel `a`; a node outside any subgraph keeps its frame). New shapes without a position are laid out
  with ELK beside the existing content, or below what they connect to. Arrows match by endpoints (`edge:<from>-><to>`). Nothing is
  deleted without `--prune`.
- **Mermaid is a good edit language** for structure: write a small flowchart of what to add or relabel
  and `import` it. Use `exec` with the engine's own API for styling or anything TG can't say.
- `graph` reads the server's copy, which can trail an edit a tab made a moment ago.
- **Arrows go round boxes.** An arrow an import or a `draw` adds that would run through a box is routed round it, as the engine
  draws it (`lib/route.mjs`): an elbow out of other sides, or with its middle run (`elbowMid`, 0..1 across the gap) moved, or
  a gentle curve; a label another arrow crosses slides along its own arrow (tldraw). An elbow only goes round the outside of its
  own two ends, so in a `draw` flow a loop back against the flow leaves and arrives on the right (running down) or the bottom
  (running across), with its ends put at the edge of what it passes. Arrows already on the canvas are left alone; `routine run
  tidy-arrows` or `clean-up` reroutes those.

## Engines

- **tldraw** (default): `editor` is the tldraw Editor, `tl` the tldraw module; full helpers below.
- **Excalidraw**: `editor` is the ExcalidrawImperativeAPI (`getSceneElements()`, `updateScene({elements,
  captureUpdate})`, …), `tl` the `@excalidraw/excalidraw` module. `toucan` has the core: `summary`,
  `graph`, `applyGraph`, `screenshot`, `zoomTo`, `get`, `remove`, `text`, `keyOf`, and the same `measure()`, `tidy` and
  `scene` as tldraw (so every shipped routine runs there too). A shape's key is its
  `customData.key` (falling back to its id). Change elements with `tl.newElementWith(el, {...})`, which
  bumps the version so the edit syncs to other tabs; prefer `applyGraph` for structure. Import doesn't move an existing element into a different frame there (it does on tldraw); reparent it with `frameId` yourself.
- Converting a canvas between engines is `new NAME --engine E --from CANVAS` (through TG: keys, text,
  grouping, arrows, meta and positions survive; engine-specific styling is approximated).

## Helpers (`toucan.*`) — prefer these; they are idempotent by key
Exec evaluates the body of an async function with `editor`, `tl`, and `toucan` in scope. Return a JSON value to report the result.


- `node(key, {x,y,w,h,text,geo,color,fill,dash,size,parent,meta,move,proposed})` — create/update a box. An existing
  box changes only in what you pass, and keeps its position unless `move: true`. A new box with no position goes
  somewhere free. `parent` is a frame key; x/y are then frame-relative.
- A frame, like a box, changes only in what you pass.
- `frame(key, {x,y,w,h,name,color})`, `edge(fromKey, toKey, {text,color,dash,kind,bend,proposed})` — bound arrow.
- `propose(...keys)`, `proposals()`, `accept(...keys)`, `reject(...keys)` — see Proposals.
- `get(key)`, `idFor(key)`, `text(shape)`, `find(q)`, `summary({within})`, `remove(...keys)`, `zoomTo(keys?)`, `pulse(keys)`
- `await layout(keys | null, {within: frameKey, direction: 'RIGHT'|'DOWN', spacing, layerSpacing})` — ELK.

Colours: black grey light-violet violet blue light-blue yellow orange green light-green light-red red white.
Only these (and tldraw's geo shapes: rectangle, ellipse, diamond, oval, cloud, hexagon…) work: `node` and `edge` refuse anything else by name,
`draw` refuses it before drawing, and `applyGraph`/`import` use the default instead and list what they changed in `styleFallbacks`.
Fill: none semi solid pattern. Dash: draw solid dashed dotted. Size: s m l xl.

Plain tldraw also works: `editor.updateShapes([...])`, `editor.createShape({...})` — but always pass
`parentId` (a frame id or `editor.getCurrentPageId()`), or tldraw drops new shapes into whatever frame
is under them. Text uses rich text: `props.richText = tl.toRichText('…')`.

## Diagrams from an engine: the spec is the record

A diagram engine (a `toucan-diagram-NAME` plugin, such as `examples/toucan-diagram-open-diagram` for open-diagram) lays a spec out with
its own rules and checks, and toucan draws the result. `toucan plugins` lists the engines found.

- `toucan diagram draw system.json --mode exact` draws the engine's own picture of each panel, group and line (tldraw only):
  it looks exactly like the engine's output. `--mode native` draws ordinary boxes and arrows in a **house style** (`--style house`,
  the default; `files/PATH` for one in the canvas's files; a name saved in the data folder's `_styles/`; or a `toucan-style-NAME`
  plugin). Native works in both engines and its text can be edited on the canvas.
- The spec is kept in `files/diagrams/NAME.json`. **Change the diagram by editing the spec**, then `toucan diagram redraw NAME`: the
  engine lays it out again. Don't move, restyle or retitle shapes keyed `diagram:NAME:…` with `exec`. In the person's tab, those
  gestures are edits to the spec: a panel dropped in another column moves there in the spec, a retitled box retitles the panel, a
  deleted one is removed, and an arrow drawn between two panels becomes a link. Each syncs as soon as the gesture ends, and the
  engine lays the diagram out again. `toucan diagram sync NAME` does the same on demand, for example on an Excalidraw canvas.
- `diagram draw` and `diagram redraw` report the engine's `problems` (crossing lines, labels on boxes...). Fix them in the spec.
  `toucan diagram show NAME` gives the spec, the binding and the last problems. `diagram set NAME --mode native` switches how it's
  drawn, and `diagram release NAME` lets go: the shapes stay, as ordinary ones.

## Kits: shapes made from a template

A **kit** draws a richer shape than a box can: open-diagram's **panel** (a header band in its tone, a step badge, a title and
subtitle, tiles) or a **card** (a bold title over wrapped text that grows). Kit shapes are one tldraw shape type, `kit`, drawn from a
JSON template in the canvas palette; they take arrows, resize, export and are edited on the canvas with a double-click.

```sh
toucan kit list                                     # built-in panel, card, plate, station, beacon, sounding; the canvas's own; shared ones
toucan kit use panel --key api --tone accent --set title="Orders API" --set sub="REST, Postgres" --set step=2 --set "tiles=orders|refunds"
toucan kit use card --key why --w 420 --set title="Why" --set body="…"
toucan diagram draw system.json --mode native --style panels   # a diagram's panels as kit panels
```

In a graph, a node with `kit: { id, tone, fields }` is drawn from that kit (on Excalidraw, as a box with its text). A kit's
template says its fields (text or list), its tones, a frame, and rows (band, text, chips, rule, space) or parts held to its edges;
its colours are palette tokens (`grey.semi`, `text`, `tone.head`), so it follows the canvas palette. `toucan kit show panel` prints
one. Save a canvas's own with `toucan kit put ID FILE` (it lands in `files/kits/ID.json`, where you can edit it and `toucan kit
reload`), or one for every canvas with `--shared`. A canvas's own kit wins over a shared one, and either over a built-in one of
the same id, so a canvas can restyle `panel` for itself. Changing a kit redraws every shape made from it.
A text row (or a chip or badge) can set `font`, one of the palette's `sans` (the default), `serif`, `mono` or `draw`, and `caps: true`
to set it in capitals. A frame can have an `inset`, a second hairline inside its edge: `{ "stroke": "text", "gap": 4, "width": 0.75 }`.

**Design a new kit by drawing it**, then bake it. Draw it from ordinary shapes, using looks for the finish: a `rounded` body, a band
across the top, text where the content goes. Write what changes from shape to shape as a field: `{title}` or `{title=Orders API}` is
text, `{tiles[]=orders|refunds}` a list drawn as chips. Then `toucan kit bake service` (the selection, or `--keys a,b,c`) saves the
template to `files/kits/service.json` and swaps the drawing for one `service` shape; `--keep` leaves the drawing. The box as big as
the drawing is the frame; every other part is held to the edges nearest it, and stretches if it spans the shape, so the kit
resizes sensibly. Colours become palette tokens. Text with no `{…}` anywhere becomes fields in reading order (`title`, `sub`,
`text3`…). Look at the result with a screenshot, adjust the JSON if a part should sit differently, and `toucan kit reload`.

## Templates and layout: don't place boxes by hand

Most diagrams are a known shape, and a canvas *has* diagrams rather than *being* one. `toucan templates` lists two sorts, each a realistic
sample you can edit:

- **Blocks**, one diagram each, in groups: processes (flowchart, swimlane, sequence, state machine, build pipeline, funnel, cycle, SIPOC),
  structures (org chart, decision tree, mind map, OKR tree), systems (layered architecture, service map, systems map, network, entity relationships), time
  (roadmap, timeline), work (kanban, customer journey, responsibility chart, retro, empathy map, story map) and decisions (2x2, comparison table,
  fishbone, pros and cons, SWOT, stakeholder map, Eisenhower, five whys, decision log).
- **Starters**, a whole canvas on one subject made of several blocks under their own headings: system design, incident review, product strategy,
  project kickoff, research plan, team retro.

`toucan new NAME --template ID` makes a canvas from either, with the right format. `toucan --canvas NAME add ID` puts one beside what's already on a
canvas, on either engine, and never over it: if its keys clash it takes a prefix, which the command reports. People do the same from **Add** above
the canvas. Then change its boxes with `toucan.node`, or `import` more.

To draw on a canvas you're already on, describe the diagram as data and let the engine place it: `toucan templates show flowchart` shows the form,
and `toucan --canvas NAME draw plan.json` lays it out beside what's there. Each `kind` (flow, tree, mindmap, lanes, grid, board, quadrant, timeline, gantt,
sequence, fishbone, funnel, stack, cycle, map) has its own fields, and a box's `detail` is what opens on click. A new drawing never overwrites what's there: if its keys clash, the keys the layout made up (`col-0`, `map-title`) take a `d2-` prefix, the ones you wrote stay as you wrote them, and the command reports the prefix. (If a key you wrote clashes too, the whole drawing takes the prefix: drawing a section twice must not overwrite it.) `--prefix P` puts `P` on every key, yours included, so two grids or maps of one kind on one canvas never meet and stay stable. To change an earlier drawing, draw it again with `--update`, and `--move` to reposition its boxes too: the redrawn layout is moved to where the section is now (the top left of the shapes it replaces), not to the origin. `--frame KEY --title T` wraps the drawing in a titled frame (marked `meta.section`, so `measure()` scores it as a section); with `--update` and a frame already on the canvas, a drawing with nothing to replace goes into that frame. The frame's key is as given, never prefixed.

A **flow** keeps the order you wrote its boxes and groups in when it has to break a cycle (a group that feeds an earlier one runs backward, as a loop, rather than reordering the picture). A flow whose groups or boxes have no arrows between them (six state machines, each in a group) is laid out piece by piece and packed in rows in the order written, three to a row for six, rather than one long row: `columns` sets how many to a row, `aspect` (default 1.4) the shape of the whole. A box is as wide as its longest word needs (`typed_no_body` doesn't break in the middle), unless you gave it a `w`; a **sequence** sizes each participant by its longest word, makes each gap wide enough for the label of the message across it, and each row as tall as its label or self-message note.

For many named parts in a few systems, draw a **map** (`toucan templates show systems-map`): `columns` of panels, each with `tiles` packed in a grid,
and `links` between panels. A tile or a panel can have a `status` (live, building, trial, planned, retiring), shown by colour, line and word and kept
in `meta.status`; the key at the top lists only the states the picture uses. A panel takes a `step` number, a `sub` line and a `footer` such as
"Owner: Data team". A link with `"kind": "planned"` (or `"dash": "dotted"`) is dotted and puts "Dotted arrow: still to build" in the key; `"dash": "dashed"` is dashed and means nothing about plans (configuration, feedback). Tiles in a panel that have arrows between them are spaced to hold them, by the longest label across and a label's height down. A link past a column, or back against the reading direction, travels in a lane above
or below the picture (`"lane": "top"` or `"bottom"` to choose), and no arrow runs through a panel it doesn't end in. Never invent an owner, a step or
a state: leave out what the person didn't give you. In a Mermaid import, a class named like a state (`a:::planned`, or `class a,b building`) sets it.
(The form follows [open-diagram](https://github.com/lukendeasy/open-diagram) by Luke Deasy.)

`toucan describe` says what a diagram says, in plain words: each frame and what it holds, the state of each part, and every arrow with its
label. Read it against the request before you answer: every part the person named should be there, and nothing they didn't. `toucan export OUT`
writes the canvas as a file, by the ending of `OUT`: `.svg` (sharp at any size, with its title and that description inside it, for a document
or a pull request), `.png`, `.gif` (the animated build), or the graph as `.mmd`, `.canvas`, `.dot`, `.excalidraw`, `.json` or `.txt`. People
get the same from **Export** above the canvas.

A tldraw canvas has a **palette** everyone sees it in: `toucan meta --palette default|press|admiralty|diagram`. **Letterpress**
(`press`) is paper and ink, **Admiralty** is Lyra Forge chart white, navy and magenta, and **Diagram** is open-diagram's charcoal,
quiet greys and soft yellow, with rounded corners and pill-shaped arrow labels. A person can pick another for themselves in
**Appearance → Canvas palette**, which persists in that browser. SVG exported by an editor uses its current palette.

**Admiralty** is for Lyra Forge collateral. It also sets the type: every label in Source Sans 3 (the handwritten style too), `serif` in
Instrument Serif and `mono` in Fragment Mono (only for data: an index number, a date), all carried in an SVG export. No uppercase
mono labels. As on a chart, the ink is one colour and meaning lives in fills: `black` (navy) and `grey` (slate) are the ink; `blue`
(shallows), `light-blue` (mist), `yellow` (land buff), `light-green` (drying green), `light-violet` (rose) and `light-red` (sand) are
tints for categories, shown as fills (`fill: "solid"`), and a box in a tint keeps a navy outline; `violet` is chart magenta, the one hot
spot per figure; `red` is port for the person (always a solid line), `green` starboard for the agent (always dotted), `orange` amber
for a fault. A box's outline carries status (solid exists, filled when live; dotted is to come; dashed is an unaccepted proposal); an
arrow's carries the actor. Its kits are `plate` (a
figure's title block), `station` (a part of a system, with tones `accent`, `water`, `land`, `dark`, `neutral`), `beacon` (the one thing
to notice) and `sounding` (a figure worth reading). An engine's diagram takes `--style admiralty` or `--style admiralty-stations`.
Head a figure with a `plate` or a serif text shape rather than a frame's name: frame headings keep tldraw's own font.
`examples/admiralty-specimen.tg.json` imports every piece to copy from, and the repository's `docs/admiralty.md` has the full guide.
People set a canvas's palette from the index (each card, and **New canvas**) or **Appearance**; `toucan new --palette` does it at birth. `toucan summary` gives the canvas's `palette` and a `paletteGuide` for Admiralty, Letterpress or Diagram; the chat brief carries them too.

## Looks: rounded boxes and bold titles, still ordinary shapes

TG styles take tldraw's own values, plus toucan's `rounded` geo (a rectangle with round corners) and, for a box's label, `label` (its
colour), `align` and `valign` (`start`, `middle`, `end`). What a style can't say goes in `meta.look` (lib/looks.mjs):

```json
{ "key": "api", "text": "Orders API\nREST, Postgres", "box": {…},
  "style": { "geo": "rounded", "color": "grey", "fill": "semi", "align": "start", "valign": "start" },
  "meta": { "look": { "title": "bold", "radius": 10, "text": 13 } } }
```

`title: "bold"` makes the first line a bold title over the rest, and `weight: "bold"` the whole label; both are written into the label's
text. `radius` (a `rounded` box's corners), `text` (label size), `stroke` (line width) and `padding` are drawn by toucan's editor; the
shape stays an ordinary geo box anywhere else. For a dark box use `fill: "fill"` with `label: "white"`. Prefer this to new shape
types: every tool, export and person's edit already understands these shapes.

**Renditions** are for a picture a document keeps: a named, published picture of part of a canvas that other documents include by
name, and that says whether the canvas has moved on since. `toucan rendition set NAME --frame KEY` (or `--keys a,b`, or `--all`,
the default; `--format svg|png`, `--alt TEXT`, `--title TEXT`) says what it shows; set it again to change it, and what you leave out
stays as it was. `toucan rendition publish NAME` draws it now, the way `export` does, into the canvas's data folder
(`<data>/CANVAS.renditions/NAME.svg`, with `NAME.json` beside it: what it shows, the canvas version and a hash of the shapes it was
drawn from, a hash of the picture, and when it was published; an unchanged picture keeps its date). It also lists the picture in the
include catalogue shared by this machine's tools (`$INCLUDES_CATALOGUE`, else `~/.config/includes/catalogue.json`) as
`toucan:CANVAS/NAME`, which a document names as `<!-- include: toucan:CANVAS/NAME -->`; `--no-catalogue` leaves it out.
`toucan rendition list` says which are `current` and which are `behind`, and `rendition remove NAME` takes one away, with its entry.
A rendition is drawn only when asked, never when the canvas is saved: publish again when the person wants the documents that include
it to change, and give it `--alt` words for people who can't see it. People publish one from **Export**, under Rendition.

`toucan.measure({ within: FRAME_KEY })` judges one frame and what is in it as if it were the canvas, and `toucan.tidy.all({ within })` (and every other tidy pass) arranges only that frame, moving nothing outside it. Without `within`, a canvas of several sections (top-level frames marked `meta.section`, as `draw --frame` makes; or, with none marked, two or more top-level frames that each hold frames of their own) gets a score for each in `sections` and `score` is their mean (`wholeScore` is the one-number score, which falls toward 0 as sections are added).

`toucan.measure()` measures the diagram as drawn and returns a `score` out of 100 and `findings`, each naming the shapes involved: overlaps, text that
outgrew its box, arrows through boxes, crossings, labels on boxes or on each other, arrows through other arrows' labels, arrows through a map's panels, boxes cut off by a frame, frame names cut off at the frame's width, two arrows running along one line, a word longer than the box it is in (so it breaks mid-word), a label half under a box (its own end too), and a frame of more than ten boxes that is mostly empty. Cells of a `grid` aren't compared for uneven columns: a table's rows differ. `routine run check-diagram` reports the same, points at
the shapes, and gives a `fixes` line for each kind of finding: what to run or change to clear it. Use it after a layout change: it's faster than a screenshot and says exactly what to fix. What a good diagram has, roughly in order: nothing
overlapping or cut off; arrows that don't run through boxes; boxes of a kind that match and line up; one direction of flow; short titles, with the rest in
`meta.detail`; and text you can read when the whole diagram fits on screen (on a big canvas, over 25 boxes or three or more frames, that
last one is only a measure: it's read by zooming in).

`toucan.measure()` and `toucan.tidy.*` read the canvas through `toucan.scene` (app/scene.js), the same on both engines: `scene.items()` gives every
shape in page coordinates with its `kind` (box, frame, text, note, arrow), `scene.arrows()` what each arrow joins and how it runs, and `place`,
`restyle`, `setArrow`, `checkpoint` and `rollback` change them. Use it for a routine that should run on either engine. On Excalidraw its changes
land together in one `updateScene` when the exec ends (one undo step), moving a box moves its label, and the arrows bound to it are drawn again.

## Formats and details: short boxes, with the rest a click away

A box should be short: a name or a title. What's behind it goes in `meta.detail` (`toucan.node(key, {meta: {detail: '…'}})`), which
opens in a card when someone selects the box. `meta.see` is a list of `{key, label}` cross-references, shown as jumps in that card, which
keeps long arrows off the canvas. A thread on a box tells its agent the box's detail.

A canvas can have a **format**, set with `toucan meta --canvas-format story|ideas|process|hierarchy|timeline|board|system|none` or `new --canvas-format`. It moves nothing. It says how to
move through the canvas with ← and → in that card, and tells agents how to behave there, through the brief:

- **story**: one path; ← → follow the arrows. Answers go as dashed branches beside the stop.
- **ideas**: frames are ideas and a gap means something; ← → move along a frame. Don't fill gaps.
- **process**, **hierarchy**: steps and decisions, or a tree; ← → follow arrows.
- **timeline**, **board**: a position means something; ← → move along a frame or row.
- **system**: named parts and real connections; ← → follow arrows, and the card lists the choices where they branch. Zoomed out on tldraw, people see frames and
  how many connections run between them, and a frame opens on click. That's only what they see: `summary`, `graph`, `screenshot` and exports still have every shape.

Solid arrows are the way through, so proposals and dotted arrows are skipped when walking. `animate` (and **Export** above the canvas) builds
the diagram up in that same order as a GIF: from where it starts, each box with the arrows that join it to what's already there, a fork's
branches together, lanes and frames first; nothing on the canvas changes. The **Air out** routine (`routine run air-out`)
converts a dense diagram: long text moves to `meta.detail`, names get larger, and things spread a little. Run it only when asked. Region threads keep their position, so they may need re-anchoring afterwards.
