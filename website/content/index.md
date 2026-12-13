---
label: Home
description: An infinite canvas in the browser (tldraw or Excalidraw) that you edit by hand while agents edit it beside you through a CLI, MCP server, and built-in chat.
image: https://lavallee.github.io/toucan/assets/use-cases/river-rundown.png
image_alt: An illustrated broadcast rundown for Sounds from the river on a toucan canvas.
---
# Share a live canvas with your agents.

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
  .toucan-adm-home .adm-panel-meta { font: 500 12px/1.2 var(--data); color: var(--mist); }
  .toucan-adm-home .adm-panel-body [hidden] { display: none; }
  .toucan-adm-home .adm-panel-media { margin: 0; }
  .toucan-adm-home .adm-panel-media video,
  .toucan-adm-home .adm-panel-media img {
    width: 100%;
    height: auto;
    max-height: 460px;
    object-fit: contain;
    border-radius: 3px;
    background: var(--night);
    border: 1px solid var(--rule-d);
  }
  .toucan-adm-home .adm-panel-media figcaption {
    margin-top: 10px;
    font-size: 13.5px;
    color: var(--mist);
    display: flex;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .toucan-adm-home .adm-panel-media figcaption a { color: var(--white); }
  .toucan-adm-home .adm-panel pre { border-left: 0; }
  .toucan-adm-home .adm-hero-band code { color: var(--white); background: var(--night); padding: 1px 5px; border-radius: 3px; }
  .toucan-adm-home .adm-hero-band .adm-cmdbar code,
  .toucan-adm-home .adm-panel pre code { background: transparent; padding: 0; color: var(--white); }
  .toucan-adm-home .adm-main code { color: var(--ink); background: var(--surface-tint); padding: 1px 5px; border-radius: 3px; }
  .toucan-adm-home .adm-main .adm-source code { color: var(--ink); background: var(--surface); padding: 1px 5px; border-radius: 3px; }
  .toucan-adm-home .adm-panel pre .hl-cmd { color: var(--magenta-d); }
  .toucan-adm-home .adm-panel pre .hl-dim { color: var(--mist); }
  .toucan-adm-home .adm-actor-legend { display: inline-flex; gap: 12px; margin-left: 8px; font: 500 12px/1.2 var(--data); }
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
          <span class="adm-ver"><a data-release href="https://github.com/lavallee/toucan/releases/tag/v0.26.0">Toucan v0.26.0</a></span>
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
        <p class="adm-eyebrow">Lyra Forge OSS · Local Live Canvas for People &amp; Coding Agents</p>
        <h1>Share a live canvas with your agents.</h1>
        <p class="adm-lede">An infinite canvas in your browser (tldraw or Excalidraw) that you edit by hand while agents draw, read, and review beside you through the <code>toucan</code> CLI, MCP server, and built-in chat.</p>

        <div class="adm-cta-row">
          <div class="adm-cmdbar">
            <span class="adm-prompt" aria-hidden="true">$</span>
            <code id="cmd-install">curl -fsSL https://github.com/lavallee/toucan/releases/latest/download/install.sh | sh</code>
            <button class="adm-copy-btn" type="button" data-copy="curl -fsSL https://github.com/lavallee/toucan/releases/latest/download/install.sh | sh">Copy</button>
          </div>
          <a class="adm-btn-primary" href="explorer.html">Open interactive explorer →</a>
          <a class="adm-btn-ghost" href="quickstart.html">Quick start</a>
        </div>

        <div class="adm-panel" aria-label="Interactive toucan canvas and CLI proof">
          <div class="adm-panel-bar">
            <div class="adm-tabs" role="tablist" aria-label="Toucan proof tabs">
              <button class="adm-tab" role="tab" aria-selected="true" aria-controls="tab-rundown" id="btn-rundown" type="button">Live rundown</button>
              <button class="adm-tab" role="tab" aria-selected="false" aria-controls="tab-coedit" id="btn-coedit" type="button">Co-edit with agent</button>
              <button class="adm-tab" role="tab" aria-selected="false" aria-controls="tab-cli" id="btn-cli" type="button">CLI &amp; MCP</button>
            </div>
            <span class="adm-panel-meta">Runs locally on Node 22+ · <a href="explorer.html" style="color:var(--white);">Try in browser ↗</a></span>
          </div>
          <div class="adm-panel-body">
            <div id="tab-rundown" role="tabpanel" aria-labelledby="btn-rundown">
              <figure class="adm-panel-media">
                <video autoplay loop muted playsinline preload="metadata" width="1280" height="800" poster="assets/use-cases/river-rundown.png" src="assets/use-cases/river-rundown.mp4" aria-label="The ferry interview gets a shorter cut and the episode fits its broadcast slot"></video>
                <figcaption>
                  <span><strong>Twenty minutes of tape. Eighteen minutes on air.</strong> A two-minute cut to the ferry interview brings the radio show in on time.</span>
                  <a href="use-cases.html#cut-a-radio-episode">See the edit ↗</a>
                </figcaption>
              </figure>
            </div>
            <div id="tab-coedit" role="tabpanel" aria-labelledby="btn-coedit" hidden>
              <figure class="adm-panel-media">
                <video loop muted playsinline preload="none" width="1280" height="800" poster="assets/demos/agents-notice.jpg" src="assets/demos/agents-notice.mp4" aria-label="Sam renames a step while Codex adds a branch to the same sign-up diagram"></video>
                <figcaption>
                  <span><strong>Keep editing while it draws.</strong> Rename a box by hand; the agent's next draw sees your exact wording and builds on it.</span>
                  <a href="tour.html#draw-with-an-agent">Canvas guide ↗</a>
                </figcaption>
              </figure>
            </div>
            <div id="tab-cli" role="tabpanel" aria-labelledby="btn-cli" hidden>
<pre><span class="hl-dim"># Start a local canvas in any project (Node 22+)</span>
<span class="hl-cmd">$ toucan init --open</span>

<span class="hl-dim"># Describe a diagram as data and merge by stable keys</span>
<span class="hl-cmd">$ toucan new shop --template system-design --canvas-format system --title "Online shop"</span>
<span class="hl-cmd">$ toucan --canvas shop show checkout</span>
<span class="hl-cmd">$ toucan --canvas shop export shop.svg</span>

<span class="hl-dim"># Or drive the exact same surface over MCP (Claude Code, Codex, MCP Apps)</span>
<span class="hl-cmd">toucan_project_canvas({ name: "shop", template: "system-design" })</span>
<span class="hl-cmd">toucan_describe({ canvas: "shop" })</span></pre>
            </div>
          </div>
        </div>
      </header>
    </div>
  </div>

  <div class="adm-main">
    <div class="adm-wrap">

      <section class="adm-section" id="workflow">
        <h2>
          Built for shared human and agent work
          <span class="adm-actor-legend" aria-label="Actor legend">
            <span class="adm-st adm-st-person">Person</span>
            <span class="adm-st adm-st-agent">Agent</span>
          </span>
        </h2>
        <p class="adm-section-lead">A small local Node server keeps every browser tab, terminal CLI call, and MCP host synchronized over one file-backed canvas.</p>
        <ul class="adm-rows">
          <li class="adm-row">
            <h3>Co-edit without clobbering</h3>
            <p><span class="adm-st adm-st-person">You</span> rename shapes, drag layouts, and pin sticky notes while <span class="adm-st adm-st-agent">your agent</span> merges structured diagrams by key via <code>toucan draw -</code>. Your edits stay intact and the agent reads them back on its next turn.</p>
          </li>
          <li class="adm-row">
            <h3>Parallel comment threads</h3>
            <p>Select a shape or region and ask a question right on the diagram. Multiple agents can work separate threads on the same canvas simultaneously, each anchored to the exact nodes it is answering.</p>
          </li>
          <li class="adm-row">
            <h3>Canvas inside MCP chat</h3>
            <p>Run <code>toucan mcp</code> in an MCP Apps host or install the Claude Code / Codex plugin (<code>toucan@lyra-forge</code>). The live canvas appears directly in chat and stays in sync with your browser tab.</p>
          </li>
          <li class="adm-row">
            <h3>Pinned screenshot review</h3>
            <p>Drop UI screenshots onto the canvas, pin notes to exact controls, and keep before/after revisions attached to the same thread so nothing gets lost in scrollback.</p>
          </li>
          <li class="adm-row">
            <h3>File-backed plans &amp; history</h3>
            <p>Canvases persist as plain <code>.json</code> or <code>.excalidraw</code> files with named revisions you can inspect read-only or restore with one undo. Drag a task card from <code>doing</code> to <code>review</code> and the backing plan file updates too.</p>
          </li>
          <li class="adm-row">
            <h3>Reusable routines &amp; SVG export</h3>
            <p>Save working layout cleanups to the Routines menu (backed by <code>&lt;name&gt;.scripts/*.js</code>), run them with one undo, and export crisp SVG or PNG spreads off the canvas.</p>
          </li>
        </ul>
        <div class="adm-source">
          <strong>Install note:</strong> Use the release installer above (or <code>npm install -g https://github.com/lavallee/toucan/releases/latest/download/toucan.tgz &amp;&amp; toucan setup</code>). Do <em>not</em> run <code>npm install toucan</code>—that name on npm is an unrelated package.
        </div>
      </section>

      <section class="adm-section" id="compare">
        <h2>Where toucan fits — and trade-offs</h2>
        <p class="adm-section-lead">Choose the right visual surface for the job. <code>toucan</code> is built for iterative human-plus-agent work on local files.</p>
        <div class="adm-table-wrap">
          <table class="adm-table">
            <thead>
              <tr>
                <th>Dimension</th>
                <th>toucan</th>
                <th>Cloud whiteboard</th>
                <th>Mermaid in Markdown</th>
                <th>Chat-only agent</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Who edits live</td>
                <td>Human in browser + agent via CLI/MCP simultaneously</td>
                <td>Humans; agents lack direct spatial read/write</td>
                <td>Text only; no direct hand drag or sticky notes</td>
                <td>Agent emits prose or static images</td>
              </tr>
              <tr>
                <td>Storage &amp; privacy</td>
                <td>Local <code>.json</code> / <code>.excalidraw</code> files on your machine</td>
                <td>Vendor cloud account and sync lock-in</td>
                <td>Plain text in Git</td>
                <td>Ephemeral chat transcript</td>
              </tr>
              <tr>
                <td>Spatial review &amp; threads</td>
                <td>Shape-anchored threads + pinned screenshot review</td>
                <td>Human comments only</td>
                <td>Line comments in PRs</td>
                <td>No spatial anchor</td>
              </tr>
              <tr>
                <td>Export &amp; portability</td>
                <td>SVG, PNG, Mermaid, JSON Canvas, Excalidraw</td>
                <td>Proprietary board format + image export</td>
                <td>Rendered at doc build time</td>
                <td>Copy/paste text</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="adm-source">
          <strong>The honest case against:</strong> <code>toucan</code> requires a local Node 22+ server process, so it is heavier than a three-line Mermaid fence in a README. Toucan's own code is MIT licensed, while the optional tldraw canvas engine carries its own SDK license separately (Excalidraw is MIT). And a shared canvas makes bad diagrams visible faster—it still takes human judgment to edit them down. <a href="vs-mermaid.html">Read the full comparison: Toucan vs. Mermaid, Excalidraw, tldraw &amp; D2 →</a>
        </div>
      </section>

      <section class="adm-section" id="guides">
        <h2>Explore the documentation</h2>
        <ul class="adm-rows">
          <li class="adm-row">
            <h3><a href="explorer.html">Interactive explorer</a></h3>
            <p>Pan, zoom, click nodes, inspect reproducible CLI/MCP commands, and share any view via serverless <code>#state=</code> URLs right in your browser.</p>
          </li>
          <li class="adm-row">
            <h3><a href="quickstart.html">Quick start</a></h3>
            <p>Install on Node 22+, connect Claude Code or Codex, and open your first canvas in under two minutes.</p>
          </li>
          <li class="adm-row">
            <h3><a href="tour.html">Canvas guide</a> &amp; <a href="use-cases.html">worked examples</a></h3>
            <p>Walk through live co-editing, parallel comment threads, screenshot reviews, broadcast rundowns, and episode boards.</p>
          </li>
          <li class="adm-row">
            <h3><a href="gallery.html">Templates</a>, <a href="agents.html">agent CLI reference</a> &amp; <a href="vs-mermaid.html">tool comparison</a></h3>
            <p>Browse structured diagram templates, look up every <code>toucan</code> CLI command and MCP tool, or compare Toucan vs. Mermaid, Excalidraw, tldraw, and D2.</p>
          </li>
        </ul>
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
      if (dark) {
        root.removeAttribute("data-theme");
        btn.textContent = "Night";
        try { localStorage.setItem("adm-theme", "light"); } catch (e) {}
      } else {
        root.setAttribute("data-theme", "dark");
        btn.textContent = "Day";
        try { localStorage.setItem("adm-theme", "dark"); } catch (e) {}
      }
    });
  }

  document.querySelectorAll("[data-copy]").forEach(function (copyBtn) {
    copyBtn.addEventListener("click", function () {
      var text = copyBtn.getAttribute("data-copy");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          var prev = copyBtn.textContent;
          copyBtn.textContent = "Copied";
          setTimeout(function () { copyBtn.textContent = prev; }, 1400);
        });
      }
    });
  });

  var tabs = document.querySelectorAll(".adm-tab");
  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      tabs.forEach(function (t) {
        t.setAttribute("aria-selected", "false");
        var panel = document.getElementById(t.getAttribute("aria-controls"));
        if (panel) {
          panel.hidden = true;
          var vid = panel.querySelector("video");
          if (vid && !vid.paused) vid.pause();
        }
      });
      tab.setAttribute("aria-selected", "true");
      var target = document.getElementById(tab.getAttribute("aria-controls"));
      if (target) {
        target.hidden = false;
        var vid = target.querySelector("video");
        if (vid) vid.play().catch(function () {});
      }
    });
  });
})();
</script>
:::
