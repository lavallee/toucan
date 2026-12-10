---
kicker: Reference
description: Build a routine, register a plugin, or connect an external source to a canvas.
---
# Extension reference

::: html
<link rel="stylesheet" href="assets/admiralty.css">
<script src="assets/site-nav.js"></script>
<script defer src="assets/site-footer.js"></script>
:::

toucan stays small; the things specific to your work live outside it.

## Canvas scripts

A canvas script is a function body stored with one canvas and run in the browser whenever the canvas
loads or its scripts change. It may return a cleanup function. Ask the chat to "add a button that…" and
it will usually write one. Install one yourself with:

```sh
toucan --canvas NAME script put highlight-new highlight-new.js
```

## Routines

A script is behaviour one canvas always has. A chore you run now and then, on any canvas, is a **routine**:
a file banked once on the server, listed in the **Routines** menu of every canvas, and run with a click or
`toucan --canvas NAME routine run NAME` as one undo step. toucan ships **Tidy arrows**, which re-routes every
connected arrow (straight, curved or elbow, whichever is best) so fewer run through boxes or cross, without
moving a box; and **Straighten sketchy lines**. Bank your own by asking the chat to "bank that", by pasting
code into the menu, or with:

```sh
toucan routine save count-open count-open.js --title "Count open items" --description "How many boxes aren't green"
```

The file format is in the [agent guide](agents.html). Banked routines live in `<data>/_routines/`. How toucan
could notice a repeated chore and *offer* to bank it is sketched in [Habits](habits.html).

## Plugins

A plugin is a program on your PATH that toucan runs to reach something of yours: your agents, your project-management system.
toucan knows nothing about either. It knows *kinds* of plugin, and each kind is a name prefix and a few verbs:

| Kind | Program | What it gives toucan | Verbs |
|---|---|---|---|
| Agent profiles | `toucan-profiles-NAME` | named agents a canvas can work with | `list`, `get ID` |
| Plan sources | `toucan-source-NAME` | plans a canvas shows views of, and writes to | `list`, `read -- REF`, `changes --after CURSOR -- REF`, `write -- REF` |
| Dispatch connectors | `toucan-dispatch-NAME` | agents elsewhere a comment thread can hand its work to | `targets`, `start -- TARGET`, `tell -- HANDLE`, `status -- HANDLE`, `stop -- HANDLE` |

Every kind works the same way, so one written for either looks like the other:

- **A verb is an argument; the answer is JSON on stdout, exit 0.** Anything a verb needs beyond its arguments comes on stdin, as JSON.
- **A failure is a non-zero exit, with the reason on stderr**: one JSON object `{"error": CODE, "message": TEXT}`, where `CODE` is
  `not_found`, `invalid`, `conflict`, `forbidden` or `unavailable`. Plain text is tolerated and treated as `unavailable`.
- **`describe` is optional**: `{"name": "…", "description": "…", "version": "…"}`, shown by `toucan plugins`. A plugin that doesn't
  answer it is listed all the same.
- **A plan source's arguments are the verb, then options, then `--`, then the `REF`** (`read -- REF`). Whatever follows `--`
  is never an option, however it looks, and a plan source must read it that way: a `REF` comes from whoever bound the canvas.
  toucan also refuses a `REF`, or a plugin name, that starts with `-`. A profile source is called as it always was, with no
  `--` (`list`, `get ID`): toucan only passes it an `ID` made of letters, digits, `-` and `_` that starts with a letter or digit.
- **Every call has a time limit**: `describe` 4 seconds; for plan sources `list` 15, `read` 30, `changes` 8 and `write` 30; for
  profile sources 15. A plugin runs in a process group of its own, and one that runs out of time is killed with everything
  it started (the whole group), and the call fails as `unavailable`.
- **The environment says which protocol is spoken**: `TOUCAN_SOURCE_PROTOCOL=1` for a plan source, `TOUCAN_PROFILES_PROTOCOL=1`
  for a profile source, on top of the server's own environment.
