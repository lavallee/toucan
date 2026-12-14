---
label: Home
description: One local canvas (tldraw or Excalidraw) that you and your coding agents edit live. Draw it yourself and ask for a tune-up, or let the agent draft and clean it up by hand.
image: https://lavallee.github.io/toucan/assets/home/spectrum-draft-agent.jpg
image_alt: A checkout flow the agent drew on a toucan canvas from one sentence in the chat panel.
---
# A canvas you and your agents share.

::: html
<link rel="icon" href="assets/lyra-forge-favicon.svg" type="image/svg+xml">
<link rel="alternate" type="text/plain" href="llms.txt" title="LLM-friendly documentation">
<link rel="stylesheet" href="assets/admiralty.css">
<link rel="stylesheet" href="assets/admiralty-oss.css">
<style>
  body:has(.toucan-adm-home) > .site-nav,
  body:has(.toucan-adm-home) main.article > nav[aria-label="Breadcrumb"],
  body:has(.toucan-adm-home) main.article > .article-header,
  body:has(.toucan-adm-home) main.article > .toc,
  body:has(.toucan-adm-home) main.article > .collection-pager,
  body:has(.toucan-adm-home) main.article > .article-colophon { display: none !important; }
  body:has(.toucan-adm-home) main.article {
    max-width: none !important;
    width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    display: block !important;
  }
  .toucan-adm-home .adm-ver a { color: inherit; text-decoration: none; }
  .toucan-adm-home .adm-ver a:hover { color: var(--white); text-decoration: underline; }
  .toucan-adm-home .adm-hero-band code { color: var(--white); background: var(--night); padding: 1px 5px; border-radius: 3px; }
  .toucan-adm-home .adm-main code { color: var(--ink); background: var(--surface-tint); padding: 1px 5px; border-radius: 3px; }
  .toucan-adm-home .adm-main .adm-source code { color: var(--ink); background: var(--surface); padding: 1px 5px; border-radius: 3px; }

  /* Hero: the agent installs it, so the prompt comes first. */
  .tc-start { display: grid; gap: 10px; max-width: 760px; margin: 28px 0 8px; }
  .tc-start-label { font: 500 12px/1.2 var(--data); color: var(--mist); letter-spacing: .04em; text-transform: uppercase; }
  .tc-prompt { display: flex; gap: 10px; align-items: flex-start; background: var(--night); border: 1px solid var(--rule-d); border-left: 3px solid var(--magenta-d); border-radius: var(--radius); padding: 12px 12px 12px 16px; }
  .tc-prompt p { margin: 0; flex: 1; min-width: 0; color: var(--white); font: 400 16px/1.5 var(--text); }
  .tc-or { font-size: 14.5px; color: var(--mist); margin: 6px 0 0; }
  .tc-or a { color: var(--white); }
  .toucan-adm-home .adm-cmdbar { display: flex; max-width: 760px; min-width: 0; }
  .toucan-adm-home .adm-cmdbar code { flex: 1; min-width: 0; overflow-x: auto; background: transparent; padding: 0; }
  .toucan-adm-home .adm-copy-btn { flex: none; }

  /* The spectrum: who does the drawing. */
  .tc-spectrum { margin-top: 40px; background: var(--night); border: 1px solid var(--rule-d); border-radius: 6px; }
  .tc-track { position: relative; display: grid; grid-template-columns: repeat(3, 1fr); padding: 22px 18px 16px; border-bottom: 1px solid var(--rule-d); }
  .tc-track::before { content: ""; position: absolute; left: calc(16.66% + 6px); right: calc(16.66% + 6px); top: 31px; height: 2px; background: linear-gradient(90deg, var(--port), var(--mist) 50%, var(--stbd)); opacity: .7; }
  .tc-track-q { position: absolute; left: 18px; top: -11px; padding: 2px 8px; background: var(--night); font: 500 12px/1.4 var(--data); color: var(--mist); border: 1px solid var(--rule-d); border-radius: 3px; }
  .tc-stop { position: relative; display: grid; justify-items: center; gap: 8px; background: none; border: 0; color: var(--mist); cursor: pointer; padding: 0 6px; font: inherit; text-align: center; }
  .tc-dot { width: 20px; height: 20px; border-radius: 50%; background: var(--night); border: 2px solid var(--sounding); transition: transform var(--dur); }
  .tc-stop[data-who="you"] .tc-dot { border-color: var(--port); }
  .tc-stop[data-who="agent"] .tc-dot { border-color: var(--stbd); border-style: dotted; border-width: 3px; }
  .tc-stop[aria-selected="true"] .tc-dot { transform: scale(1.25); background: var(--magenta-d); border-color: var(--white); border-style: solid; }
  .tc-stop strong { display: block; color: var(--white); font: 400 21px/1.15 var(--display); }
  .tc-stop span { display: block; font: 500 12.5px/1.35 var(--data); }
  .tc-stop[aria-selected="true"] strong { text-decoration: underline; text-decoration-color: var(--magenta-d); text-underline-offset: 5px; }
  .tc-stop:focus-visible { outline: 2px solid var(--magenta-d); outline-offset: 4px; border-radius: 4px; }
  .tc-panel { padding: 18px; }
  .tc-panel[hidden] { display: none; }
  .tc-steps { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
  .tc-step { background: transparent; border: 1px solid var(--rule-d); border-radius: 999px; color: var(--mist); padding: 6px 12px; font: 500 12.5px/1.2 var(--data); cursor: pointer; }
  .tc-step[aria-pressed="true"] { color: var(--night); background: var(--white); border-color: var(--white); }
  .tc-step .who-you { border-bottom: 2px solid var(--port); }
  .tc-step .who-agent { border-bottom: 2px dotted var(--stbd); }
  .tc-frame { position: relative; margin: 0; }
  .tc-frame img, .tc-frame video { display: block; width: 100%; height: auto; border-radius: 4px; border: 1px solid var(--rule-d); background: var(--white); }
  .tc-frame img[hidden] { display: none; }
  .tc-cap { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-top: 12px; color: var(--mist); font-size: 14.5px; line-height: 1.5; }
  .tc-cap > span { max-width: 75ch; }
  .tc-cap strong { color: var(--white); }
  .tc-cap a { color: var(--white); white-space: nowrap; }
  .tc-media-btn { margin-top: 8px; background: transparent; border: 1px solid var(--rule-d); color: var(--mist); border-radius: var(--radius); padding: 5px 10px; font: 500 12px/1 var(--data); cursor: pointer; }
  .tc-proof { margin: 10px 0 0; font: 500 12px/1.5 var(--data); color: var(--sounding); }
  .tc-proof a { color: var(--mist); }

  /* Why toucan, not a weekend build. */
  .tc-why { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 36px; align-items: start; }
  .tc-why .adm-rows { margin-top: 0; }
  .tc-why figure { margin: 0; position: sticky; top: 84px; }
  .tc-why video { width: 100%; height: auto; border-radius: 4px; border: 1px solid var(--rule); background: var(--night); }
  .tc-why figcaption { font-size: 14px; color: var(--muted); margin-top: 8px; }
  .tc-rows h3 { font: 400 22px/1.2 var(--display); margin: 0 0 4px; }
  .tc-rows .adm-row { grid-template-columns: 1fr; gap: 4px; padding: 16px 0; }
  .tc-rows .adm-row p { margin: 0; }
  .tc-alt { margin-top: 28px; }
  .tc-alt dl { display: grid; grid-template-columns: minmax(170px, .5fr) 1fr; gap: 10px 22px; margin: 10px 0 0; }
  .tc-alt dt { font-weight: 600; }
  .tc-alt dd { margin: 0; }

  /* Jobs: what people use the canvas for. */
  .tc-jobs { display: grid; gap: 44px; margin-top: 8px; }
  .tc-job { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); gap: 32px; align-items: center; }
  .tc-job h3 { font: 400 28px/1.15 var(--display); margin: 0 0 8px; }
  .tc-job p { margin: 0 0 10px; }
  .tc-job ul { margin: 0 0 10px; padding-left: 1.1em; }
  .tc-job li { margin: 3px 0; }
  .tc-job img, .tc-job video { width: 100%; height: auto; border-radius: 4px; border: 1px solid var(--rule); background: var(--surface); }
  .tc-job figure { margin: 0; }
  .tc-job figcaption { font-size: 13.5px; color: var(--muted); margin-top: 6px; }
  .tc-new { font: 600 11px/1 var(--data); color: var(--magenta); border: 1px solid currentColor; border-radius: 3px; padding: 2px 5px; margin-left: 4px; vertical-align: 2px; }

  /* Close. */
  .tc-close { background: var(--navy); color: var(--white); border-radius: 6px; padding: 32px clamp(18px, 4vw, 40px); display: grid; gap: 18px; }
  .tc-close h2 { color: var(--white); margin: 0; }
  .tc-close .tc-prompt { max-width: 760px; }
  .tc-routes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; margin-top: 6px; }
  .tc-routes h3 { font: 500 12px/1.2 var(--data); color: var(--mist); text-transform: uppercase; letter-spacing: .05em; margin: 0 0 8px; }
  .tc-routes ul { list-style: none; margin: 0; padding: 0; }
  .tc-routes li { margin: 0 0 6px; }
  .tc-routes a { color: var(--white); }
  .toucan-adm-home .adm-main .tc-close code { color: var(--white); background: var(--night); }
  .toucan-adm-home .adm-main .tc-close .adm-cmdbar code { background: transparent; padding: 0; }

  @media (max-width: 860px) {
    .tc-why, .tc-job { grid-template-columns: 1fr; gap: 16px; }
    .tc-why figure { position: static; }
    .tc-job figure { order: -1; }
    .tc-routes { grid-template-columns: 1fr; }
    .tc-alt dl { grid-template-columns: 1fr; gap: 2px 0; }
    .tc-alt dd { margin-bottom: 10px; }
  }
  @media (max-width: 620px) {
    .tc-track { grid-template-columns: 1fr; gap: 14px; justify-items: start; padding: 24px 14px 14px; }
    .tc-track::before { left: 23px; right: auto; top: 34px; bottom: 26px; width: 2px; height: auto; background: linear-gradient(180deg, var(--port), var(--mist) 50%, var(--stbd)); }
    .tc-stop { grid-template-columns: 20px 1fr; justify-items: start; text-align: left; gap: 2px 12px; padding: 0 4px; }
    .tc-stop .tc-dot { grid-row: span 2; align-self: center; }
    .tc-panel { padding: 12px; }
    .tc-prompt { flex-direction: column; }
  }
