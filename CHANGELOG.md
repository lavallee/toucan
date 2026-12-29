# Changelog

All notable changes to toucan are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and toucan uses [semantic versioning](https://semver.org/).

## [Unreleased]

### Documentation

- The site uses the shared Lyra Forge header, footer, type and colours on every page, including the explorer.
- README credits shadcn/ui for the pattern that code blocks inside Markdown follow.

## [0.33.0] — 2026-12-13

### Added

- **Live UI wiring for v0.30–v0.32 capabilities:** Added OCIF v0.7 export to `app/ExportMenu.tsx`, wired `LivePreviewTrigger` into `app/Review.tsx` handoff cards (mounted in both tldraw `app/App.tsx` and `app/ExcalidrawApp.tsx`), and wired an idle-guarded `ReviewRituals` voting/timer bar into tldraw's `TopPanel`.
- **Layout craft #9–#11 (`lib/tg.mjs`, `lib/layouts.mjs`):** Enhanced `describe()` with prototype-safe custom state tokens, skipped markers, and deterministic reading order; added nested groups/panels (with cycle validation and minimum empty-group bounds) and grid `corner` header cells; added curved state-machine back-edges (`route: 'curve'`) and downward-group `placeEdgeLabels()` avoiding label-on-box / label-under-box collisions.
- **Docs, `llms.txt` & Claude plugin icon:** Refreshed `llms.txt`, `website/content/quickstart.md`, and `website/work/features.json` (71 → 81 features across 9 groups), and added a 512×512 Admiralty-palette `.claude-plugin/icon.png` clearing the `ICON_MISSING` plugin validation warning.

## [0.32.0] — 2026-12-13

### Added

- **OCIF v0.7 interchange & lossless Excalidraw `customData`/kit parity (`lib/ocif.mjs`, `lib/tg.mjs`, `lib/tg.d.ts`):** Added `'ocif'` to `FORMATS` (`toOcif`/`fromOcif` for OCIF v0.7 import/export) and preserved `kit`, `detail`, `refs`, `meta`, and non-representable style properties in Excalidraw `customData.toucan` while keeping live Excalidraw style/proposal edits authoritative.
- **Paper-style HTML paste & DOM snapshot import (`lib/html-import.mjs`, `routines/import-html.js`):** Linear-time, quote-aware HTML snippet and DOM snapshot importer converting semantic containers and UI elements into editable Toucan Graph groups/nodes while stripping dangerous tags/attributes/URLs and enforcing byte/node/cycle bounds.
- **FigJam-style voting dots & quick review timer (`lib/review-rituals.mjs`, `app/ReviewRituals.tsx`):** Prototype-safe per-actor (`human` / `@agent`) voting/reaction stamps with bounded vote caps, tallying/leaderboard, and a deterministic quick review timer (`2m`/`5m`/`10m`/`15m`).
- **Cloudflare Durable Objects / SQLite sync evaluation & `SyncRoomAdapter` seam (`docs/reports/cloudflare-do-sync-evaluation.md`, `server/sync-adapter.mjs`):** Engineering decision record recommending local-first default while defining a clean pluggable `SyncRoomAdapter` contract + `createLocalFileSyncAdapter` reference implementation.

## [0.31.0] — 2026-12-13

### Added

- **Spatial Agent Harness (`lib/spatial-context.mjs`, `GET /api/canvases/:canvas/spatial-context`, `toucan_spatial_context` MCP tool):** Compact spatial context packets pairing simplified reading-order in-viewport shapes with an 8-direction off-viewport cluster map (95% byte reduction on 128-shape boards) and optional fast SVG picture.
- **Bulk spatial layout verbs (`lib/spatial-verbs.mjs`, `toucan arrange`, `toucan.arrange()`):** First-class `align`, `distribute`, `stack`, and `pack` operations across both tldraw and Excalidraw engines (respecting plan-pinned shapes and executing in a single history step).
- **Miro Flows-style synthesis exit ramp (`lib/synthesis.mjs`, `routines/synthesize.js`):** Extracts selected sticky clusters into dry-run Daymark task/proposal plans or strictly HTML-escaped spec documents placed beside the cluster.
- **Make Real sandboxed HTML/component frames (`lib/make-real.mjs`, `app/MakeRealFrame.tsx`):** Renders generated HTML/CSS/JS inside a strict `sandbox="allow-scripts"` iframe with `default-src 'none'; base-uri 'none'; form-action 'none';` CSP, breakout/tag rejection, 256 KB payload cap, and annotation-on-top capture for next-turn iteration.

## [0.30.0] — 2026-12-13

### Added

- **Whole-App Review Matrix (`lib/review-matrix.mjs`, `toucan review matrix`, `GET/PUT /api/canvases/:canvas/review/matrix`):** Build-linked multi-route × multi-viewport (390px / 1440px) capture manifests with strict URL/traversal/cardinality validation, build-to-build revision diffing, and keyed Toucan Graph board generation referencing authenticated review revisions without duplicating image bytes.
- **Decode-style spatial browsing & Copycat handoff cards (`lib/spatial-browse.mjs`, `app/Review.tsx`):** Added Overview / Compare / Open review modes, non-overlapping open-destination-beside-view placement with keyed flow arrows, and strictly validated Copycat / live-app / source handoff actions.
- **Opt-in live interactive preview frame (`lib/live-preview.mjs`, `app/LivePreview.tsx`):** Single-active-frame sandboxed iframe for cooperating local dev origins (`390px` Mobile / `1440px` Desktop) with strict local-origin/no-credentials/no-self-framing validation and `CSP frame-ancestors` / `X-Frame-Options` fallback detection.

## [0.29.0] — 2026-12-13

### Added

- **Warm headless Chromium pool & SVG-first MCP picture fast path:** Reusable warm Chromium browser/page pool in `server/headless.mjs` (avoiding cold launches across canvases, with crash recovery, idle eviction, and `/api/health` pool stats) plus a zero-browser server-side SVG fast path & LRU picture cache (`server/picture-svg.mjs`, **1.9–3.7 ms** cold/cached) wired into `/api/canvases/:canvas/picture` and `toucan_canvas_picture` / `toucan_screenshot`.
- **Off-thread ELK layout worker & subgraph LRU cache:** Offloaded Node.js ELK layout into an unref'd `worker_threads` worker (`lib/elk-worker.mjs`, keeping the main event loop responsive during large layouts) with a 128-entry deterministic content-hash LRU cache (**~94× faster** on unchanged layouts/subgraphs, `<1 ms` hits).
- **Repeatable 130+ node pan/zoom FPS benchmark (`scripts/bench-fps.mjs`):** Measures `requestAnimationFrame` frame times at 25% zoom in isolated headless Chromium (60.0 FPS steady-state pan on 136 nodes / 279 shapes).

### Fixed

- **Excalidraw arrow-binding drift on node redraws (`lib/excalidraw-bindings.mjs`):** Moving, resizing, or changing shape types of keyed nodes/frames in Excalidraw mode now cleanly rebinds and reprojects bound arrows (preserving elbowed routing, custom multi-point waypoints, sharp corners, and recentered labels) and keeps `boundElements` deduplicated.

## [0.28.0] — 2026-12-13

### Changed

- **Fast first paint & bundle splitting:** Split `elkjs`, `Streamdown`/Markdown, and `Shiki` behind lazy `import()` boundaries and decoupled `app/relay.ts` from `tldraw` kits. Reduced the shared `Details` chunk by **92%** (4.15 MB → 327 kB), tldraw first-paint JS by **46%**, and Excalidraw first-paint JS by **68%**, eliminating all Vite chunk-size warnings.
- **Zoom-level LOD & viewport culling:** Simplified `kit` shapes below `0.35` zoom (32 → 3 SVG nodes while preserving full detail during editing and SVG/PNG exports), replaced per-frame zoom subscriptions with a single threshold-crossing boolean signal, and added viewport culling + idle camera guards across `AgentPulses`, `SystemOverview`, `DetailsCard`/`PlanFields`, and `ThreadsLayer`.
- **Bounded write coalescing & delta-gated thumbnails:** Coalesced rapid canvas persistence bursts with a bounded `maxWaitMs` ceiling and SHA-256 clean/identical skip (zero redundant disk writes on unchanged sessions), and delta-gated thumbnail rendering/uploads by visual scene signature (zero redundant renders or uploads on non-visual agent loop events, plus visibility recovery).

## [0.27.0] — 2026-12-13

### Added

- Give comment threads agents of their own so multiple agents can collaborate on a single canvas (`thread-agents`), and dispatch threads to external agents via `toucan-dispatch-*` connectors (`dispatch`).
- Bind a canvas export to a repository file with `repo bind`, preview its Git diff with `repo diff`, and write it with `repo write`. `proposals accept --writeback` accepts selected proposals and writes the accepted graph to that target. Pending proposals stay on the canvas, and changed repository files are preserved for review.
- Round-trip PNG (`tEXt`) and SVG (`<metadata data-toucan-scene="1">`) scene embedding in both the CLI (`export`/`screenshot`/`import`) and browser Export menu, plus `#state=` shareable playground URLs.
- High-resolution PNG export options `--scale <n>` and `--max <px>` on `toucan export` and `toucan screenshot` (both tldraw and Excalidraw engines).
- CLI DevEx improvements: per-subcommand `--help`, actionable CLI errors, published `.d.ts` type declarations (`client.d.ts`, `tg.d.ts`, `scene-embed.d.ts`), and explicit README non-goals.
- Interactive Simulate Agent Co-Edit demo and Toucan vs. Mermaid comparison page on the documentation site.

### Changed

- Bound canvases respect explicit withdrawal of an agent profile. Providers can request a fresh eligibility check on each use.
- Config directory discovery (`lib/paths.mjs`) now respects `TOUCAN_CONFIG_DIR` and `XDG_CONFIG_HOME` before falling back to `~/.config/toucan`, preventing isolated tests and agents from overwriting a live `server.json`.
- Unified the Toucan brochure and explorer chrome onto the Admiralty OSS design system.

### Fixed

- `toucan export OUT --keys K[,K...]` no longer crashes with `TypeError: Cannot read properties of null (reading 'w')` on PNG or reports `canvas is empty` on SVG when exporting frame keys (including descendants and internal bound arrows) or shapes with non-canonical IDs.

## [0.26.0] — 2026-12-02

### Added

- Press **C** with shapes selected to open a comment on them in either canvas engine. Change or turn off the shortcut in **Appearance**.
- Agent activity offers **Show changes** to jump to recent shapes. Background edits keep the person's view in place.
  With headless mode enabled, the agent runs in a separate editor and still receives the person's page and selection.
- **Bulk close** in Threads clears finished threads or all inactive threads while protecting agent work and requests for input.

### Fixed

- Comment threads ask for attention only when the agent needs input or approval. Finished, stopped and failed turns have their own statuses.
- Descriptions and graph exports wait for new shapes to sync when an edit just finished, including from the headless editor.

## [0.25.1] — 2026-12-01

### Fixed

- **Exports of an Admiralty canvas keep its type.** Boxes, arrows, text and notes on a canvas whose palette has its own fonts now
  carry those faces into an SVG, a PNG, a rendition, a thumbnail and the chat view. Before, tldraw embedded its own default faces
  for them, so outside the tab their labels fell back to Arial (kit shapes were already right).
- **An agent drawing on an Admiralty canvas is told its rules.** The chat brief and `toucan summary` carry the canvas's palette and,
  for Admiralty, how to colour on it: categories as tinted fills, magenta only for the one hot spot, port and starboard only for the
  person and the agent. Agents had been colouring categories the default palette's way, as magenta and green outlines.

## [0.25.0] — 2026-12-01

### Added

- **Admiralty for collateral.** The Admiralty palette now draws a canvas the way Lyra Forge pages look, as the identity sets it, and the
  way an Admiralty chart is drawn: one ink, with meaning in area tints. Every label is Source Sans 3 (the handwritten style too),
  `serif` is Instrument Serif and `mono` Fragment Mono, bundled and carried in SVG exports. Navy and slate are the ink; six tints
  (shallows, mist, land buff, drying green, rose, sand) mark categories as fills, and a box in a tint keeps a navy outline; chart
  magenta is the one hot spot per figure; port red is the person (solid line), starboard green the agent (dotted), amber a fault.
  Chart hairlines, 2px corners, arrow labels on small plaques, frames as chart insets, and sticky notes as a chart's notices (buff,
  navy text). Light and dark; `white` is the inverse ink, so a navy box's white label stays readable in dark mode.
