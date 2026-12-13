---
label: Compare
kicker: Design
description: Honest comparison of toucan vs. Mermaid, Excalidraw, tldraw, and D2 — where toucan loses, where it wins, and how it interoperates with them.
---
# Toucan vs. Mermaid, Excalidraw, tldraw, and D2

::: html
<link rel="stylesheet" href="assets/admiralty.css">
<script src="assets/site-nav.js"></script>
<script defer src="assets/site-footer.js"></script>
:::

Diagramming tools solve different jobs. **Toucan** is a local live canvas (running on Node 22+ with either tldraw or Excalidraw as the canvas engine) built specifically for **simultaneous human and coding-agent co-editing** over CLI and MCP.

If you do not need a person and an agent editing the same visual surface at the same time, a lighter tool is usually the better choice.

## Side-by-side comparison

| Dimension | Toucan | Mermaid | Excalidraw | tldraw | D2 |
| --- | --- | --- | --- | --- | --- |
| **Core model** | Local live canvas + CLI/MCP server for people & agents | Text-to-diagram DSL rendered from Markdown | Browser whiteboard for hand-drawn sketching | Embeddable infinite-canvas React SDK & web app | Declarative text-to-diagram compiler |
| **Live human + agent co-edit** | Yes — hand drag/rename alongside `toucan` CLI, MCP (`toucan_draw`, `toucan_import`), and in-canvas threads | No — text regeneration only; no direct hand manipulation | Manual only (agents have no native CLI/MCP co-edit loop) | Build-your-own via SDK | No — text compile only |
| **Agent proposals (accept / reject)** | Built-in (`--propose` / `propose: true` draws dashed shapes to accept or reject) | Git diff on text only | No | Custom | Git diff on text only |
| **Repo writeback & file storage** | Local `.json` / `.excalidraw` files, named revisions, and plan-board writeback | Plain text inside `.md` / `.mmd` files | Local `.excalidraw` save/load or hosted rooms | Hosted or custom sync backend | Plain text `.d2` files compiled to SVG/PNG |
| **PNG / SVG round-trip scene JSON** | Yes — exported PNG/SVG carries embedded scene JSON for lossless re-import | No (source lives in text fence) | Yes (`.excalidraw.png` / `.excalidraw.svg`) | Export to image/JSON separately | No (source lives in `.d2` file) |
| **Inline Markdown / PR rendering** | Exports Mermaid, SVG, or PNG for PRs (not rendered natively from `.json`) | Native in GitHub, GitLab, Obsidian, Notion | Requires image export | Requires image export | Compiled to SVG/PNG in CI or plugins |
| **Runtime & setup** | Local Node 22+ server (`toucan init --open`) | Zero server (browser JS / native GitHub) | Zero install (web app) | Zero install (web) or React app integration | Single compiled Go binary |
| **License** | MIT (optional tldraw engine carries separate tldraw SDK license; Excalidraw engine is MIT) | MIT | MIT | tldraw license (watermark / commercial license) | MPL-2.0 |

## Where Toucan loses

Be direct about the trade-offs before installing a local server:

- **Inline static diagrams in Markdown PRs and READMEs → use Mermaid or D2.**
  If your goal is a six-line flowchart inside a GitHub pull request or README that renders with zero local tooling, **Mermaid** wins outright. If you want deterministic, publication-grade software architecture diagrams compiled from text in CI with fine-grained layout control, **D2** is simpler and faster than running a browser canvas server.
- **Quick, zero-install hand-drawn sketching → use Excalidraw.**
  If you just want to open a browser tab, sketch a wireframe by hand, and paste a screenshot into Slack, **Excalidraw** needs no local Node 22+ process and gets you drawing in two seconds.
- **Embedding a multiplayer whiteboard inside your own web product → use tldraw.**
  **tldraw** is a canvas SDK designed to be embedded into React applications. Toucan is an end-user local workspace and agent harness built *on top of* tldraw and Excalidraw, not a UI library you drop into a SaaS product.
- **Zero-process environments.**
  Toucan runs a local Node 22+ server to keep browser tabs, CLI commands, and MCP clients synchronized. Where you cannot run a local server, text-based diagrams (Mermaid, D2) or hosted whiteboards are a better fit.

## Where Toucan wins

Toucan exists for the loop where text-only diagrams stall and human-only whiteboards shut agents out:

- **Shared live canvas for human + coding agent co-editing.**
  You drag boxes, rename labels, and pin notes by hand while your coding agent reads the exact canvas state (`toucan describe`, `toucan_describe`) and merges updates by stable key (`toucan draw -`, `toucan_draw`) without overwriting your layout.
- **Non-destructive agent proposals.**
  With `toucan import - --propose` (or MCP `toucan_import` with `propose: true`), an agent's suggested additions arrive with a dashed outline so you can inspect them in place and accept or reject them cleanly. Try this flow with zero setup or API key in the [interactive explorer](explorer.html) using **Simulate Agent Co-Edit**.
- **Repo writeback and file-backed history.**
  Every canvas persists as a plain local `.json` or `.excalidraw` file with named snapshots you can inspect or restore in one undo. Plan boards sync card moves directly back to backing repo files, and reusable layout cleanups live as versioned scripts in `<name>.scripts/*.js`.
- **PNG and SVG round-trip scene JSON.**
  Exporting a canvas to PNG or SVG embeds the scene data inside the image file (`./scene-embed`). You can drop an exported diagram into a doc or issue and later reopen that same image in Toucan to keep editing instead of redrawing from scratch.
- **Pinned spatial review & MCP Apps chat.**
  Anchor comment threads to exact shapes or UI screenshots so multiple agents can work separate threads in parallel, or run `toucan mcp` so the live canvas appears directly inside Claude Code, Codex, or any MCP Apps host.

## Toucan works *with* Mermaid, Excalidraw, and tldraw

Choosing Toucan does not lock you out of the rest of the ecosystem:

- **Mermaid in, Mermaid out:** import a Mermaid flowchart onto a live canvas (`toucan import - --format mermaid`) so you can rearrange it by hand, then export back to Mermaid (`toucan graph --format mermaid`) when it is ready for a Markdown PR.
- **Both canvas engines:** create a tldraw canvas (`toucan new arch`) or an Excalidraw canvas (`toucan new sketch --engine excalidraw`) and drive both with the same CLI and MCP tools.
- **See it in action:** open the [interactive explorer](explorer.html) and click **Simulate Agent Co-Edit** to watch a deterministic proposal, inspect the exact CLI & MCP payload, and accept or undo it in your browser—or jump straight to the [Quick start](quickstart.html).