</style>
<div class="toucan-adm-home">
  <div class="adm-hero-band">
    <div class="adm-wrap">
      <nav class="adm-nav" aria-label="Primary">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <a class="adm-brand" href="index.html">
            <img src="assets/lyra-forge-favicon.svg" alt="" width="28" height="28">
            <span class="adm-brand-name">toucan</span>
          </a>
          <span class="adm-ver"><a data-release href="https://github.com/lavallee/toucan/releases/tag/v0.33.0">Toucan v0.33.0</a></span>
        </div>
        <div class="adm-nav-links">
          <a href="quickstart.html">Quick start</a>
          <a href="tour.html">Canvas guide</a>
          <a href="use-cases.html">Examples</a>
          <a href="explorer.html">Explorer</a>
          <a href="gallery.html">Templates</a>
          <a href="vs-mermaid.html">Compare</a>
          <a href="https://github.com/lavallee/toucan">GitHub</a>
          <a href="llms.txt">llms.txt</a>
          <button class="adm-theme-btn" type="button" id="theme-toggle" aria-label="Toggle day or night reading theme">Night</button>
        </div>
      </nav>

      <header class="adm-hero">
        <p class="adm-eyebrow">Lyra Forge OSS · A local canvas for people and coding agents</p>
        <h1>A canvas you and your agents share.</h1>
        <p class="adm-lede">Draw it all yourself and ask the agent for a tune-up, or describe it in a sentence and tidy up what the agent draws. Either way it's one live canvas on your machine (tldraw or Excalidraw) that your hands, your browser tabs and any coding agent edit at once, and nobody's edits overwrite anyone else's.</p>

        <div class="tc-start">
          <span class="tc-start-label" id="start-label">Paste this to your coding agent</span>
          <div class="tc-prompt" aria-labelledby="start-label">
            <p id="agent-prompt">Install toucan from https://github.com/lavallee/toucan and draw how this project fits together.</p>
            <button class="adm-copy-btn" type="button" data-copy-from="agent-prompt">Copy</button>
          </div>
          <p class="tc-or">It installs toucan, opens the canvas in your browser and starts drawing. Works with Claude Code, Codex and any agent with a shell or MCP. <a href="quickstart.html">Install it yourself instead →</a></p>
        </div>

        <section class="tc-spectrum" aria-label="Who does the drawing?">
          <div class="tc-track" role="tablist" aria-label="Who does the drawing?">
            <span class="tc-track-q" aria-hidden="true">Who does the drawing?</span>
            <button class="tc-stop" data-who="you" role="tab" id="stop-tune" aria-controls="panel-tune" aria-selected="true" type="button">
              <span class="tc-dot" aria-hidden="true"></span>
              <strong>You draw</strong>
              <span>the agent tunes up</span>
            </button>
            <button class="tc-stop" data-who="both" role="tab" id="stop-both" aria-controls="panel-both" aria-selected="false" tabindex="-1" type="button">
              <span class="tc-dot" aria-hidden="true"></span>
              <strong>You and your agents draw</strong>
              <span>at the same time</span>
            </button>
            <button class="tc-stop" data-who="agent" role="tab" id="stop-draft" aria-controls="panel-draft" aria-selected="false" tabindex="-1" type="button">
              <span class="tc-dot" aria-hidden="true"></span>
              <strong>The agent drafts</strong>
              <span>you clean it up</span>
            </button>
          </div>

          <div class="tc-panel" id="panel-tune" role="tabpanel" aria-labelledby="stop-tune">
            <div class="tc-steps" role="group" aria-label="Step">
              <button class="tc-step" type="button" aria-pressed="true" data-show="tune-before">1 · <span class="who-you">Your sketch and a sticky note</span></button>
              <button class="tc-step" type="button" aria-pressed="false" data-show="tune-after">2 · <span class="who-agent">After the agent's turn</span></button>
            </div>
            <figure class="tc-frame">
              <img data-step="tune-before" src="assets/home/spectrum-tune-before.jpg" width="1770" height="1080" alt="A checkout sketch drawn by hand on a toucan canvas: five uneven boxes, Review cart, Address, Pay, Confirm and Ship it, joined by arrows, with a yellow sticky note asking to tidy it up and add what happens when the card is declined.">
              <img data-step="tune-after" src="assets/home/spectrum-tune-after.jpg" width="1770" height="1080" alt="After the agent's turn: the five boxes sit in one straight row, a Card declined box branches down from Pay to Try another card, and the sticky note has turned green with the agent's reply: Aligned the steps and added a prompt to try another card after a decline." hidden>
            </figure>
            <p class="tc-cap"><span><strong>You do the drawing; the agent does the tune-up.</strong> Five boxes sketched by hand and one sticky note. The agent straightened the row, added the declined-card branch from Pay, and answered on the note, which turns green. Your labels stay exactly as you wrote them.</span><a href="tour.html#leave-a-sticky-note">Leave a sticky note ↗</a></p>
          </div>

          <div class="tc-panel" id="panel-both" role="tabpanel" aria-labelledby="stop-both" hidden>
            <figure class="tc-frame">
              <video data-demo loop muted playsinline preload="none" width="1280" height="872" poster="assets/home/ensemble.jpg" src="assets/home/ensemble.mp4" aria-label="Sam sketches three boxes. Codex draws the backend under Orders API and Claude draws the customer journey under Customer app, at the same time, while Sam adds a courier app and renames a box. A third agent then reviews the board and opens two comment threads, which Sam opens."></video>
              <button class="tc-media-btn" type="button" data-toggle-video>Pause</button>
            </figure>
            <p class="tc-cap"><span><strong>Keep editing while they work.</strong> Sam sketches three boxes. Codex and Claude Code each take a part through the toucan CLI and draw it at the same time, while Sam adds a courier app and renames a box. A third agent then reviews the board and leaves two comment threads. Every agent is a real run and every edit happened as you see it; only the waits are sped up.</span><a href="agents.html#what-people-do-while-you-work">How agents notice people ↗</a></p>
          </div>

          <div class="tc-panel" id="panel-draft" role="tabpanel" aria-labelledby="stop-draft" hidden>
            <div class="tc-steps" role="group" aria-label="Step">
              <button class="tc-step" type="button" aria-pressed="true" data-show="draft-agent">1 · <span class="who-agent">The agent's draft, from one sentence</span></button>
              <button class="tc-step" type="button" aria-pressed="false" data-show="draft-person">2 · <span class="who-you">Your clean-up, by hand</span></button>
            </div>
            <figure class="tc-frame">
              <img data-step="draft-agent" src="assets/home/spectrum-draft-agent.jpg" width="1770" height="1080" loading="lazy" alt="The agent's draft on a toucan canvas: a vertical checkout flowchart from Review cart through Check stock, Remove unavailable items, Enter shipping address, Submit payment and Try another card to Confirm order and Ship order, with branches for out-of-stock items and declined cards. The chat panel beside it shows the one-sentence request and the agent's summary.">
              <img data-step="draft-person" src="assets/home/spectrum-draft-person.jpg" width="1770" height="1080" loading="lazy" alt="The same flowchart after a person's clean-up by hand, zoomed in: Review cart is now Basket and Enter shipping address is now Delivery address." hidden>
            </figure>
            <p class="tc-cap"><span><strong>The agent drafts; you clean it up.</strong> One sentence in the chat, and the agent drew the whole flow, branches included, then checked its own layout. What it draws is ordinary shapes, so the person renames two steps in their own words, and the agent's next turn works from that wording.</span><a href="tour.html#draw-with-an-agent">Draw with an agent ↗</a></p>
          </div>
          <p class="tc-proof" style="padding: 0 18px 14px;">Recorded from a running toucan: the person's part is real mouse and keyboard input in the browser, and the agent's part is real turns of the built-in Codex chat (<a href="https://github.com/lavallee/toucan/blob/main/scripts/capture-spectrum.mjs">capture script</a>).</p>
        </section>
      </header>
    </div>
  </div>

  <div class="adm-main">
    <div class="adm-wrap">

      <section class="adm-section" id="why">
        <h2>Why not just tldraw and an MCP server?</h2>
        <p class="adm-section-lead">You can get an agent drawing on a canvas in an afternoon. The hard part is what happens on the second turn, after a person has touched the drawing. That's what toucan is built around.</p>
        <div class="tc-why">
          <ul class="adm-rows tc-rows">
            <li class="adm-row">
              <h3>The agent redraws; your edits stay.</h3>
              <p>Agents describe diagrams as data with stable keys, and <code>toucan draw</code> merges by key. A box you moved stays where you put it, your wording survives, and nothing is deleted unless the agent explicitly asks to prune.</p>
            </li>
            <li class="adm-row">
              <h3>Diagrams come out readable.</h3>
              <p>Auto-layout (ELK), 34 templates from flowchart to story map, and a <code>check-diagram</code> routine that scores a drawing out of 100 and names the overlaps and crossings to fix, so the agent can check its own work.</p>
            </li>
            <li class="adm-row">
              <h3>One canvas, every way in.</h3>
              <p>Browser tabs, the <code>toucan</code> CLI, the MCP server and the built-in chat all edit the same local file live. Each side hears what the other did: the agent sees your selection, your renames and your notes between its steps.</p>
            </li>
            <li class="adm-row">
              <h3>Nothing lands without you, if you'd rather.</h3>
              <p>Ask for a proposal and the agent's changes arrive dashed, with Accept and Reject. Every agent action is one undo step, and every canvas keeps versions you can step through and restore.</p>
            </li>
            <li class="adm-row">
              <h3>Talk on the drawing, not about it.</h3>
              <p>Sticky notes the agent answers in place, and comment threads pinned to shapes or regions, each worked by its own agent in parallel.</p>
            </li>
            <li class="adm-row">
              <h3>Your files, either engine, any format.</h3>
              <p>Canvases are plain <code>.json</code> or <code>.excalidraw</code> files on your disk. Switch a canvas between tldraw and Excalidraw with keys intact; bring Mermaid, JSON Canvas, Excalidraw or OCIF in, and take SVG, PNG and the same formats out.</p>
            </li>
          </ul>
          <figure>
            <video data-demo loop muted playsinline preload="none" width="1600" height="900" poster="assets/demos/mcp-app.poster.png" src="assets/demos/mcp-app.mp4" aria-label="An agent draws a release pipeline with toucan_draw and the canvas appears in the chat; a person renames a step in toucan, the view in the chat updates, and the agent builds on the rename"></video>
            <button class="tc-media-btn" type="button" data-toggle-video style="color: var(--muted); border-color: var(--rule);">Play</button>
            <figcaption>Over MCP: the agent draws a release pipeline, the canvas appears in the chat, a person renames a step in their browser, and the agent's next call is told exactly what changed and keeps the new wording.</figcaption>
          </figure>
        </div>

        <div class="adm-source tc-alt">
          <strong>When something else is the better fit.</strong> We'd rather you pick the right tool:
          <dl>
            <dt><a href="https://tldraw.dev/blog/tldraw-mcp-app">tldraw's MCP App</a></dt>
            <dd>A quick sketch inside a chat, with nothing to install. toucan is for canvases you keep, as files, and come back to.</dd>
            <dt><a href="https://tldraw.dev/blog/tldraw-offline">tldraw offline</a></dt>
            <dd>A free local tldraw desktop app that agents can script. Use it if you want tldraw alone, from one vendor, without a CLI or MCP layer.</dd>
            <dt><a href="https://github.com/yctimlin/mcp_excalidraw">mcp_excalidraw</a></dt>
            <dd>A mature MIT Excalidraw MCP server with live sync. Use it if Excalidraw over MCP is all you need.</dd>
            <dt>Figma or Miro MCP</dt>
            <dd>If your team already works on those boards, stay where your collaborators and permissions are.</dd>
            <dt>Mermaid in Markdown</dt>
            <dd>For a three-box diagram that lives in a README, a text fence is lighter than any canvas. <a href="vs-mermaid.html">Full comparison →</a></dd>
          </dl>
          <p style="margin: 12px 0 0;">toucan needs Node 22+ and runs a small local server. Its own code is MIT; the tldraw engine has its own licence terms for production use, and Excalidraw is MIT.</p>
        </div>
      </section>

      <section class="adm-section" id="jobs">
        <h2>What people use it for</h2>
        <p class="adm-section-lead">The same canvas carries a lot of different work. Three jobs it does every day:</p>
        <div class="tc-jobs">
          <article class="tc-job" id="explain">
            <div>
              <h3>Explain a system</h3>
              <p>Ask the agent to draw how a repo, a service or a process fits together, then point at what's wrong.</p>
              <ul>
                <li>Systems maps, flowcharts, sequences and story maps from <a href="gallery.html">34 templates</a></li>
                <li>Click a box for its details; zoom out and dense parts simplify</li>
                <li>Bulk <code>arrange</code>: align, distribute, stack and pack <span class="tc-new">0.29</span></li>
                <li>Compact spatial-context packets, so agents read the layout as well as the text <span class="tc-new">0.29</span></li>
              </ul>
              <a href="explorer.html?map=shop&amp;mode=agent">See this map as your agent reads it →</a> · <a href="tour.html">Canvas guide</a>
            </div>
            <figure>
              <img src="assets/tour/system-overview.png" width="2100" height="1290" loading="lazy" alt="An online shop drawn as a system diagram on a toucan canvas: clients, edge, buying, running the shop and data, with numbered connections between them.">
              <figcaption>A 17-part online shop, zoomed out: each frame folds into a summary of its parts.</figcaption>
            </figure>
          </article>

          <article class="tc-job" id="review">
            <div>
              <h3>Review what you built</h3>
              <p>Put screenshots of your app on the canvas, pin feedback to the exact control, and let the agent reply with the next revision beside the first.</p>
              <ul>
                <li>Screenshot review with before and after on one thread</li>
                <li>Review matrix: every route at phone and desktop width, diffed between builds <span class="tc-new">0.30</span></li>
                <li>Live preview frames of your local dev server, and sandboxed HTML prototypes you can annotate <span class="tc-new">0.31</span></li>
                <li>Voting dots and a review timer when several people weigh in <span class="tc-new">0.32</span></li>
              </ul>
              <a href="use-cases.html#revise-the-episode-s-listening-button">See a worked review →</a>
            </div>
            <figure>
              <img src="assets/use-cases/radio-review.png" width="1440" height="925" loading="lazy" alt="Screenshot review on a toucan canvas: the first revision of an episode page with a Listen button beside the revision with a Play the episode button and an 18-minute running time.">
              <figcaption>Before and after on one review: the producer's revision answers the note pinned to the original button.</figcaption>
            </figure>
          </article>

          <article class="tc-job" id="plan">
            <div>
              <h3>Plan the work</h3>
              <p>Bind a canvas to a plan kept elsewhere and see it as a board, timeline or dependency graph. Drag a card and the plan file changes too.</p>
              <ul>
                <li>Board, gantt, timeline, dependency and table views of one system of record</li>
                <li>Turn a cluster of sticky notes into tasks or a spec beside it <span class="tc-new">0.29</span></li>
                <li>Paste HTML or a DOM snapshot and get editable shapes <span class="tc-new">0.32</span></li>
                <li>Named versions you can step through and restore</li>
              </ul>
              <a href="use-cases.html#track-a-website-relaunch">See a relaunch board →</a>
            </div>
            <figure>
              <img src="assets/use-cases/relaunch-board.png" width="1440" height="900" loading="lazy" alt="Website relaunch tasks in four toucan board columns: To do, In progress, In review, and Done.">
              <figcaption>A website relaunch board bound to a local plan file. Moving a card to In review updates that file.</figcaption>
            </figure>
          </article>
        </div>
        <p style="margin-top: 28px;">That's a slice. <a href="features.html">All 81 features, with where to find each one →</a></p>
      </section>

      <section class="adm-section" id="start">
        <div class="tc-close">
          <h2>Start with your agent</h2>
          <div class="tc-prompt">
            <p id="agent-prompt-2">Install toucan from https://github.com/lavallee/toucan and draw how this project fits together.</p>
            <button class="adm-copy-btn" type="button" data-copy-from="agent-prompt-2">Copy</button>
          </div>
          <div class="adm-cmdbar" aria-label="Or install it yourself">
            <span class="adm-prompt" aria-hidden="true">$</span>
            <code>curl -fsSL https://github.com/lavallee/toucan/releases/latest/download/install.sh | sh</code>
            <button class="adm-copy-btn" type="button" data-copy="curl -fsSL https://github.com/lavallee/toucan/releases/latest/download/install.sh | sh">Copy</button>
          </div>
          <p class="tc-or" style="margin:0;">Needs Node 22+. Claude Code: <code>/plugin install toucan@lyra-forge</code> after adding the <code>lyra-forge/marketplace</code> marketplace. The <code>toucan</code> package on the npm registry is someone else's; use the installer.</p>
          <nav class="tc-routes" aria-label="Where to go next">
            <div>
              <h3>Try it</h3>
              <ul>
                <li><a href="quickstart.html">Quick start</a></li>
                <li><a href="explorer.html">Explore a sample canvas (read-only)</a></li>
                <li><a href="use-cases.html">Worked examples</a></li>
              </ul>
            </div>
            <div>
              <h3>Learn it</h3>
              <ul>
                <li><a href="tour.html">Canvas guide</a></li>
                <li><a href="gallery.html">Diagram templates</a></li>
                <li><a href="how-it-works.html">How it works</a></li>
              </ul>
            </div>
            <div>
              <h3>Look it up</h3>
              <ul>
                <li><a href="agents.html">Agent CLI and MCP reference</a></li>
                <li><a href="features.html">Feature index</a></li>
                <li><a href="extending.html">Extending toucan</a></li>
              </ul>
            </div>
          </nav>
        </div>
      </section>

    </div>
  </div>

  <footer class="adm-footer" aria-label="Lyra Forge OSS family">
    <div class="adm-wrap">
      <div class="adm-footer-top">
        <a class="adm-footer-brand" href="https://lyra-forge.com">
          <img src="assets/lyra-forge-favicon.svg" alt="" width="24" height="24">
          <span>Lyra Forge OSS</span>
        </a>
        <ul class="adm-siblings" aria-label="Tier 1 open source tools">
          <li><a href="https://lavallee.github.io/somm/">somm</a></li>
          <li><a href="https://lavallee.github.io/milton/">milton</a></li>
          <li><a href="https://lavallee.github.io/vizier/">vizier</a></li>
          <li><a href="https://lavallee.github.io/artoo/">artoo</a></li>
          <li><a href="https://lavallee.github.io/daymark/">daymark</a></li>
          <li><a href="https://lavallee.github.io/spindle/">spindle</a></li>
          <li><a href="https://lavallee.github.io/toucan/" aria-current="page">toucan</a></li>
          <li><a href="https://lavallee.github.io/flip/">flip</a></li>
          <li><a href="https://lavallee.github.io/yoinker/">yoinker</a></li>
          <li><a href="https://lavallee.github.io/leyline/">leyline</a></li>
        </ul>
      </div>
      <div class="adm-footer-meta">
        <span>MIT License (dependencies licensed separately, including tldraw SDK) · Built by <a href="https://github.com/lavallee">Marc Lavallee</a></span>
        <span>
          <a href="https://lyra-forge.com">lyra-forge.com</a> ·
          <a href="https://lavallee.github.io/">lavallee.github.io</a> ·
          <a href="https://github.com/lavallee/toucan">GitHub</a> ·
          <a href="llms.txt">llms.txt</a>
        </span>
      </div>
    </div>
  </footer>