- **Set a palette for everyone from the index.** Every tldraw canvas's card has a **Palette** menu, **New canvas** has a palette field
  (it remembers the last one picked), and **Appearance** sets the canvas's palette for everyone directly, with **In this browser** for a
  personal view. `toucan new --palette` starts a canvas in one, and a copy keeps its original's.
- **Four kits for figures:** `plate` (a title block like a chart's cartouche), `station` (a part of a system: a rule in its tone, an
  index number, a title, tags; a tone for each tint), `beacon` (the one thing to notice) and `sounding` (a figure worth reading). Kit text can set `font`
  (`sans`, `serif`, `mono`, `draw`) and `caps`, a frame can have an `inset` rule, and a kit shape's fonts now go into an export with it.
- **House styles `admiralty` and `admiralty-stations`** for an engine's diagram (`toucan diagram draw --mode native --style …`), with
  status drawn as the identity draws it: live filled, earlier an outline, to come a dotted outline (dashed stays for proposals).
- `examples/admiralty-specimen.tg.json` and `examples/admiralty-diagram.json` to start from, and `docs/admiralty.md`, the guide.

## [0.24.0] — 2026-12-01

### Added

- **Diagrams laid out by an engine, edited by hand.** `toucan diagram draw SPEC` has a diagram engine (a new plugin kind,
  `toucan-diagram-NAME`) lay a spec out and draws it. With `--mode exact`, it draws the engine's own picture of each piece (tldraw),
  so the drawing looks exactly like the engine's. With `--mode native`, it draws ordinary boxes and arrows in a **house style**
  (`--style`: the built-in `house`, a file, a saved style or a `toucan-style-NAME` plugin). The spec is kept in
  `files/diagrams/NAME.json`. What a person does to the drawing goes back into it: drop a panel in another column, retitle a box,
  delete one or draw an arrow between two panels, and the engine lays the diagram out again around the change.
  `examples/toucan-diagram-open-diagram` is an engine for [open-diagram](https://open-diagram.dev). `diagram redraw`, `set`,
  `sync`, `show` and `release` manage a drawing, and `toucan_cli` runs them over MCP. `npm run test:diagram-engines` runs the whole
  loop in a browser.
- **A canvas palette everyone sees, and a Diagram palette.** `toucan meta --palette default|press|admiralty|diagram` sets how a
  tldraw canvas looks for everyone; **Appearance** can still pick another just for this browser, and offers to make it everyone's.
  **Diagram** is open-diagram's palette: charcoal ink, quiet greys, a soft yellow, hairline strokes, rounded corners and pill-shaped
  arrow labels, so ordinary shapes sit beside an engine's drawing without fighting it.
- **Better-looking ordinary shapes.** A `rounded` geo type (a rectangle with round corners); TG styles for a box's label colour
  (`label`) and placement (`align`, `valign`); and `meta.look` for what styles can't say: a bold `title` line, a bold label, corner
  `radius`, label `text` size, `stroke` width and `padding`. Shapes stay geo, arrow, text and note shapes. Box labels no longer get
  tldraw's text outline, which only blurred them on their own fill. Native diagrams use all of it: rounded panels with bold titles,
  and dark panels in charcoal with white text.
- **Kit shapes.** One new tldraw shape type, `kit`, drawn from a JSON template in the canvas palette: built-in **panel**
  (open-diagram's header band in its tone, step badge, title, subtitle and tiles) and **card** (a bold title over wrapped text that
  grows). Kit shapes take arrows, resize, export to SVG, and open a form for their fields on a double-click. `toucan kit
  list|show|use|put|remove|reload` manages them; a canvas's own kits live in `files/kits/`, shared ones in the data folder, and the
  nearest wins. A graph node with `kit: { id, tone, fields }` draws one (Excalidraw draws a box). Native diagrams can draw their
  panels as kit panels: `--style panels`, still edited by hand into the spec.
- **Bake a design into a kit.** Draw a shape from ordinary boxes and text, writing what varies as `{title}`, `{title=Orders API}`
  or `{tiles[]=a|b}`, then `toucan kit bake ID`: the drawing becomes a kit template in `files/kits/ID.json` (its frame, parts held to
  the edges nearest them and stretched where they span, colours as palette tokens) and one kit shape in its place. Agents can design
  new shapes on the canvas this way; `npm run test:kits` bakes, reuses and edits one in a browser.

### Fixed

- A shape redrawn as another type under the same key (a box that becomes a kit, a picture that becomes a box) is now drawn
  again once the page has let go of the old one, instead of breaking that shape's drawing in an open tab.
- Arrows whose box was drawn again are bound to it again, rather than left hanging where it was.

## [0.23.0] — 2026-11-26

### Added

- **Tabs know when toucan was upgraded.** A tab open across an upgrade shows **toucan was updated · Reload**, and an agent's run that fails in it says the tab is running an older page. `toucan reload` reloads a canvas's open tabs, and `toucan reload --all` every open tab, so they run the new version; `toucan update` says so when it restarts the server.

## [0.22.1] — 2026-11-26

0.22.0 was tagged but never released: its release job stopped at `npm ci`, because the lockfile had been rebuilt by a newer npm
than the workflows use. 0.22.1 is the same release with the lockfile fixed.

### Added

- **The canvas in the chat (MCP Apps).** `toucan mcp` is now an [MCP App](https://modelcontextprotocol.io/docs/extensions/apps):
  in a host that shows them, such as Claude, `toucan_open` and `toucan_draw` put a live view of the canvas in the conversation
  (`ui://toucan/canvas.html`). It redraws within a couple of seconds of any edit, by people or agents, pans and zooms, goes full
  screen where the host allows, and its **Edit in toucan** button opens the canvas, signed in, through `toucan_open`. The view
  needs no network access. It gets pictures through `toucan_canvas_picture`, a tool only the view can call, which the host
  passes to the stdio server. The server draws them quietly, so the person doesn't see an agent at work each time it looks
  (`GET /api/canvases/NAME/picture`). Clients without MCP Apps see the tools as before, answering in text.
  `npm run test:mcp-app` runs it end to end in a host built on the official MCP Apps SDK, with a person editing alongside.
  With `--record`, it records the demo on the site.

- Letterpress and Lyra Forge Admiralty palettes for tldraw with light and dark inks. The docs show a full editor capture and SVG export of an illustrated community radio field guide.

- **Renditions.** A named, published picture of part of a canvas (a frame, some shapes, or all of it), so a document can include
  it by name and tell whether it is current, instead of a folder of one-off exports nobody can trace. `toucan rendition set NAME
  [--frame KEY | --keys a,b | --all] [--format svg|png] [--alt T] [--title T]` defines one; `rendition publish NAME` draws it into
  `<data>/CANVAS.renditions/` with a manifest (what it shows, the canvas version and shapes it was drawn from, the picture's hash, when
  it was published) and lists it in the shared include catalogue (`$INCLUDES_CATALOGUE`, else `~/.config/includes/catalogue.json`) as
  `toucan:CANVAS/NAME`; `rendition list` says which are current and which are behind; `rendition remove NAME` takes one away. A
  rendition is redrawn only when someone asks, never on a save. **Export** above the canvas publishes the selection as one, and
  republishes the canvas's renditions. Archiving a canvas takes its renditions with it, and out of the catalogue.

### Layout and checks, from drawing ten architecture diagrams in Toucan and in D2

- **`flow` keeps the order you wrote.** A cycle between groups or boxes breaks on the arrow written last, so a group that feeds
  an earlier one runs backward as a loop instead of turning the picture round (ELK `MODEL_ORDER` cycle breaking, in flows with groups; a plain flow such as a small state machine keeps the default, which laid it out better).
- **`flow` packs separate pieces in a grid.** Groups or boxes with no arrows between them (six state machines) are laid out one
  by one and packed in rows in the order written, three to a row for six, instead of one 6890 px row; `columns` and `aspect`
  choose the shape. In a flow running down the page, a group is as narrow as its boxes, and no wider than its own name needs.
- **`map` gives panels room for their own arrows**: tiles with arrows between them are spaced by the longest label across and a
  label's height down. A link takes `"dash": "dashed"` without meaning "planned" (only `kind: planned` or `dash: dotted` is
  dotted and appears in the key).
- **`draw` keeps keys stable and places a drawing where it belongs.** `--prefix P` prefixes every key; on a clash only the keys
  the layout made up are renamed, not the ones you wrote; `--update` moves the new layout to where the section is now, not the
  origin; `--frame KEY --title T` wraps the drawing in a titled frame (also on `toucan_draw`).
- **Boxes and sequence columns are as wide as their longest word needs**, so `typed_no_body` no longer breaks inside an oval. A
  sequence sizes participants by their longest name, widens each gap to the label of the message across it, and makes each row
  as tall as its label or self-message note, so notes stay off the next arrow.
- **`measure({ within })` and `tidy.*({ within })` look at one frame.** A canvas of several sections is scored section by section
  (`sections`), and its `score` is their mean, instead of one score that falls to 0 as sections are added.
- **`measure()` sees more**: frame names cut off, two arrows sharing a run, a word broken inside a box, a label half under a box
  (its own end too), a frame of over ten boxes that is mostly empty. A grid's cells are no longer flagged "uneven column".

### Changed

- **The bar above the canvas, History and Routines now come from Leyline** (`@lyra-forge/leyline`, the package
  toucan, Copycat and Skein share), so all three tools look and behave the same. Nothing moves for a person. The
  Reflexes button's count is now the same amber pill as Threads. toucan's own copies of the UI primitives and the
  chat dock are gone; the build pins Leyline in `vendor/` (`node scripts/update-leyline.mjs --source PATH`).

## [0.21.0] — 2026-11-23

### Added

- **Export.** One menu above the canvas for every way out: a picture as SVG or PNG, the animated build as a GIF, a file
  another tool reads (Mermaid, JSON Canvas, Excalidraw, DOT, toucan graph), and what the diagram says, copied as words. It
  replaces the Animate button, which is now a section of it. From the CLI, `toucan export OUT` writes any of them, choosing
  the kind by the ending of `OUT`.
- **SVG.** A canvas, or some of its shapes with `--keys`, as an SVG on both engines: sharp at any size, with its fonts inside
  it. The SVG carries the canvas's title and a description of the diagram as its `<title>` and `<desc>`, so a screen reader,
  a search, or an agent reading the file knows what the picture shows. `toucan.svg()` in the editor.
- **A diagram in words.** `toucan describe` (and `graph --format text`, and `toucan_describe` over MCP) says what a diagram
  says: each frame and what it holds, the state of each part, and every arrow with its label. It reads the server's copy, so
  it needs no tab. Use it to check a diagram against what was asked without looking at a picture.

### Changed

- In a systems map, the gap between columns grows to fit the longest label on an arrow across it, so a label no longer
  wraps in the middle of a word.

### Fixed

- The first command on a canvas just made from a template, run before anyone had opened it, could see an empty canvas: the
  page that draws the template was still drawing it. A check then scored it 100 with nothing wrong. Commands now wait for the
  template to be drawn.

### Credits

- `describe`, and putting those words inside the picture, follow `describe()` and the SVG `<desc>` in
  [open-diagram](https://github.com/lukendeasy/open-diagram) by [Luke Deasy](https://github.com/lukendeasy) (MIT). No code of
  open-diagram is used.

## [0.20.0] — 2026-11-23

### Added

- **Systems maps.** A new kind of diagram, `map`, for many named parts in a few systems: columns of panels, each a frame with
  its tiles packed in a grid, so twenty parts fit where a flow chart held six. A tile or a panel can have a state (live, being
  built, in trial, planned, retiring), shown by colour, line and word and kept in `meta.status`. The key at the top lists only the
  states the picture uses. A panel takes a step number, a line under its name and a footer such as an owner. An arrow past a
  column, or back against the reading direction, travels in a lane above or below the picture; arrows on one side of a panel
  spread along it in the order of where they go; and arrows across one gap turn at different places, in the order that crosses
  least. `toucan templates show systems-map` shows the form, and it draws on both engines.
- **A check that says what to do.** `routine run check-diagram` now returns `fixes`: for each kind of finding, what to run or
  change to clear it, so an agent can act on a finding without looking at the picture. `toucan.fixes` has the whole table.
- **States from Mermaid.** On import, a class named like a state (`a:::planned`, or `class a,b building`) gives the box that
  state. Front matter at the top of a Mermaid file is read past, not reported as a warning.

### Changed

- **A panel is in an arrow's way.** A map's panels are frames marked `meta.panel`. An arrow with no end in one goes round it:
  the check reports `arrow runs through a panel`, and drawing, importing and `tidy-arrows` route round it, as they do round a box.
  Other frames (lanes, sections) are as before: an arrow may cross them.

### Fixed

- On Excalidraw, an arrow that ends on a frame is drawn. It was left out when a canvas was made from a graph.

### Credits

- The systems map and the check's fixes follow [open-diagram](https://github.com/lukendeasy/open-diagram) by
  [Luke Deasy](https://github.com/lukendeasy) (MIT): panels of tiles in columns, a state shown by word as well as colour, a key
  made from what the picture uses, lanes round the outside, arrows spread along a side, and layout problems that each say how to
  clear them. toucan's implementation is its own, on its own engines; no code of open-diagram is used. Thanks to him for
  publishing the examples as well as the library: drawing them here is what showed the gap.

## [0.19.0] — 2026-11-20

### Changed

- **The agent guide is split by topic.** `AGENTS.md` is now a short guide to everyday canvas work, with a map of five topic
  guides under `docs/agents/`: `cli`, `editing`, `collaboration`, `plans` and `extensions`. `toucan guide TOPIC` prints one,
  `toucan guide index` the short guide, and `toucan guide` all of them, as before. Over MCP, `toucan_guide` takes the topic.
  The chat and comment-thread agents start from the short guide and read a topic when they need it. The topic guides
  ship with the install.

## [0.18.0] — 2026-11-20

### Added

- **Agents notice people.** While an agent works, people go on editing, selecting and commenting, and now the agent hears
  about it. The server keeps a feed per canvas of the shapes people added, changed or removed, what they selected and the
  comments they left. Each run's own report of what it touched separates an agent's edits from a person's. A terminal or
  MCP agent gets what's new since its last command with the next command's answer, as a `<canvas_activity>` block on
  stderr. The chat panel's agent and comment-thread agents hear it between their commands, added to the turn in progress,
  and the panel says so. A message sent mid-turn now carries what is selected at that moment, and a new turn starts with
  what changed since the last one. Agents hear each other's edits too, but not their own. `TOUCAN_ACTIVITY=off` turns it
  off for a terminal agent. Thanks to [Daniel Bachhuber](https://github.com/danielbachhuber), who asked for toucan to work full duplex.

### Fixed

- Load each deployment’s tldraw licence at server startup. The live editor, history and hidden preview use the same key, and release builds contain no deployment key.

## [0.17.0] — 2026-11-20

### Added

- **Screenshot review.** Publish screenshot revisions to a canvas from the CLI or an adapter. Open **Review** in either canvas editor to compare revisions, pin feedback, and see replies linked to updated screenshots. Feedback stays on the exact revision and waits in the producer's inbox until answered or closed. The versioned HTTP protocol supports stable mutation keys and rejects stale revision writes. Inspired by [Kris Puckett's Rounds](https://github.com/krispuckett/rounds).

## [0.16.0] — 2026-11-18

### Added

- **Reflexes: what a canvas does by itself.** A canvas can answer some of what happens to it the moment it happens, without
  calling the agent: a box whose text outgrew it is fitted, a frame that cuts off what's in it grows, an arrow through a box goes
  round it. Each canvas has one tree of reflexes, empty at first, switched on from the **Reflexes** menu or `toucan reflexes`. A
  reflex answers a situation when it begins and once: what was already the case when it was switched on is left alone, each fix
  is one undo step labelled in the history, nothing runs while someone is dragging or typing or an agent is at work, and a fix a
  person undoes stays undone (twice, and the reflex pauses itself and says so). Nodes under a node answer first; among nodes at
  one place, the earlier answers first; a fix that doesn't settle its situation falls to what comes after it.
- **Asks, and teaching the canvas.** What no reflex can settle becomes an ask: in the Reflexes menu, in the chat agent's brief
  and, if a person allows it (`reflexes wake on`), in a comment thread whose agent takes it up. The agent can answer by teaching
  the canvas a reflex (`reflexes add NAME --when CODE --routine R --answers N`), so the next time the canvas answers by itself. What
  an agent teaches arrives watching: it counts what it would have done, and acts only once a person switches it on. `reflexes
  suggest` names reflexes worth having from work, such as a routine run by hand again and again on the canvas.
- **Try a reflex on a copy.** `reflexes try NAME --stage CODE` brings the situation about on a hidden copy of the canvas, lets the
  reflex answer, and says whether the situation was over afterwards. The canvas itself never changes (tldraw; on Excalidraw it
  judges the canvas as it is).
- **Starters**: text-fits, frames-hold and arrows-clear under diagram-faults, and new-notes (tldraw), which asks the agent about a
  sticky note as soon as it is pinned.

### Changed

- **Fit text and Fit frames take `on`**: given keys, they fit only those boxes, or only the frames those shapes are in, and Fit
  frames then moves nothing clear. With no arguments they work on the whole canvas as before.

### Credits

- Reflexes follow Sihan Xu's essay [How to Control an Agent with a Growing Behavior Tree](https://sihanxu.me/harnesstree/): a
  tree that is always judged handles what happens to an agent, the model handles what it sets out to do, and what the model
  works out once becomes a node, so "the bigger the tree, the quieter the model". The rules for how the tree decides (a node's own
  nodes first, the earlier before the later, a failure falling to what comes after, telling only what nothing answers) follow the
  reactive layer of [The Harness](https://github.com/EvolvingLMMs-Lab/the-harness) by LMMs-Lab (MIT). toucan's version is written
  from those ideas; no code of The Harness is used. Thanks to its authors, and to Wenhao Chai and Weiyang Jin, whom the essay
  thanks for the discussions behind it.

## [0.15.1] — 2026-11-13

### Fixed

- **Plugins are found again when the server runs sandboxed.** A server started by a service manager that gives it its own view
  of users (a systemd user unit with `PrivateTmp`, a rootless container) sees root's folders, `/home` among them, as belonging to
  "nobody", and 0.15.0's plugin trust rule took that for another user and refused every plugin, including profile sources that
  0.14 had found. Where root can't be seen, nobody's folders now count as root's. `toucan plugins` showed the refusal and
  `TOUCAN_PLUGIN_PATH` worked round it.

## [0.15.0] — 2026-11-13

### Added

- **Plans: a canvas over a system of record.** A canvas can bind to a project kept somewhere else and show it as views that stay
  in step both ways: a kanban **board** (columns by any option field, optional swimlanes), a **gantt** with a real date axis, bars
  exactly as long as start to end (a title that doesn't fit stands beside its bar), a today marker, milestones as diamonds, an
  Unscheduled strip, optional lanes (headed by a summary bar when grouped by a parent) and dependency arrows, a **timeline**, a
  dependency **graph**, and a **table**. Upstream changes redraw the views; a person's edits are written back as field changes (a card into
  another column sets the grouped field, a bar moved or stretched sets its dates in whole days, text sets the title, a box drawn
  in a column makes an item). A write quotes the version the card showed; on a conflict or a refusal the canvas goes back to what
  upstream says and a notice says so. Only shapes carrying `meta.plan` are ever touched: what people draw around or inside a view
  is left alone, and moved out, not removed, when the frame it was in goes. Nothing is read from where a shape is on the page (a
  column is the frame a card is in, dates are read against the view's own axis), so moving, resizing or nesting a view, restoring a
  version, or running a routine is never an edit; routines, `import --move`, `draw --update` and `toucan.layout()` leave plan views as
  they are. What someone is dragging or typing in is left alone until they let go, and everything else syncs meanwhile.
  Several cards moved at once end in the order they were dropped in; a rotated shape is stood up again; a duplicated view is the
  person's own ordinary copy; only a card-sized rectangle a person draws in a column becomes an item. Views are placed clear of
  each other and move down out of the way of one that grows. `plan` reports `drawn` apart from `state`, so data that is current
  while the drawing waits for a page reads as that.
  `toucan plan bind SOURCE REF`, `plan sync`, `plan unbind`, and `toucan new NAME --plan SOURCE REF --views board,gantt`.
- **Views are specs.** Agents compose and reshape views with `plan view add|set|put|rm` from a typed catalog (`plan catalog`):
  `groupBy`, `lanes`, `filter`, `sort`, `fields`, `rollup` (count, percent done, the sum of a number field, in column and lane
  headers), gantt `scale`, `from`, `to` and `dependencies`. Fields are whatever the plan declares, including a system's own. A spec
  that doesn't fit is refused with what would. `plan items`, `plan set ITEM field=value` and `plan add --title T` change the work
  itself through the same write as a person's gesture.
- **Plan sources.** A built-in `file` source (a plan as one JSON file in the canvas's files or its project; edits rewrite it), and
  `toucan-source-NAME` plugins speaking a four-verb protocol (`list`, `read`, `changes`, `write`), documented in full in Extending.
  `examples/website-relaunch.plan.json` is a plan to try and `examples/toucan-source-example.mjs` a source to copy. `toucan sources`.
- **One plugin mechanism.** Agent profile sources and plan sources are found, trusted, run and listed by the same code
  (`server/plugins.mjs`), so a new kind of plugin is a registry entry. `toucan plugins` (and `/api/plugins`) lists every plugin by
  kind with its path and what it says of itself (an optional `describe` verb), and, for one found on PATH but refused, why: its
  folder is writable by others, it's inside the data directory, it isn't executable. Existing `toucan-profiles-NAME` sources work unchanged.
  The trust rule: a plugin's folder and file must be yours or root's and not writable by anyone else (your own private group is
  fine), with nothing above them world-writable or someone else's; plugins installed with `npm i -g` work. `TOUCAN_PLUGIN_PATH`
  (or `toucan start --plugin-path`) names folders you vouch for, such as a Homebrew prefix. Every refusal says why and what to do.
  A plugin that runs past its time limit is killed with everything it started.
- A plan control in the app bar (state, Sync now, views, group-by, add and remove), and the Details card of a plan's card shows
  the item's fields, with stage, owner and dates editable there.

### Fixed

- Excalidraw: an edit made in one tab (an import, a routine) took the text off boxes in every other tab that had the canvas open,
  because each update's bindings were repaired without the unchanged labels it didn't carry.

- `import --move` (and applyGraph with `move`) put a frame nested in another frame at its page position counted from the parent's
  corner, so it landed offset by wherever the parent was. A nested frame now goes where the graph says (tldraw).

## [0.14.0] — 2026-11-12

### Added

- **Animated builds.** **Animate** above the canvas, or `toucan animate [OUT.gif]`, makes a GIF of the diagram building up: from where it starts, box by box in the order the arrows go, a fork's branches (yes and no) arriving together, each with the arrows that join it to what's already there, then the whole diagram held. Slow, normal or fast (`--step`, `--hold`, `--max`), on both engines, and nothing on the canvas changes.
- TG arrows carry `elbowMid` (where an elbow's middle run sits across the gap, 0..1), read and written on both engines.
  Excalidraw canvases made from a graph draw elbows and curves as routed, rather than straight lines.
- `scene.setArrow` takes `labelAt` on tldraw, and `toucan.tidy.clearLabels()` moves labels other arrows run through.

### Fixed

- **Arrows go round boxes instead of through them.** An elbow only goes round the outside of its own two ends, so an arrow
  that would run through a box now takes a route the engine can draw that clears it: out of other sides, with its middle run
  (`elbowMid`) moved across the gap, or a gentle curve. One routine (`lib/route.mjs`) chooses, judged on the arrow as each
  engine draws it, and it's used by `draw` and `add`, by an import onto a blank canvas, by applyGraph for the arrows it draws,
  by Clean up (Tidy arrows keeps its own search), and before an Excalidraw canvas is made from a template on the server.
- **A loop back against the flow goes round, not up the middle.** In a `draw` flow drawn in elbows, an arrow that closes a
  loop leaves and arrives on the right (running down; the bottom, running across), and ELK puts its ends at the edge of what it
  passes, so the elbow round them clears the rest. The example from the bug report went from 32 to 87.
- Running down the page, a labelled arrow no longer gets a layer of its own (which stretched a chart until its text couldn't
  be read whole); a gap where a labelled arrow turns gets room for its label instead, and a label another arrow runs through
  slides along its own arrow, or its middle run moves, to where it reads clear (tldraw).
- Elbows in a `draw` flow leave and arrive along the flow even when they go well across, and only a fork with two or more
  labelled branches (yes / no) sends them out of its sides.
- Even out the gaps no longer evens a row or column by pushing a box onto one in the next column or row.

## [0.13.0] — 2026-11-11

### Added

- **Routines by kind.** Every routine says what it's for (tidy, arrows, layout, style, content, check) and when to use it. The Routines menu groups them, with a search box, `routine list` groups them for agents (`--kind` to narrow), the chat agent gets the list at the start of each conversation, and MCP clients get `toucan_routines` and `toucan_run_routine`.
- **Learning routines from work.** Every agent run that changes a canvas goes into a work log in the data folder. `toucan routine suggest` finds code agents keep writing by hand, grouped by what it does, and says when a routine already does it. The Routines menu shows the same suggestions under "From your work", where **Bank it** asks the chat agent to bank one. `routine learn --codex` brings in the chat agent's past sessions, and `routine stats` says which routines are used, by whom, and how often they fail.
- **Templates you add, not only start from.** A canvas has diagrams rather than being one. Every template is now a **block** in a group (processes, structures, systems, time, work, decisions), and `toucan add ID`, or **Add** above the canvas, puts one beside what's there on either engine, never over it. Eleven new blocks: retro, pros and cons, SIPOC, SWOT, stakeholder map, Eisenhower matrix, empathy map, OKR tree, five whys, story map and decision log. Six **starters** make a whole canvas on one subject out of several blocks under headings: system design, incident review, product strategy, project kickoff, research plan and team retro.
- New routines, from what agents actually did by hand: **Arrows to links** (long arrows become two-way see-also links), **Fit text** (boxes as tall as their text), **Clear arrow labels** (labels slide off boxes), **Frame these**, **Stack frames**, and **Open out details** (the reverse of Air out). All but Clear arrow labels run on both engines: Excalidraw always puts an arrow's label at its middle.
- Every shipped routine runs on Excalidraw canvases too, and the Routines menu offers them there: Clean up, Lay it out
  again, Line things up, Even out the gaps, Match box sizes, Fix overlaps, Fit frames, Neat arrows, Tidy arrows, Colour by
  frame, Air out and Check this diagram. `toucan.measure()` and `toucan.tidy` exist on both engines and behave the same,
  because they read and change the canvas through one engine-neutral scene (`toucan.scene`, app/scene.js). On Excalidraw
  a run lands in one `updateScene`, so one undo reverses it; a box that moves takes its label along, and the arrows bound
  to it are drawn again.
- Lay it out again takes `within` (one frame's contents, inside that frame), `direction`, `spacing` and `layerSpacing`,
  and keeps arrows someone curved or routed by hand.
- The diagram eval (`scripts/eval-diagrams.mjs`) knocks the same fixtures about on Excalidraw, runs every routine there,
  and checks what each claims, that nothing is lost, that arrows stay bound and labels stay in their boxes, and that a
  run is one `updateScene` that one undo reverses. It scores the templates as Excalidraw draws them, too, and takes
  `--engine tldraw|excalidraw`.

### Changed

- Clean up never leaves a diagram scoring lower than it found it: if tidying would, it changes nothing and says so.
- Check this diagram doesn't report "text too small to read with the whole diagram in view", or take points for it, on a
  canvas of more than 25 boxes or three or more frames, which is read by zooming in. It's still measured (`textAtFit`).
- Fix overlaps also keeps frames clear of the boxes on the page beside them, and Even out the gaps runs until nothing
  moves, so a second run changes nothing.

### Fixed

- A run whose tab goes away before it finishes fails at once, with the likely reason, instead of hanging until "exec timed out". tldraw reloads the editor when it refuses a shape (a geo or colour it doesn't have), so a `draw` with `"shape": "cylinder"` used to hang.
- Styles tldraw doesn't have no longer reach it: `draw` refuses them before drawing, naming the box and listing what's allowed; `toucan.node` and `toucan.edge` throw the same; `applyGraph` and `import` use the default instead and list what they changed in `styleFallbacks`.
- Check this diagram finds arrow labels that sit on each other, or that another arrow runs through (elbow arrows sharing a run put them there), and counts them in the score.
- Arrows from a labelled fork (yes / no) leave the box by the side they head to, so each label sits on its own line, in a Mermaid or JSON import and after Neat arrows or Clean up. An imported arrow back against the flow goes round the outside rather than through the boxes between. A Mermaid flowchart with a decision and a loop now scores 95 as imported, up from 84.
- On Excalidraw, an arrow drawn touching its boxes (as `applyGraph` and Excalidraw draw them) counts as aimed at their middles, so tidying re-aims it when a box moves, rather than pinning it to the side it first left from.
- `toucan.node(key, {h})` on an existing box sets its height outright, rather than leaving tldraw's growth for long text on top of it; and `parent` now moves an existing box into that frame.
- `applyGraph` on Excalidraw accepts a graph without `groups`, `nodes` or `edges` (it threw "Cannot read properties of
  undefined"), and draws an arrow to an existing shape the graph doesn't list, as tldraw does, reporting arrows whose
  end is nowhere in `skippedEdges`.

## [0.12.2] — 2026-11-07

### Fixed

- The one-line install, and `toucan update`, work with npm 12. npm 12 refuses to install a package from a URL by
  default (`allow-remote=none`), so `install.sh` stopped with `EALLOWREMOTE`. Both now download the release first and
  install the local file, which every npm version accepts. `npm run test:install` serves the tarball over HTTP, so CI
  runs the same download path people do, and it reads npm 12's new `npm pack --json` shape.

## [0.12.1] — 2026-11-07

### Added

- **Features** on the docs site: everything toucan does in one list, grouped, with where to find each one in the app
  or as a command and the release it arrived in. The source is `website/work/features.json`, which other tools can
  read; `scripts/build-features.mjs` renders it, and `npm run docs` runs both.

### Changed

- The docs site builds with artoo 0.9.3 (Markdown tables, video figures, page front matter).

### Fixed

- Importing a group whose members are already on the canvas (Mermaid `subgraph lane … end` around an existing box,
  which is how an agent "gives a box its own lane") no longer creates a zero-width frame. tldraw rejects one, the
  import timed out, and in an open tab the canvas crashed to "Something went wrong". The group now wraps its members
  where they are, an empty one gets a default size, and `frame()` and `layout(within)` never write a zero size.

## [0.12.0] — 2026-11-06

Work with your own agent on a canvas.

### Added

- **Profiles: work with a named agent on a canvas.** Bind a canvas to an agent profile (`toucan meta --profile SOURCE/ID`, or the picker in the chat header). Its chat and comment threads then become that agent: its briefing and starting context are loaded, its skills are listed, people see its name on the canvas, and the folders it shares appear in References as `agent/…`. Switching starts a new conversation and keeps each agent's earlier one.
- `toucan profiles add ID --workdir DIR` makes a profile from an agent's folder, starting from its `AGENTS.md` or `CLAUDE.md`: no registry needed.
- Profiles come from `<data>/_profiles/ID.json`, or from any `toucan-profiles-NAME` program on PATH answering `list` and `get ID`, so a registry of agents plugs in without toucan knowing about it. What a profile reads and shares must be inside the agent's own folder and not hidden, and a profile grants no writing: the agent writes in the canvas's files folder like any chat agent. Sources are only found in PATH folders an agent can't write to. `toucan profiles` lists them, and `toucan profile` shows what a canvas's agent reads.

## [0.11.0] — 2026-11-06

Reach toucan at a name of your own.

### Added

- `TOUCAN_PUBLIC_URL` (`--public-url`): the address people reach the server at, such as a name behind a reverse proxy. Links, `toucan open` and `toucan url` use it, so signing in happens at the address people browse.
- `TOUCAN_HOSTS` (`--allow-host`): more names the server answers to. `.example.com` covers every name under it.
- The sign-in page takes a pasted sign-in link or token, checks it with the server, and keeps it for that address. You can now sign in from a browser `toucan open` can't reach.

### Changed

- The server answers only to IP addresses, `localhost`, its own machine's names, its public URL and `TOUCAN_HOSTS`. Any other `Host` header gets a 421 saying which setting lets it in. This closes DNS rebinding for a server bound to every interface. `TOUCAN_HOSTS=*` turns the check off.

## [0.10.0] — 2026-11-06

Read what's behind a diagram without leaving it.

### Added

- **References.** A panel beside the canvas for reading reference material without leaving: the canvas's own files, the project's, and pages on the web. Markdown renders with its relative links and images working, alongside PDFs, images, tables, code and text. Web pages are fetched by the server and shown without running their scripts. Hidden files, build folders and anything outside the canvas's files and its project can't be read, and pages on this machine or a private network aren't fetched (`TOUCAN_FETCH_PRIVATE=1` allows them).
- `toucan show REF|PATH|URL` opens something for everyone looking at the canvas, and `toucan references` lists what can be shown. Agents are told to show what they write. Over MCP it's `toucan_show`.
- A box's `meta.refs` lists what's behind it in its details card, and web addresses in its details open in the panel. A link pasted onto the canvas opens beside it too.
- `npm run test:references`, an end-to-end check of the panel on both engines.
- A callout for agents at the top of the README and the docs, and `llms.txt`: what toucan is for, and how an agent installs and starts it.

## [0.9.0] — 2026-11-06

See who's working on a canvas, and what they're about to do.

### Added

- **Agent at work.** While an agent is busy on a canvas (a CLI call running, a chat or thread turn in progress, or a few seconds after its last call), every open tab shows a status pill with its name and what it is doing, a soft ring round the canvas, and the agent's cursor on the shape it last changed or pointed at. Both engines.
- `toucan say TEXT [--at KEY,KEY]`: the agent says what it is about to do, in the pill and on its cursor; `--at` moves its cursor to those shapes and glows them. `say()` in `toucan/client`.
- `--agent NAME` / `TOUCAN_AGENT` names the agent on the canvas, and the glow's tag carries the name. The chat panel's agent is "Codex".
- `npm run test:presence`, an end-to-end check of the above on both engines.

### Fixed

- `toucan guide` no longer opens with a line about the chat panel that, rewritten for the terminal, made no sense.

## [0.8.0] — 2026-11-04

### Added

- **One-line install.** `curl … install.sh | sh` installs a prebuilt release (about 65 MB, no build), starts the server, connects your agents and opens a first canvas. Each release carries `toucan.tgz` and `install.sh`, and `toucan update` moves to the latest.
- **`toucan setup`, `doctor`, `open`, `start`, `stop`, `restart`, `status`, `guide` and `--version`.** `setup` asks nothing, so an agent can run it. `doctor` says what's wrong and what to do about it.
- **The server looks after itself.** A command that needs a server starts one in the background. One you run yourself (systemd, `npm start`) stays in charge: commands won't start a rival and `toucan stop` won't stop it, unless `toucan start --take-over` hands it over.
- **A canvas per project: `toucan init`.** It finds or makes the canvas for the repository you're in, and commands run anywhere inside it use that canvas without `--canvas`. Nothing is added to the repository.
- **`toucan agents`** connects Claude Code, Codex, Gemini CLI, pi, Cursor, opencode and Claude Desktop, and undoes it. Each gets the skill, or MCP where a skill can't work.
- **`toucan mcp`**: an MCP server for agents that can't run the CLI, including Codex in its default sandbox. It speaks the stateless 2026-07-28 protocol and the earlier handshake.
- A **welcome canvas** on first setup, which shows what to try.
- `TOUCAN_TOKEN`, with `TOUCAN_URL`, for a server on another machine or outside a container.
- The docs show how toucan works: **See it work**, screenshots of real runs and real agent turns, and **Explore**, real canvases you can click through with no server. `scripts/build-docs.mjs` makes them.

### Changed

- **Canvases live in your data directory** (`~/.local/share/toucan/canvases` on Linux, `~/Library/Application Support/toucan/canvases` on macOS), not in the checkout, so upgrades leave them alone. A checkout that already holds canvases keeps using them.
- **Headless mode is on for a server toucan starts**, and uses the Chrome, Chromium, Edge or Brave already on the machine rather than requiring a download. A server you run yourself still opts in.
- `tldraw` and `@tldraw/sync-core` are pinned to one version, since a release ships the built app and the server separately. What only the app's build needs moved to `devDependencies`.

### Fixed

- Stopping a server saves what's still in memory, rather than losing edits from the last second.
- Two commands starting a server at once always end up sharing one token, and a port already in use gets a plain message rather than a stack trace.
- `toucan draw` accepts common spellings of a flow (`key`, `label`, `source`, `target`), and says what's wrong with one it can't draw.
- `toucan screenshot` no longer writes into an install directory; outside a checkout it writes to a temporary directory and prints the path.
- A flowchart with a loop back no longer reads backward: the way in stays first.
- What an import adds lands below what it connects to, not off to the side, and the chat agent is told to connect its proposals.
- Air out uses a short opening sentence as the box's name, rather than cutting the text mid-sentence.

## [0.7.0] — 2026-11-03

Formats that air a canvas out, a roster of diagrams to start from, and a way to tell whether a diagram is any good.

### Added

- 22 templates, from `toucan templates` or **New canvas**: flowchart, swimlane, org chart, decision tree, mind map, sequence, layered architecture, service map, network, entity relationships, state machine, pipeline, roadmap, timeline, kanban, 2x2, customer journey, responsibility chart, comparison, fishbone, funnel and cycle. Each is data for a layout rule in `lib/layouts.mjs`.
- `toucan draw FILE`: describe a diagram as data, in the same form as a template, and the layout engine places it on the canvas. The chat agent is told to draw this way.
- A Mermaid import on a blank canvas now looks like a template: small type, boxes measured for their text, arrows in elbows along the sides.
- `npm run eval:agent`: sends common requests to the chat agent on blank canvases and scores what it draws. It needs a Codex sign-in and spends usage, so it isn't part of `npm test`.
- A gallery of every template in the docs, built from the eval's pictures.
- Tidying respects a timeline: a box's position and width are its dates, so clean-up won't shift them sideways, overlaps stack, and Lay it out again declines.
- Tidying routines: **Clean up**, **Lay it out again**, **Line things up**, **Even out the gaps**, **Match box sizes**, **Fix overlaps**, **Fit frames**, **Neat arrows** and **Colour by frame**. Each keeps boxes, frames and connections, never moves a sticky note, and changes nothing when run again.
- **Check this diagram**, and `toucan.measure()`: a score out of 100 and what's wrong, measured from what's drawn and naming the shapes involved.
- `npm run test:diagrams`: makes every template, scores it, knocks eight of them about and runs every routine on them. Scores can't fall below `evals/baseline.json`.
- Graph arrows can say which side they leave and arrive at (`style.anchors`), bend, label position and whether they have a head.
- Details: a box stays short, and selecting it opens a card with what's behind it (`meta.detail`), its open threads, and jumps to related boxes (`meta.see`). Both engines. A plain canvas with no details behaves as before.
- Formats: **Story map**, **Ideas map** and **System diagram**, chosen in the app bar or with `toucan meta --canvas-format` and `new --canvas-format`. A format moves nothing. It lets ← and → walk the canvas from the card, along arrows or along a frame, and tells agents how to work there.
- Zoomed out on a system diagram (tldraw), you see its frames, how many parts each holds, and how many connections run between them, and a frame opens on click. Zoom in or **Show everything** for the rest. Nothing in the document changes, and agents and exports still see every shape. Index thumbnails wait until it's zoomed back in.
- The **Air out** routine converts a dense diagram: long box text moves into the details, names get larger, and things spread a little. One undo reverses it.

### Changed

- The demo maps are rebuilt on this: short titles, quotations in the card, and cross-references as jumps instead of long arrows.

### Fixed

- The chat's brief no longer calls a canvas empty when it holds only shapes a graph can't represent, such as sketches and images. It was reading their count wrongly.
- Excalidraw labels are centred in their boxes and readable on filled ones, and an arrow's label sits on its line whichever way it runs.
- A copied canvas keeps its type size, and a duplicated box keeps its own key on both engines.

## [0.6.0] — 2026-11-03

A place for what agents write, and two books to try threads on.

### Added

- Each canvas has a folder for what agents write for it, `<data>/<name>.files/`, archived with the canvas. The chat and thread agents are told to use it, and can write there but not elsewhere in the data directory. `toucan files` shows the path and what's there.
- Two demo canvases in `examples/`: *Meditations* as a map of ideas (George Long's translation) and *The Odyssey* as a story map (Samuel Butler's). `scripts/build-maps.mjs` builds them from `examples/maps.json` and refuses to write unless every quotation is found word for word where it's cited.

### Fixed

- `toucan help` shows every command, instead of stopping partway through the list.

## [0.5.0] — 2026-11-03

Comments that are conversations: attach them to a shape or a region, work them with agents and people, and close them out.

### Added

- Threads: comment on a shape, several selected shapes, or a dragged-out region, and go back and forth until someone closes it. Pins follow what they're on, and show whose move it is. Each message goes to the thread's own agent (several threads can be worked at once, and a reply mid-run steers that agent), to the main chat (adjusting its turn in progress), or to people. Both engines, with or without a tab open. `toucan threads` does the same from the CLI, and the chat's brief lists open threads.
- `threads adopt-notes` and a button in the Threads panel bring sticky notes in as threads, keeping their replies and resolutions. The notes stay.
- Your name, under Appearance, shown on your comments.

### Changed

- On Excalidraw too, a run that adds shapes outside the view brings them into view. Neither engine moves the canvas while a thread is open.

### Fixed

- `toucan.frame` on an existing frame changes only what you pass. It used to reset the name and colour you didn't mention.

## [0.4.0] — 2026-11-03

Instructions reach the canvas much sooner.

### Added

- **Fast** and **Thorough** in the chat panel, kept per browser. Fast is the default: Codex's default model at low effort. `TOUCAN_CHAT_FAST_MODEL`, `TOUCAN_CHAT_FAST_EFFORT`, `TOUCAN_CHAT_THOROUGH_MODEL` and `TOUCAN_CHAT_THOROUGH_EFFORT` override them.
- Send a message while the agent is working: it adjusts the turn in progress rather than waiting for it to end.
- Some messages skip the agent and land at once: `/routine-name` (typing `/` lists them) and a message that is only a Mermaid flowchart.
- `toucan import -` reads a graph from stdin, and `import --label` names it in the history.

### Changed

- The chat agent gets a brief of the canvas with each message, and is told to put the edit on the canvas first and refine after, instead of reading the guide and the canvas before it starts.
- The chat starts Codex when a panel opens, not on the first message.
- On tldraw, a run that adds shapes outside the view, or starts an empty canvas, brings them into view, unless the person is mid-gesture.

### Fixed

- `toucan.node` on an existing box changes only what you pass. It used to reset the text, size, colour and fill you didn't mention, so `toucan.node('a', {color: 'blue'})` relabelled the box "a". Code relying on the reset must now pass those fields.
- `toucan.node` with no position puts a new box somewhere free, growing its frame if it needs to, rather than at 0,0 on top of whatever is there.

## [0.3.0] — 2026-11-02

Creature comforts: move through a canvas's past, keep your chores, and make the room your own.

### Added

- History: every canvas keeps versions, on both engines, with or without a tab open. One is saved after each agent run that changed something, when edits go quiet (`TOUCAN_VERSION_QUIET`, default 30s; `TOUCAN_VERSION_MAX_WAIT`, default 300s, during steady editing), when the last tab leaves, and when someone names one. The **History** panel steps through them read-only over the live canvas (← and →) and restores any of them for everyone. What was there is saved first, so a restore can be undone. Old automatic versions are thinned; named ones are kept. `toucan versions [save LABEL | show N [--format F] | restore N]` does the same from the CLI.
- Routines: chores banked once for every canvas on a server, in `<data>/_routines/`, and run from the **Routines** menu or `toucan routine run NAME`, as one undo step. Bank one by asking the chat, pasting code, or `toucan routine save`. **Tidy arrows** and **Straighten sketchy lines** ship in `routines/`.
- Theme override: system, light or dark, under **Appearance** in the app bar and on the index, per browser. tldraw's and Excalidraw's menus follow it.
- The chat panel moves: dock it left, right or along the bottom, or float it over the canvas, with the buttons in its header or by dragging the header to an edge. Drag its edge to resize. Per browser.
- `toucan exec --label TEXT` names a run in the history and on the trail.

### Changed

- Clean lettering by default. tldraw's handwritten font is drawn in Geist in this browser, without changing any shape; **Appearance → Canvas lettering → Handwritten** brings it back. New shapes get solid outlines rather than hand-drawn ones, including `toucan.node`'s default, and new Excalidraw text starts in a plain font. The **Straighten sketchy lines** routine converts what's already on a canvas.
- An app bar replaces the floating badge, so toucan's controls no longer sit on the canvas. It shows the canvas's title rather than its name.
- A tldraw canvas opens fitted to its content rather than at the page origin.
- The index sorts by most recently edited, and new-canvas details are behind a **New canvas** button.
- `examples/tidy-arrows.js` is now the routine `routines/tidy-arrows.js`, with a wider search (bigger bends, several elbow positions) that never leaves more arrows through boxes than it found. It has no button of its own. A canvas that installed the old script keeps it until `toucan script rm tidy-arrows`; `toucan.tidyArrows()` works only there.

## [0.2.0] — 2026-11-01

Collaboration channels beyond chat, and agents that can work with no tab open.

### Added

- `examples/tidy-arrows.js`, a canvas script that adds a **Tidy arrows** button (tldraw): it re-routes connected arrows (straight, curved or elbow) so fewer run through boxes or cross, without moving a box, as one undo step. Also `toucan.tidyArrows()` for agents.
- A design note, "Habits" (`website/content/habits.md`), on how toucan could notice a repeated request and offer to make it a button.
- Proposals, "dashed = proposed": `import --propose` and `proposed: true` / `toucan.propose()` add shapes dashed with a proposal flag; a bar above the canvas lets the person accept (solid) or reject (remove) the selected or all proposals, as one undo step; `toucan proposals [accept|reject]` does the same from the CLI. Both engines.
- Selection awareness: `toucan selection` (and `toucan.selection()`) shows what the person selected in their tab and, on tldraw, what other people have selected, so an agent can resolve "this". `summary` carries `selected`. The chat agent is told to check it.
- Notes: on tldraw, every sticky note is addressed to the agent. `toucan notes` lists open ones with the shapes each sits on and near; `toucan notes resolve KEY --reply TEXT` turns one green with a one-line reply. Notes are never deleted. The chat agent is told about them. Excalidraw has no sticky note, so notes are tldraw-only.
- Agent presence: shapes an exec adds or changes glow briefly, tagged "agent", in every open tab, on tldraw and Excalidraw. `toucan.pulse(keys)` does it on demand.
- Headless mode (`--headless` / `TOUCAN_HEADLESS=1`): with no browser tab on a canvas, `exec`, `summary`, `screenshot` and `import` run in a headless Chromium page the server opens itself (Playwright, via the optional `playwright-core` dependency), on both engines. People's tabs always come first; pages close when idle (`TOUCAN_HEADLESS_IDLE`) and are capped (`TOUCAN_HEADLESS_MAX`).
- The trail: edits made in a headless page are recorded in `<data>/<name>.log.jsonl`, shown by `toucan log [--since T]`, and announced in the app as "N agent edits while you were away".
- `npm run test:headless`, an end-to-end check of headless mode.

### Changed

- On tldraw, each exec is one undo step in the tab that ran it. Back-to-back execs used to merge into a single Cmd-Z.
- An Excalidraw tab accepts agent code only once its scene has loaded.
- `toucan canvases` counts only people's tabs as `open`, and reports `headless`.

## [0.1.0] — 2026-10-27

First public release.

### Added

- A browser canvas on tldraw or Excalidraw, synced live across tabs by a small Node server, with an index of canvases.
- The `toucan` CLI for agents: `summary`, `exec`, `screenshot`, `script`, `new`, `meta`, `archive`, `graph` and `import`.
- A chat panel that drives Codex on the user's own ChatGPT sign-in, with sandbox approvals in the browser.
- Canvas scripts: persistent JavaScript behaviour stored with a canvas.
- The toucan graph (TG) and converters for JSON Canvas, Mermaid, DOT (export) and `.excalidraw`; keyed upsert import with ELK layout.
- Extension commands (`toucan X` runs `toucan-X`), a Node client (`toucan/client`), deployment agent notes, and a configurable data directory.
- An agent skill and plugin manifests for Claude Code and Codex.