- toucan never runs a plugin through a shell, and checks whatever comes back. What `describe` said is kept until the
  program's file changes.
- A plugin can be written in anything. `NAME` is letters, digits, `-` and `_`; an extension (`.mjs`, `.py`, `.sh`) is ignored.

**Where toucan looks.** The server runs plugins outside any agent's sandbox, so it only trusts a program that you, or root,
put there: not one an agent could have written, and not one another user of the machine could have. For a program in a
PATH folder, all of this must hold:

- The folder is on PATH as an absolute path, and is outside toucan's own folder and its data directory. Agents write in
  those, so nothing inside them is ever trusted, toucan's own `node_modules/.bin` included.
- The folder belongs to you or to root, and so does the program.
- Neither can be written to by everyone. (A sticky folder, as `/tmp` is, is the exception: nobody can replace another
  user's file there, and the program must still be yours or root's.)
- Neither can be written to by a group, unless the group is your own private one: your primary group, with no other
  member and no other account that has it as its primary group. That is the `775` a umask of `002` leaves on
  `~/.local/bin` where each user has a group to themselves, and it is fine. A group shared with anyone else is not, and
  neither is one toucan can't check: it reads `/etc/group` and `/etc/passwd`, and where those don't hold your account
  and group (macOS, accounts kept in a directory service) the answer is no.
- No folder above, up to the root, belongs to another user, or can be written to by everyone without being sticky. A group
  that can write to a folder above is let be.
- The program is executable and, once links are followed, a file. Where a link leads, the file and its folder must pass
  the same checks; what the folder is called doesn't matter. So an adapter installed with `npm i -g` works: the link in
  the prefix's `bin` leads to a file under its `node_modules`, and both are yours.
- Under a service manager's sandbox (a systemd user unit with `PrivateTmp`, a rootless container) the server can't see root,
  and root's folders read as belonging to "nobody". There, nobody's count as root's.

Where there are no user ids (Windows), the questions about owners, groups and modes aren't asked.

**Folders you vouch for.** Some ordinary installs don't pass: a package manager's prefix that a shared group can write
to (Homebrew on macOS), or one that belongs to an account of its own (Linuxbrew). Name such a folder in `TOUCAN_PLUGIN_PATH` (a list like PATH), or start the
server with `--plugin-path`, and toucan takes your word for it:

```sh
TOUCAN_PLUGIN_PATH=/opt/homebrew/bin toucan restart
```

These folders are looked in as well as PATH, and first, so a program there wins a name over one on PATH. Owners and modes
aren't checked there. What still is: the folder is given as an absolute path, it and the file a link leads to are outside
toucan's own folder and its data, and the program is executable and a file. The rule for PATH is narrow on purpose, and
this variable is the only way to widen it. Whoever sets it is saying that everyone who can write to those folders may run
programs as the server.

The first of a name wins. The server reads PATH and `TOUCAN_PLUGIN_PATH` as they were when it started, so set them for
the server, not just your shell (`toucan restart` from a shell that has them).

**When one isn't found.** `toucan plugins` lists every kind, the plugins found for it (with what each says of itself), and
any that were seen but refused. Each refusal says exactly what is wrong and what fixes it: the folder or file to change, and,
where vouching for the folder would work, that too:

```sh
$ toucan plugins
…
  "refused": [{ "name": "acme", "path": "/opt/tools/toucan-source-acme",
                "reason": "its folder can be written to by group 50, which isn't your own (chmod g-w /opt/tools, or add /opt/tools to TOUCAN_PLUGIN_PATH if you trust it)" }]
```

The reasons are: the folder is given as a relative path, or is inside toucan's folder or data; the folder, the program or
the folder a link leads to belongs to another user, or can be written to by everyone (`chmod o-w`) or by a group that isn't
yours alone (`chmod g-w`); a folder above belongs to another user or can be written to by everyone (the reason names it);
the program isn't executable or isn't a file; another of the same name comes first; or the name is taken by a built-in
(`local` for profiles, `file` for plan sources). Vouching is never offered for a program inside toucan's folder or data,
or one that isn't executable, since it wouldn't help. `toucan plugins` also lists extension commands, below.

