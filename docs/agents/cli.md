# Command reference

## CLI

```
toucan guide [TOPIC]                                     # index, a topic, or the full guide with no arguments
toucan init [NAME] [--title T] [--template ID] [--engine E] [--open]   # find or make the canvas for the project you're in; later commands there use it
toucan open [NAME]                            # open it in the person's browser, signed in
toucan --canvas NAME summary [--within KEY]   # JSON of shapes (key, type, bounds, text, from/to)
toucan --canvas NAME exec -e 'CODE'           # run JS in the editor; `return` a JSON value
toucan --canvas NAME exec FILE.js             # same, from a file (use for anything > 1 line); --label names it in the history
toucan --canvas NAME screenshot [OUT.png]     # look at it (prints where it wrote; <=1800px)
toucan --canvas NAME animate [OUT.gif] [--step MS] [--hold MS] [--max PX]   # a GIF of the diagram building up, box by box along the arrows
toucan --canvas NAME export OUT [--format F] [--keys a,b]   # the canvas as a file, by OUT's ending: .svg .png .gif .mmd .canvas .dot .excalidraw .json .txt
toucan --canvas NAME describe                 # what the diagram says in plain words: frames, boxes, states, arrows; no tab needed
toucan --canvas NAME rendition set NAME [--keys a,b | --frame KEY | --all] [--format svg|png] [--alt T] [--title T]   # name a picture of part of the canvas, for documents to include
toucan --canvas NAME rendition publish NAME [--no-catalogue]   # draw it now, beside the canvas, and list it in the include catalogue as toucan:CANVAS/NAME
toucan --canvas NAME rendition list [--json] | remove NAME [--no-catalogue]   # each with current or behind, and its picture; never republished by itself
toucan --canvas NAME script list|put NAME FILE|rm NAME   # persistent canvas scripts
toucan canvases                               # every canvas: title, description, shapes, open tabs
toucan reload [--all]                         # make open tabs reload the page (this canvas's, or every one): after an upgrade
toucan new NAME --title T [--engine tldraw|excalidraw] [--from CANVAS|FILE] [--canvas-format F]   # make a canvas
toucan repo bind FILE [--format F] | status | diff | write | unbind   # remember and write a repository export
toucan --canvas NAME graph [--format tg|jsoncanvas|mermaid|dot|excalidraw] [OUT]   # export; no tab needed
toucan --canvas NAME import FILE|- [--format F] [--move] [--prune] [--propose] [--label T]   # keyed upsert of a graph file
toucan --canvas NAME meta --title T --description D [--canvas-format F]   # retitle / describe a canvas
toucan --canvas NAME proposals [accept|reject [KEY...]] [--writeback]   # dashed = proposed (see below)
toucan --canvas NAME selection                # what people selected: resolve "this" / "these"
toucan --canvas NAME notes [--all]            # sticky notes left for you, with what they're on/near
toucan --canvas NAME notes resolve KEY --reply TEXT   # mark one handled (green + reply)
toucan --canvas NAME log [--since 2h]           # edits agents made while nobody had it open
toucan --canvas NAME say TEXT [--at KEY,KEY]   # tell people what you're about to do; point at shapes
toucan --canvas NAME versions [save LABEL | show N [--format F] | restore N]   # the canvas's history
toucan routine list [--kind K] | show NAME | save NAME FILE [--title T] [--description D] [--engines E] [--kind K] [--when T] | rm NAME   # the routine bank, by kind
toucan routine suggest [--since 30d] | stats | learn --codex   # chores done by hand worth banking; how routines are used; past chat work
toucan --canvas NAME routine run NAME [--args JSON]   # run a banked routine: one undo step, on the history
toucan --canvas NAME reflexes [--json] | starters | asks [--all] | suggest   # what the canvas does by itself, and what it's asking about
toucan --canvas NAME reflexes add NAME --when CODE (--routine R | --do CODE | --tell) [--under NODE] [--answers ASK]   # teach it one (it starts watching)
toucan --canvas NAME reflexes try NAME [--stage CODE] | on|watch|off NAME | rm NAME | asks dismiss ID | wake on|off
toucan --canvas NAME files                     # where this canvas keeps what agents write for it
toucan --canvas NAME references                # what people can read beside the canvas: its files, its project's, links on it
toucan --canvas NAME show REF|PATH|URL           # open it for people in the References panel
toucan profiles                                   # the named agents a canvas can work with, from every source
toucan profiles add ID --workdir DIR [--context F,F]   # a profile of your own, from the agent's folder (starts from its AGENTS.md)
toucan --canvas NAME meta --profile SOURCE/ID|none   # work on the canvas with one: its knowledge, briefing and skills
toucan --canvas NAME profile                     # the agent the canvas works with: what it reads at the start, and its skills
toucan plugins                                    # every plugin on PATH by kind (agent profiles, plan sources, diagram engines, house styles), and any refused, with why
toucan --canvas NAME kit [list] | show ID | use ID [--key K] [--tone T] [--set NAME=VALUE ...] | put ID FILE|- [--shared]   # kit shapes
toucan --canvas NAME kit bake ID [--keys a,b] [--keep]   # shapes drawn with {field} text, made into a kit
toucan --canvas NAME meta --palette diagram       # the palette everyone sees: default, press, admiralty or diagram
toucan --canvas NAME diagram draw FILE|- [--mode exact|native] [--style S]   # a spec laid out by a diagram engine; gestures edit the spec
toucan --canvas NAME diagram [list] | show NAME | redraw NAME | set NAME [...] | sync NAME | release NAME
toucan sources                                    # where plans come from: the file source and toucan-source-* plugins, with what each lists
toucan --canvas NAME plan [bind SOURCE REF [--views board,gantt] | unbind | sync | dismiss]   # the plan a canvas shows views of
toucan --canvas NAME plan catalog | views | view add KIND [options] | view set ID [options] | view put FILE|- | view rm ID [--keep]
toucan --canvas NAME plan items [--json] | set ITEM field=value... | add --title T [field=value...]   # the work itself, written upstream
toucan templates                                  # blocks and starters; `new NAME --template ID` makes a canvas from one
toucan --canvas NAME add ID                       # add a block or starter beside what's on the canvas
toucan templates show ID                          # a template's description, to copy the form of
toucan --canvas NAME draw FILE|- [--update] [--move] [--prefix P] [--frame KEY] [--title T] [--label T]   # lay out a diagram described as data onto a canvas
toucan --canvas NAME threads [--all] | show N | new TEXT --on KEY,KEY | --region X,Y,W,H [--ask] [--for SOURCE/ID | --to CONNECTOR:TARGET] | reply N TEXT [--ask] | ask N [--chat] | stop N | agent N SOURCE/ID|none | dispatch N CONNECTOR TARGET [--ask] | close N [--reply T] | reopen N | adopt-notes [--no-start]   # comment threads
```

