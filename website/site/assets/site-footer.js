// Shared Lyra Forge OSS Admiralty footer for collection pages and the explorer toolbar menu.
(() => {
  const footer = document.createElement('footer')
  footer.className = 'toucan-footer'
  footer.innerHTML = `
    <div class="footer-inner">
      <section><h2>Lyra Forge OSS · toucan</h2>
        <p>Toucan’s original code and documentation are released under the <a href="https://github.com/lavallee/toucan/blob/main/LICENSE">MIT License</a>. Dependencies are licensed separately by their respective owners, including the <a href="https://tldraw.dev/community/license">tldraw SDK</a>.</p>
        <p><a href="https://lyra-forge.com">lyra-forge.com</a> · <a href="https://lavallee.github.io/">lavallee.github.io</a> · <a href="https://github.com/lavallee/toucan">GitHub</a> · <a href="llms.txt">llms.txt</a></p>
      </section>
      <nav aria-label="Tier 1 open source tools"><h2>Lyra Forge OSS family</h2>
        <a href="https://lavallee.github.io/somm/">somm</a>
        <a href="https://lavallee.github.io/milton/">milton</a>
        <a href="https://lavallee.github.io/vizier/">vizier</a>
        <a href="https://lavallee.github.io/artoo/">artoo</a>
        <a href="https://lavallee.github.io/daymark/">daymark</a>
        <a href="https://lavallee.github.io/spindle/">spindle</a>
        <a href="https://lavallee.github.io/toucan/" aria-current="page">toucan</a>
        <a href="https://lavallee.github.io/flip/">flip</a>
        <a href="https://lavallee.github.io/yoinker/">yoinker</a>
        <a href="https://lavallee.github.io/leyline/">leyline</a>
      </nav>
    </div>`
  const explorer = document.querySelector('.bar .maps')
  if (explorer) {
    const menu = document.createElement('details')
    menu.className = 'explorer-links'
    const toggle = document.createElement('summary')
    toggle.textContent = 'About'
    menu.append(toggle, footer)
    explorer.parentElement.append(menu)
    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { menu.open = false; toggle.focus() }
    })
  } else document.body.append(footer)
})()