A new kind of plugin is an entry in `server/plugins.mjs` and the code that calls it; finding, trusting, running and listing
come with the entry. Plugins are published with the systems they speak for, not with toucan.

### Extension commands

`toucan X …` runs `toucan-X …` from your PATH, with `TOUCAN_CANVAS` (and `TOUCAN_URL`, if given) set.
That is how a domain-specific canvas, say a diagram generated from your own inventory, lives in its own
repo and still reads as part of toucan to agents. From Node, use the same client the CLI uses:

```js
import { connect } from 'toucan/client'   // or <toucan checkout>/lib/client.mjs
const t = connect({ canvas: process.env.TOUCAN_CANVAS })
await t.exec(`
  toucan.frame('cluster:web', { x: 0, y: 0, w: 800, h: 400, name: 'Web' })
  toucan.node('api', { parent: 'cluster:web', x: 40, y: 60, text: 'API' })
  return toucan.summary()
`)
```

Key every shape you generate, and let existing shapes keep their position (`toucan.node` does this
unless you pass `move: true`). A regenerated canvas then keeps whatever people rearranged or annotated.

An extension command is the simplest sort of plugin: the CLI runs it as you, with your terminal, so it follows no protocol and
needs no trust rule.

### Profile sources

A profile source serves agent profiles from somewhere you already keep them: a registry of your agents, a team directory, a
folder of agent repositories. It's any program on PATH named `toucan-profiles-NAME`, and its profiles are `NAME/ID`. toucan
asks it two things and expects JSON on stdout:

```sh
toucan-profiles-acme list       # {"profiles": [{"id": "reviewer", "name": "Reviewer", "description": "…"}]}
toucan-profiles-acme get ID     # one profile: name, workdir, instructions, context, skills, references (see the agent guide)
```

A failure is a non-zero exit with the reason on stderr, which toucan shows. A minimal source, here serving every folder in
`~/agents` that has an `AGENTS.md`:

```js
#!/usr/bin/env node
// toucan-profiles-mine: every agent folder in ~/agents
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const root = join(homedir(), 'agents')
const ids = readdirSync(root).filter((d) => existsSync(join(root, d, 'AGENTS.md')))
const [cmd, id] = process.argv.slice(2)
if (cmd === 'list') console.log(JSON.stringify({ profiles: ids.map((id) => ({ id, name: id })) }))
else if (cmd === 'get' && ids.includes(id)) console.log(JSON.stringify({ name: id, workdir: join(root, id), context: ['AGENTS.md'] }))
else (console.error(`no agent ${id}`), process.exit(1))
```

toucan checks whatever a source returns: context and shared folders must be inside `workdir` and not hidden, `workdir` can't
be a whole disk or a home folder, and a profile grants no writing. Sources are found again each minute, and a profile
is kept for a minute, with the last good one kept if a source falters.

### Plan sources

A plan source lets a canvas show views of a project kept somewhere else (a board, a gantt, a timeline, a dependency graph, a
table) and writes a person's edits to those views back. The principles: the source is the system of record and the canvas
holds views of it; a view is a small declarative spec, never values; a gesture on the canvas is a named field change, not
geometry; a write quotes the version it was made against, and when the source refuses, the canvas goes back to what the
source says. The [agent guide](agents.html) covers views and the `plan` commands. This is the contract a source keeps.

`toucan-source-NAME` answers four verbs. `REF` names one plan in your system and is opaque to toucan (a project id, a path).

```sh
toucan-source-NAME list                           # {"sources": [{"ref": "…", "title": "…", "description": "…"}]}
toucan-source-NAME read -- REF                    # a plan (below)
toucan-source-NAME changes --after CURSOR -- REF  # {"cursor": "…", "changed": true}
toucan-source-NAME write -- REF  < changes.json   # {"cursor": "…", "results": […]}
```