There can be many canvases, each on one engine (tldraw or Excalidraw); name one with `--canvas` or `TOUCAN_CANVAS`, or be inside a project
that `init` has linked to one. From a terminal agent, start with `toucan init --open` and tell the person what you're drawing. `init` adds
nothing to the repository; to keep a diagram there, write it out with `graph`. The server starts itself when a command needs it. In the chat
panel, work on the canvas the chat belongs to unless the user names another. Never archive a canvas unless asked.

After toucan is upgraded, a tab that was open keeps running the old page: it shows **toucan was updated · Reload**, and code an agent runs
in it may fail (the error says so). `toucan reload --all` reloads every open tab at once; the canvas is saved, so nothing is lost.

Any other command `X` runs an extension, `toucan-X`, from PATH. Programs named `toucan-profiles-NAME` (agent profiles) and
`toucan-source-NAME` (plan sources) are plugins the server runs: `toucan plugins` lists them. A deployment can add its own agent
notes as `AGENTS.md` in its data directory; the chat agent is told where they are.

`versions` and the routine bank work against the server alone; `routine run` needs a tab like `exec`.

Screenshot review is available through `toucan --canvas NAME review`. Use `review post` to publish an
image, `review inbox PRODUCER` for feedback on that producer's revisions, and `review reply` to answer a note.
Run `toucan help` for arguments. The [review protocol](https://lavallee.github.io/toucan/extending.html#screenshot-review) also supports external adapters.

## Over MCP

`toucan mcp` gives the same commands as `toucan_*` tools, for agents that can't run the CLI. With no `canvas` argument, a tool
uses the project's canvas (`toucan_project_canvas` makes one). In a host that shows MCP Apps, such as Claude, `toucan_open` and
`toucan_draw` also put a live view of the canvas in the conversation. The view keeps up with every edit, so call `toucan_open`
once at the start rather than taking screenshots to show the person progress. Their edits still reach you as
`<canvas_activity>` after your next tool's result. `toucan_canvas_picture` is the view's own tool, and you won't be offered it.

## Headless mode

A server started by toucan has this on; one a person runs themselves has it only if started with `--headless`. Then `exec`, `summary`, `screenshot` and `import` still work
when nobody has the canvas open: the server opens it in headless Chromium, using the browser already on the machine (the first call takes a
second or two), and closes it when idle. The same editor runs background commands while a person has the canvas open.
The agent still receives the person's page and selected shapes through `toucan.summary()` and `toucan.selection()`.
`toucan canvases` shows
`open` (people's tabs) and `headless` (whether the server's page is up). Without headless mode, those
commands fail with "no browser tab has canvas … open"; open it with `toucan open NAME`, or ask the person to open the link from
`toucan url --canvas NAME`.

Headless edits made while the canvas is unattended go on its trail, and the next person to
open the canvas is told how many there were. Make them easy to read: one purpose per exec, keyed
shapes, and an `import` of a named Mermaid file rather than an opaque blob of code.

## Repository writeback

Run these in a Git project linked with `toucan init` (or name its canvas with `--canvas`). The binding is local to this checkout, canvas and server, in the Toucan configuration directory.

```sh
toucan repo bind docs/architecture.mmd
toucan repo diff
toucan repo write
# Or accept selected proposals and write the resulting accepted graph in one command:
toucan proposals accept review --writeback
```

`repo bind` remembers the target and its current byte hash. `repo diff` prints an applicable Git patch without changing the file. `repo write` atomically replaces the file with an export of the accepted graph and updates the remembered hash. `proposals accept --writeback` checks the target before acceptance, then writes the resulting graph. Pending proposals and arrows to pending nodes stay on the canvas. A file edited since binding or the previous write is preserved: inspect its Git diff, then rebind to use that file as the current baseline. If a file changes while acceptance is running, the command reports the acceptance and the refused write separately; `repo diff` and `repo write` let you finish.

Use `.mmd`/`.mermaid`, `.json` (TG), `.canvas`, `.dot`, `.excalidraw` or `.txt`, or pass `--format`. Interchange formats retain their existing limits; TG keeps the most canvas metadata. `repo status` shows the target and whether its file has changed. `repo unbind` removes the remembered target. Git staging and commits are the operator's next step. The chosen file is on the machine running the CLI.