</div>
<script>
(function () {
  var root = document.documentElement;
  var btn = document.getElementById("theme-toggle");
  var saved = null;
  try { saved = localStorage.getItem("adm-theme"); } catch (e) {}
  if (saved === "dark") { root.setAttribute("data-theme", "dark"); btn.textContent = "Day"; }
  if (btn) {
    btn.addEventListener("click", function () {
      var dark = root.getAttribute("data-theme") === "dark";
      if (dark) root.removeAttribute("data-theme"); else root.setAttribute("data-theme", "dark");
      btn.textContent = dark ? "Night" : "Day";
      try { localStorage.setItem("adm-theme", dark ? "light" : "dark"); } catch (e) {}
    });
  }

  function copy(button, text) {
    if (!navigator.clipboard || !navigator.clipboard.writeText) return;
    navigator.clipboard.writeText(text).then(function () {
      var prev = button.textContent;
      button.textContent = "Copied";
      setTimeout(function () { button.textContent = prev; }, 1400);
    });
  }
  document.querySelectorAll("[data-copy]").forEach(function (b) {
    b.addEventListener("click", function () { copy(b, b.getAttribute("data-copy")); });
  });
  document.querySelectorAll("[data-copy-from]").forEach(function (b) {
    b.addEventListener("click", function () { copy(b, document.getElementById(b.getAttribute("data-copy-from")).textContent.trim()); });
  });

  // Videos: play while visible, pause when not, respect a manual pause and reduced motion.
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var videos = Array.prototype.slice.call(document.querySelectorAll("video[data-demo]"));
  function label(v) {
    var b = v.parentNode.querySelector("[data-toggle-video]");
    if (b) b.textContent = v.paused ? "Play" : "Pause";
  }
  function visible(v) { return !v.closest("[hidden]") && v.getBoundingClientRect().bottom > 0 && v.getBoundingClientRect().top < window.innerHeight; }
  function sync(v) {
    if (still || v.dataset.held === "1" || !visible(v) || document.hidden) { if (!v.paused) v.pause(); }
    else if (v.paused) { v.play().catch(function () {}); }
    label(v);
  }
  videos.forEach(function (v) {
    v.addEventListener("play", function () { label(v); });
    v.addEventListener("pause", function () { label(v); });
    var b = v.parentNode.querySelector("[data-toggle-video]");
    if (b) b.addEventListener("click", function () {
      if (v.paused) { v.dataset.held = "0"; v.play().catch(function () {}); }
      else { v.dataset.held = "1"; v.pause(); }
    });
    label(v);
  });
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function () { videos.forEach(sync); }, { threshold: [0, 0.25] });
    videos.forEach(function (v) { io.observe(v); });
  }
  document.addEventListener("visibilitychange", function () { videos.forEach(sync); });

  // The spectrum: three stops, each with its own steps.
  var stops = Array.prototype.slice.call(document.querySelectorAll(".tc-stop"));
  function choose(stop, focus) {
    stops.forEach(function (s) {
      var on = s === stop;
      s.setAttribute("aria-selected", on ? "true" : "false");
      s.tabIndex = on ? 0 : -1;
      document.getElementById(s.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) stop.focus();
    videos.forEach(sync);
  }
  stops.forEach(function (s, i) {
    s.addEventListener("click", function () { choose(s); });
    s.addEventListener("keydown", function (e) {
      var d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      choose(stops[(i + d + stops.length) % stops.length], true);
    });
  });
  document.querySelectorAll(".tc-steps").forEach(function (group) {
    var panel = group.closest(".tc-panel");
    group.querySelectorAll(".tc-step").forEach(function (b) {
      b.addEventListener("click", function () {
        group.querySelectorAll(".tc-step").forEach(function (o) { o.setAttribute("aria-pressed", o === b ? "true" : "false"); });
        panel.querySelectorAll("img[data-step]").forEach(function (img) { img.hidden = img.getAttribute("data-step") !== b.getAttribute("data-show"); });
      });
    });
  });
})();
</script>
:::