These are the arguments exactly as toucan sends them. `REF` is always the one argument after `--`: take it from there and
never read it as an option, since it is typed by whoever binds a canvas. toucan refuses a `REF` that starts with `-` before
your program runs. `CURSOR` is the value of `--after`; one that starts with `-` is sent as a single argument,
`--after=CURSOR`, so accept both forms. The first `changes` after a bind may carry an empty cursor.

`cursor` is any string that changes when the plan does. toucan calls `changes` every few seconds while someone has the canvas
open, so make it cheap: it only says whether anything in this plan changed after `CURSOR`. When it has, toucan calls `read`.

**A plan** (`"plan": 1`):

```json
{
  "plan": 1,
  "source": { "ref": "acme/relaunch", "title": "Website relaunch", "description": "", "readonly": false },
  "cursor": "184",
  "fields": [
    { "id": "title",    "label": "Title",    "type": "text",   "writable": true },
    { "id": "stage",    "label": "Stage",    "type": "option", "writable": true,
      "options": [ { "id": "todo", "label": "To do", "color": "grey" },
                   { "id": "doing", "label": "In progress", "color": "blue" },
                   { "id": "done", "label": "Done", "color": "green", "done": true } ] },
    { "id": "assignee", "label": "Owner",    "type": "option", "writable": true, "options": [ { "id": "p1", "label": "Ada" } ] },
    { "id": "start",    "label": "Start",    "type": "date",   "writable": true },
    { "id": "end",      "label": "End",      "type": "date",   "writable": true },
    { "id": "points",   "label": "Points",   "type": "number", "writable": true },
    { "id": "epic",     "label": "Epic",     "type": "option", "writable": true, "items": true },
    { "id": "labels",   "label": "Labels",   "type": "options", "writable": false, "options": [ { "id": "l1", "label": "Content" } ] }
  ],
  "items": [
    { "id": "ab12", "version": 3, "title": "Draft the sitemap", "detail": "long text",
      "stage": "doing", "assignee": "p1", "start": "2026-11-20", "end": "2026-12-01", "points": 5, "epic": "zz01",
      "labels": ["l1"], "dependsOn": ["zz01"], "milestone": false, "done": false, "url": null }
  ]
}
```

- `items` come in the source's own manual order. `id` is stable. `version` changes on every write upstream, and is what a
  write must quote.
- **`fields` declares everything toucan may show, group by, filter, sort or write**, including fields only your system has:
  nothing in toucan knows a fixed list. A field's `type` is `text`, `option` (one of `options`), `options` (several), `date`
  (`YYYY-MM-DD`; a system that keeps instants gives the civil date in its own zone), `number` or `bool`. `writable: false`
  means toucan never offers or tries to write it. An option's `color` is one of toucan's colour names, and `done: true`
  marks an option that means finished. `"items": true` on an option field means its options are the plan's own items (a
  parent, an epic, a milestone): `options` can then be left out, and a gantt grouped by it heads each lane with a bar
  spanning the children.
- Item keys toucan gives meaning to without a declaration: `title`, `detail` (shown in the Details card), `dependsOn` (item
  ids; the arrows of a `graph` view and of a gantt with `dependencies`), `milestone` (exactly `true` draws a diamond, as does an
  item with a single date; any other value is ignored), `done`, `start` and `end` (a gantt's bars, exactly as long as the two
  are apart), `estimate` (minutes of work; an item dragged out of Unscheduled gets a day per 480 of them), `url`. Others (`stage`,
  `assignee`, `priority`, `labels`, `parent`) are conventions, used as defaults when declared. Anything else on an item, a field
  or `source` is kept and ignored.
- `null` or a missing value is "unset". Unset values group under their own column or lane.
- `source.readonly: true` means no writes at all.

**A write** arrives on stdin:

```json
{ "changes": [
  { "op": "update", "id": "ab12", "version": 3, "mutation": "c0ffee…",
    "set": { "stage": "done", "end": "2026-12-03" }, "place": { "after": "zz01" } },
  { "op": "create", "mutation": "…", "set": { "title": "New card", "stage": "todo" }, "place": { "after": null } }
] }
```

and is answered with:

```json
{ "cursor": "187", "results": [
  { "mutation": "c0ffee…", "ok": true,  "item": { "id": "ab12", "version": 4, "…": "the whole item, as it now stands" } },
  { "mutation": "…",       "ok": false, "error": "conflict", "message": "changed upstream", "item": { "…": "as it stands" } }
] }
```

- `set` carries only the fields that changed, in the plan's own ids and value forms; `null` clears one.
- `place` is optional: put the item directly after `after` in the source's order (`null`: first). A source may also accept
  `{"before": ID}` (`null`: last); toucan sends `after`. How rank is kept is the source's business. **Places within one write are
  applied in the order they are given**, and one may name an item placed earlier in the same write: when a person moves several
  cards at once, toucan sends them top to bottom, each after a card that isn't moving or after the one placed just before it.
- `version` is the one the person's card showed. If the item has moved on, answer `conflict` with the item as it stands.
- `mutation` is an idempotency key: toucan retries a write it couldn't complete with the same key, and the same change
  again must get the same answer and be applied once.
  A key is reused in exactly one case: a write toucan made for a person's gesture got no definite answer (the call failed or
  timed out, so nobody knows whether it was applied). toucan keeps that change's key in the canvas's binding, across restarts,
  and sends the same change under the same key when it tries again. A definite answer, success or refusal, retires the key.
- Changes stand alone: one failing doesn't stop the others.
- `item` is the item as it now is upstream, left out only when it no longer exists. There is no delete: removing work is
  decided in the system of record, and a shape deleted from a canvas simply comes back.
- After a write toucan reads the plan again, so a write that changes other items too (a reorder that re-ranks its
  neighbours) needs nothing special.

**The file source** needs no plugin: `toucan --canvas NAME plan bind file files/roadmap.plan.json` (or `project/PATH`) takes a
plan as a JSON file like the one above, without `cursor`. Edits on the canvas rewrite the file: versions are integers it
bumps, the cursor is a hash of the file, and the last 200 idempotency keys are kept in it under `"mutations"`. It is the
quickest way to try plans, and a fair way to keep a small project in a repository:

```sh
toucan new relaunch --plan file examples/website-relaunch.plan.json --views board,gantt
```

**An example to copy.** [`examples/toucan-source-example.mjs`](https://github.com/lavallee/toucan/blob/main/examples/toucan-source-example.mjs)
is a whole source in one file with no dependencies: two made-up projects kept in a JSON file, with fields of its own. It
answers every verb, checks versions, honours `mutation` and `place`, and fails with the codes above; toucan's own tests run
against it. Copy it somewhere on PATH as `toucan-source-NAME`, replace the part marked "your system", and check it with
`toucan plugins` and `toucan sources`:

```sh
cp examples/toucan-source-example.mjs ~/.local/bin/toucan-source-example && chmod +x ~/.local/bin/toucan-source-example
toucan plugins && toucan sources
toucan new garden --plan example demo/garden --views board,gantt
```

**A real one to read.** Adapters live with the systems they speak for, not in toucan.
[toucan-source-daymark](https://github.com/lavallee/toucan-source-daymark) is one for [Daymark](https://github.com/lavallee/daymark), a task
system on one SQLite file: stages become board columns, planned dates become gantt bars, and a project's own types,
milestones and custom fields arrive as fields a view can group by.

### Diagram engines

A diagram engine lays a diagram's spec out with its own rules (where panels go, how lines route, what counts as a problem), and
toucan draws the result on a canvas, where a person can rearrange it by hand. The principles: the spec is the record and the
canvas a view of it; the engine owns what the spec means; a gesture on the canvas is an edit (move, relabel, remove, link), not
geometry to keep; and the engine lays the whole diagram out again after each one, so the drawing stays tidy.

`toucan-diagram-NAME` answers two verbs, each reading JSON on stdin:

```sh
toucan-diagram-NAME layout < {"spec": {…}, "pictures": true}   # {"diagram": 1, "title", "description", "problems", "pieces"}
toucan-diagram-NAME edit   < {"spec": {…}, "edits": […]}        # {"spec": {…}, "applied": […], "skipped": [{"edit", "why"}]}
```

A **piece** is one thing a person can point at: `{"key", "kind": "group" | "panel" | "link", "box": {x, y, w, h}, "text", "sub"?,
"detail"?: […], "role": {…}, "from"?, "to"?, "svg"?}`. Keys must stay the same for as long as the spec keeps the thing (`panel:api`,
`link:api->db`). `box` is in the engine's own coordinates. `role` is what the piece means, in the engine's words (a panel's
`tone`, `status` and `step`; a link's `kind`); house styles match on it. `svg` is the engine's drawing of just that piece, sized
to its box, and is only needed when `pictures` is true (exact mode). Groups come first, larger ones before smaller.

An **edit** is one of `{"op": "move", "key", "box", "layout": {key: box}}` (a panel dropped at `box`, with every panel's last box
for comparison), `{"op": "relabel", "key", "text"}` (lines: a title, then a subtitle), `{"op": "remove", "key"}` and
`{"op": "link", "from", "to", "text"?}`. Apply what you can, and put the rest in `skipped` with the reason. A move should mean what it
looked like in your layout: open-diagram's engine puts a panel dropped in another column into that column, in the order its top
edge says, rather than pinning it at a position. Refuse a spec you can't draw with the `invalid` code, and toucan keeps the old one.

[`examples/toucan-diagram-open-diagram`](https://github.com/lavallee/toucan/blob/main/examples/toucan-diagram-open-diagram)
is a whole engine for [open-diagram](https://open-diagram.dev) in one Python file:

```sh
pip install open-diagram
cp examples/toucan-diagram-open-diagram ~/.local/bin/ && chmod +x ~/.local/bin/toucan-diagram-open-diagram
toucan plugins
toucan diagram draw system.json --mode exact
```

### House styles

In native mode a diagram's pieces are ordinary shapes, and a house style decides how each one looks. It is a list of rules, most
general first. Every rule whose `match` fits a piece adds its `style`, so later rules win. `match` keys are the piece's `kind` and
anything in its `role`. A link's own kind (flow, planned) is matched as `line`, and a value may be a list. `style` uses tldraw's
vocabulary: `geo` (including toucan's `rounded`), `color`, `fill`, `dash`, `size`, a label's `label` colour, `align` and `valign`, plus
`route` (arc or elbow) for links, and a `look` for what those can't say (`title: "bold"`, `radius`, `text`, `stroke`, `padding`). `text` says what a box's label holds
(`title`, `title+sub` or `title+sub+detail`), and `spread` (1 to 4) moves pieces apart, since tldraw's labels need more room than
an engine's lines.

```json
{ "name": "ours", "text": "title", "spread": 1.6, "rules": [
	{ "match": { "kind": "panel" }, "style": { "geo": "rounded", "color": "grey", "fill": "semi", "look": { "title": "bold" } } },
	{ "match": { "kind": "panel", "tone": "accent" }, "style": { "color": "violet", "fill": "solid" } },
	{ "match": { "kind": "panel", "tone": "dark" }, "style": { "color": "black", "fill": "fill", "label": "white" } },
	{ "match": { "kind": "panel", "status": "planned" }, "style": { "dash": "dashed" } },
	{ "match": { "kind": "link", "line": "planned" }, "style": { "dash": "dotted" } } ] }
```

Besides `house`, the built-in `panels` style draws each panel as a kit panel (`"kit": "panel"` in a rule's style): open-diagram's
header band, step badge and tiles, as one editable tldraw shape. Use one with `--style`: `files/ours.json` for one in the canvas's files, `ours` for `<data>/_styles/ours.json`, or a
`toucan-style-ours` plugin that answers `get` with the style, so a team can ship its look as a program. A style is checked
before anything is drawn.

### Dispatch connectors

A comment thread's work can go to an agent that runs somewhere else: another agent manager, a job queue, a colleague's machine.
A connector speaks for one. People pick one of its targets in the thread's header, or write `@NAME:TARGET` in a comment or sticky
note (`@bb:project:toucan`); agents use `toucan threads dispatch N NAME TARGET` or `threads new … --to NAME:TARGET`.

| Verb | Stdin | Answer |
|---|---|---|
| `targets [--query Q]` | | `{"targets": [{"ref", "title", "description"?, "kind"?: "new" \| "existing"}]}` |
| `start -- TARGET` | `{"text", "title", "canvas", "thread"}` | `{"handle", "title"?, "url"?}`: the conversation the work became |
| `tell -- HANDLE` | `{"text", "canvas", "thread"}` | `{"handle"?, "title"?, "url"?}`: a follow-up, which may steer work under way |
| `status -- HANDLE` | | `{"state": "working" \| "idle" \| "needs-input" \| "failed" \| "gone", "last"?, "title"?, "url"?}` |
| `stop -- HANDLE` | | `{}` |

`TARGET` and `HANDLE` are the connector's own text, always the one argument after `--`. The `text` toucan sends carries the thread
(on a follow-up, only what the agent hasn't heard), where it is, and how to answer: the agent there posts its reply with
`toucan --canvas C --agent "NAME" threads reply N "…"`, adding `--needs-input` for a question. While it works, toucan asks for
its `status` every few seconds. When it stops without having answered in the thread, toucan posts `last` for it, so a connector
whose agents can't run toucan still converses. A connector needs no state of its own: the handle is kept with the thread.

toucan ships no connector. The first is `toucan-dispatch-bb`, for the bb agent manager, in a repository of its own: its targets are bb projects (a new thread in one) and recent bb threads (carry on in one).

## Deployment notes for agents

An `AGENTS.md` placed in the data directory is handed to the chat agent as extra instructions. Use it
to describe your house canvases and extension commands without forking toucan.

## Configuration

| Setting | Default | |
|---|---|---|
| `--host` / `TOUCAN_HOST` | `127.0.0.1` | interface to listen on |
| `--port` / `TOUCAN_PORT` | `8893` | |
| `--data` / `TOUCAN_DATA` | your data directory ([where things live](quickstart.html#where-things-live)) | where canvases, scripts and previews live |
| `TOUCAN_PUBLIC_HOST` | `127.0.0.1`, or the hostname when bound to all interfaces | host used in printed links |
| `--public-url` / `TOUCAN_PUBLIC_URL` | — | the address people reach the server at, like `http://toucan.example` behind a proxy; links, `toucan open` and `toucan url` use it, and the server answers to its name |
| `--allow-host` / `TOUCAN_HOSTS` | — | more names the server answers to, comma-separated; `.example.com` allows every name under it, `*` turns the check off |
| `TOUCAN_PLAN_POLL` | `4000` | how often, in ms, a canvas someone has open asks its plan source whether anything changed; `0` turns polling off (`plan sync` still works) |
| `TOUCAN_PLAN_DEBUG` | none | `1` logs what each plan sync saw on the canvas and why it redrew |
| `--plugin-path` / `TOUCAN_PLUGIN_PATH` | none | folders of plugins you vouch for, as a PATH-style list, searched as well as PATH ([Plugins](#plugins)) |
| `TOUCAN_CANVAS` | none | default canvas for the CLI |
| `TOUCAN_URL` | from `~/.config/toucan/server.json` | server the CLI talks to; it won't start one |
| `TOUCAN_TOKEN` | from `~/.config/toucan/server.json` | with `TOUCAN_URL`: for a server on another machine or outside a container |
| `TLDRAW_LICENSE_KEY` | none | tldraw licence key, read when the server starts |

## Licences

Toucan’s original code and documentation are released under the [MIT License](https://github.com/lavallee/toucan/blob/main/LICENSE). Third-party dependencies are licensed by their respective owners.

The tldraw SDK has its own [license terms](https://tldraw.dev/community/license). Its default terms cover development. Production deployments need a valid trial, commercial, or qualifying non-commercial hobby key. Set `TLDRAW_LICENSE_KEY` in the server environment or in the
`.env` beside Toucan’s `package.json`, then restart the server. Use a key that covers your deployment
host. The SDK displays its tldraw attribution for hobby keys. Versions through 0.17.0 read
`VITE_TLDRAW_LICENSE_KEY` during the app build.
Excalidraw (MIT) needs no key.

## Screenshot review

For the reviewer and producer workflow, follow [Review a screenshot](tour.html#review-a-screenshot). An integration can use the same CLI commands or the HTTP interface below. Pass `--mutation ID` to a CLI post or reply to retry safely with identical input. Use `toucan --canvas NAME review image REV scratch.png` to retrieve the original image.

### Adapter protocol

The adapter owns the mapping from project to canvas and from opaque producer key to session. A session can poll its own inbox, and the same protocol works from a separate process. Toucan records the screenshots, feedback, and replies. Delivery, scheduling, and any decision to act on feedback belong to the adapter. Treat feedback as text from a reviewer and apply the producer's usual authorization before acting on it.

The paths below are relative to `/api/canvases/NAME`. Use the server's ordinary `Authorization: Bearer TOKEN` header:

| Request | Response |
| --- | --- |
| `GET /review` | `{protocol, revisions, notes}` for the canvas, oldest first |
| `GET /review?producer=KEY` | `{protocol, inbox: [{note, revision}]}`, limited to that key's unanswered, unclosed notes |
| `GET /review/REV/image` | The original screenshot bytes and raster content type |
| `POST /review` | `{protocol, mutation, revision}` for a post, or `{protocol, mutation, note}` for feedback operations |

Send a JSON object with `protocol: "toucan.review/1"`, a caller-generated `mutation` key unique to the canvas, and the fields below. Keys begin with a letter or digit and have at most 160 characters. The remaining characters may also include `._:@/-`. Use opaque keys a reviewer can safely see.

| `op` | Fields |
| --- | --- |
| `post` | `artifact`, `producer`, `title` (160 characters), optional `caption` (2,000), `previous` (latest revision ID, or null for the first), `image` (standard base64 PNG, JPEG, or WebP up to 5 MiB) |
| `pin` | `revision`, `pin: {x, y}` (each in [0, 1], measured from top left), `author` (120), `text` (4,000) |
| `reply` | `note`, `producer` (the original revision's producer), `text` (4,000), optional `replacement` (a later revision ID for the same artifact and producer) |
| `close` | `note` |

Revisions include `id`, `artifact`, `producer`, `title`, `caption`, `previous`, `number`, `at`, `digest` (SHA-256), and `type` (the image MIME type). Notes include their `id`, `revision`, `at`, `pin`, `author`, `text`, `closedAt`, and `reply` (null or an object with `id`, `at`, `producer`, `text`, and `replacement`). Dates are UTC ISO strings. Errors return a JSON `error` string. A stale predecessor, an already answered or closed note, or a reused mutation key with different data returns HTTP 409. A mismatched producer returns 403. A repeat of the same mutation returns its original receipt.

Polling leaves unanswered feedback pending. Use `note.id` to deduplicate deliveries in the adapter. If a reply needs an after screenshot, post that screenshot first and use its returned ID in the reply. After interruption, retry the post with its original mutation key before attempting the reply. The producer key is a routing value under Toucan's existing shared server token. Everyone with access to that server can read its review data. The review log and images are saved with the canvas and move with it on archive. Editor undo and canvas history affect the editable document. Review revisions remain available in **Review**.

Inspired by [Rounds by Kris Puckett](https://github.com/krispuckett/rounds/tree/c74886b8f98332a258a235aa2183556119260533).

Profile providers can request a fresh lookup on each use with `revalidateOnUse`. When a
provider explicitly withdraws a profile, existing canvas bindings honor that decision.
