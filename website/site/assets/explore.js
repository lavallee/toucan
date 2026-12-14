// A static copy of a toucan canvas: tldraw's own SVG, with the details and walking the app would show. See scripts/build-docs.mjs.
(() => {
	const maps = window.TOUCAN_MAPS ?? {}
	const order = ['shop', 'odyssey', 'meditations'].filter((id) => maps[id])
	const $ = (id) => document.getElementById(id)
	const stage = $('stage'), world = $('world'), mark = $('mark'), card = $('card')
	const cmdPanel = $('cmd-panel'), cmdCode = $('cmd-code'), hint = $('hint')
	const coeditPanel = $('coedit-panel'), coeditBtn = $('sim-coedit')
	const params = new URLSearchParams(location.search)
	let map, nodes, selected = null, mode = 'cli'
	let cam = { x: 0, y: 0, z: 1 }, bounds = null, offset = { x: 0, y: 0 }, labels = []
	let coedit = { state: 'idle', timers: [], layer: null, anchor: null, origNext: null, node: null }

	// Serverless #state= URL-hash encoding/decoding (URL-safe base64 UTF-8 JSON, zero deps).
	const encodeState = (obj) => {
		const bytes = new TextEncoder().encode(JSON.stringify(obj))
		let bin = ''
		for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
		return `#state=${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
	}
	const decodeState = (hash) => {
		if (!hash || !hash.includes('state=')) return null
		const raw = new URLSearchParams(hash.replace(/^#/, '')).get('state')
		if (!raw) return null
		try {
			const b64 = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4)
			const bin = atob(b64)
			const bytes = new Uint8Array(bin.length)
			for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
			return JSON.parse(new TextDecoder().decode(bytes))
		} catch {
			return null
		}
	}
	window.TOUCAN_PLAYGROUND = { encodeState, decodeState }

	// What to run to make the same canvas locally. Every line was checked against the CLI and MCP tool list;
	// `say --at` points people at a box, and needs the canvas open in a tab, hence `open`.
	const recipe = (canvas, make, extra = [], mcpMake = []) => ({
		cli: (box) => [...make, `toucan open ${canvas}`, ...extra, box ? `toucan --canvas ${canvas} say "Look here" --at ${box}` : `toucan --canvas ${canvas} export ${canvas}.svg`].join('\n'),
		mcp: (box) => [
			`toucan_open({ canvas: "${canvas}" })`,
			...mcpMake,
			box ? `toucan_summary({ canvas: "${canvas}" })  // the box is key ${JSON.stringify(box)}` : `toucan_describe({ canvas: "${canvas}" })`,
		].join('\n'),
	})
	const RECIPES = {
		odyssey: recipe('odyssey', ['toucan new odyssey --from examples/odyssey.tg.json --canvas-format story --title "The Odyssey"'], [], ['toucan_import({ canvas: "odyssey", format: "tg", content: /* examples/odyssey.tg.json */ })']),
		meditations: recipe('meditations', ['toucan new meditations --from examples/meditations.tg.json --canvas-format ideas --title "Meditations"'], [], ['toucan_import({ canvas: "meditations", format: "tg", content: /* examples/meditations.tg.json */ })']),
		shop: recipe('shop', ['toucan new shop --title "An online shop" --canvas-format system'], ['toucan --canvas shop draw examples/online-shop.json', 'toucan --canvas shop routine run clean-up'], ['toucan_draw({ canvas: "shop", spec: /* examples/online-shop.json */ })', 'toucan_run_routine({ canvas: "shop", name: "clean-up" })']),
	}

	const COEDIT_DEMOS = {
		shop: {
			anchorKey: 'payments',
			edgeLabel: 'scores risk',
			node: {
				key: 'fraud',
				text: 'Fraud check',
				detail: 'Proposed by agent: scores card velocity and device signals before capture, blocking high-risk orders without slowing normal checkout.',
				x: 1100,
				y: 400,
				w: 200,
				h: 70,
			},
			cli: [
				'printf \'payments -->|scores risk| fraud[Fraud check]\\n\' | \\',
				'  toucan --canvas shop import - --format mermaid --propose --label "Propose fraud check"',
			].join('\n'),
			mcp: JSON.stringify({
				tool: 'toucan_import',
				arguments: {
					canvas: 'shop',
					format: 'mermaid',
					propose: true,
					label: 'Propose fraud check',
					content: 'payments -->|scores risk| fraud[Fraud check]',
				},
			}, null, 2),
		},
		odyssey: {
			anchorKey: 'peace',
			edgeLabel: 'seals truce',
			node: {
				key: 'oath',
				text: "Athena's oath\nPostscript",
				detail: 'Proposed by agent: Athena binds Ithaca and the suitors’ kin to a lasting truce so the poem closes on civic order rather than blood feud.',
				x: 1800,
				y: 2430,
				w: 400,
				h: 150,
			},
			cli: [
				'printf \'peace -->|seals truce| oath[Athena\\x27s oath]\\n\' | \\',
				'  toucan --canvas odyssey import - --format mermaid --propose --label "Propose postscript"',
			].join('\n'),
			mcp: JSON.stringify({
				tool: 'toucan_import',
				arguments: {
					canvas: 'odyssey',
					format: 'mermaid',
					propose: true,
					label: 'Propose postscript',
					content: "peace -->|seals truce| oath[Athena's oath]",
				},
			}, null, 2),
		},
		meditations: {
			anchorKey: 'm-xii-36',
			edgeLabel: 'links to Book I',
			node: {
				key: 'm-coda',
				text: 'Return to the work\nAgent note',
				detail: 'Proposed by agent: cross-references XII.36 back to the opening gratitude ledger in Book I so the notebook reads as a closed daily loop.',
				x: 3340,
				y: 2060,
				w: 250,
				h: 110,
			},
			cli: [
				'printf \'m-xii-36 -->|links to Book I| m-coda[Return to the work]\\n\' | \\',
				'  toucan --canvas meditations import - --format mermaid --propose --label "Propose coda link"',
			].join('\n'),
			mcp: JSON.stringify({
				tool: 'toucan_import',
				arguments: {
					canvas: 'meditations',
					format: 'mermaid',
					propose: true,
					label: 'Propose coda link',
					content: 'm-xii-36 -->|links to Book I| m-coda[Return to the work]',
				},
			}, null, 2),
		},
	}

	const syncUrl = () => {
		if (!map) return
		const state = { map: map.id }
		if (selected && !selected.synthetic) state.box = selected.key
		if (mode !== 'cli') state.mode = mode
		history.replaceState(null, '', `${location.pathname}${encodeState(state)}`)
	}
	const renderCmd = () => {
		if (!map || !cmdCode) return
		const recipe = RECIPES[map.id] ?? RECIPES.odyssey
		const note = $('cmd-note')
		if (mode === 'agent') {
			// The canvas's own words for itself: `toucan describe`, captured from the real canvas when the site was built.
			cmdCode.textContent = map.describe ?? '(not captured for this map)'
			if (note) note.innerHTML = 'From <code>toucan describe</code> on the real canvas'
		} else {
			cmdCode.textContent = recipe[mode](selected?.key ?? null)
			if (note) note.innerHTML = 'Reproduce locally or share this exact view via <code>#state=</code>'
		}
		for (const b of document.querySelectorAll('.cmd-tabs button')) {
			b.setAttribute('aria-selected', String(b.dataset.mode === mode))
		}
		if (hint && cmdPanel) hint.classList.toggle('shifted', !cmdPanel.hidden)
	}

	const apply = () => {
		world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`
		// Frame names stay readable at any zoom, as they do in the app.
		for (const { el, f } of labels) el.style.transform = `translate(${cam.x + (f.x - offset.x) * cam.z}px, ${cam.y + (f.y - offset.y) * cam.z - 25}px)`
		if (selected) {
			const n = selected
			mark.hidden = false
			mark.style.transform = `translate(${cam.x + (n.x - offset.x) * cam.z - 3}px, ${cam.y + (n.y - offset.y) * cam.z - 3}px)`
			mark.style.width = `${n.w * cam.z + 6}px`
			mark.style.height = `${n.h * cam.z + 6}px`
		} else mark.hidden = true
	}
	const room = () => {
		const r = stage.getBoundingClientRect()
		const side = !card.hidden ? card : coeditPanel && !coeditPanel.hidden ? coeditPanel : null
		const covered = side && innerWidth > 720 ? side.offsetWidth + 28 : 0
		return { w: r.width - covered, h: r.height }
	}
	const fit = () => {
		const r = room()
		const z = Math.min(1, (r.w - 40) / bounds.w, (r.h - 90) / bounds.h)
		// A little high, to clear the controls along the bottom.
		cam = { z, x: (r.w - bounds.w * z) / 2, y: Math.max(20, (r.h - bounds.h * z) / 2 - 24) }
		apply()
	}
	const zoomAt = (factor, px, py) => {
		const z = Math.min(2.5, Math.max(0.1, cam.z * factor))
		cam.x = px - ((px - cam.x) * z) / cam.z
		cam.y = py - ((py - cam.y) * z) / cam.z
		cam.z = z
		apply()
	}
	const centre = (n) => {
		const r = room()
		const z = Math.max(cam.z, Math.min(0.8, (r.w - 80) / (n.w * 2.2)))
		cam = { z, x: r.w / 2 - (n.x - offset.x + n.w / 2) * z, y: r.h / 2 - (n.y - offset.y + n.h / 2) * z }
		world.style.transition = mark.style.transition = 'transform .25s ease'
		apply()
		setTimeout(() => (world.style.transition = mark.style.transition = ''), 280)
	}
	const button = (text, onClick, cls) => {
		const b = document.createElement('button')
		b.type = 'button'
		b.textContent = text
		if (cls) b.className = cls
		b.onclick = onClick
		return b
	}
	const select = (n, { move = true } = {}) => {
		if (n && coeditPanel && !coeditPanel.hidden && coedit.state === 'committed') {
			coeditPanel.hidden = true
		}
		selected = n
		card.hidden = !n
		if (!n) {
			syncUrl()
			renderCmd()
			return apply()
		}
		$('card-title').textContent = n.text
		$('card-detail').textContent = n.detail
		$('card-see').replaceChildren(...n.see.map((s) => {
			const li = document.createElement('li')
			li.append(button(`→ ${s.label || s.text}`, () => go(s.key)))
			return li
		}))
		$('card-walk').replaceChildren(
			...n.prev.map((s) => button(`← ${s.text}`, () => go(s.key), 'prev')),
			...n.next.map((s) => button(`${s.text} →`, () => go(s.key), 'next')),
		)
		syncUrl()
		renderCmd()
		if (move) centre(n)
		else apply()
	}
	const go = (key) => {
		const n = nodes.get(key)
		if (n) select(n)
	}
	const pointOn = (e) => {
		const r = stage.getBoundingClientRect()
		return { x: (e.clientX - r.left - cam.x) / cam.z + offset.x, y: (e.clientY - r.top - cam.y) / cam.z + offset.y }
	}
	const hit = (p) => [...nodes.values()].find((n) => p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h) ?? null

	const clearCoeditTimers = () => {
		for (const t of coedit.timers) clearTimeout(t)
		coedit.timers = []
	}
	const setBeats = (activeBeat, allDone = false) => {
		for (const li of document.querySelectorAll('#coedit-beats li')) {
			const b = Number(li.dataset.beat)
			if (allDone || b < activeBeat) li.dataset.state = 'done'
			else if (b === activeBeat) li.dataset.state = 'active'
			else delete li.dataset.state
		}
	}
	const svgEl = (tag, attrs = {}) => {
		const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
		for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
		return el
	}
	const renderProposalSvg = (demo, anchor) => {
		const svg = world.querySelector('svg')
		if (!svg) return null
		const n = demo.node
		const g = svgEl('g', { class: 'agent-proposal-layer proposed', 'data-agent-proposal': n.key })
		const x1 = anchor.x + anchor.w / 2
		const y1 = anchor.y + anchor.h
		const x2 = n.x + n.w / 2
		const y2 = n.y
		const midY = (y1 + y2) / 2
		const edgePath = svgEl('path', {
			class: 'agent-edge-path',
			d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2 - 8}`,
			fill: 'none',
			stroke: '#2fae74',
			'stroke-width': 2.75,
			'stroke-dasharray': '7 5',
			'stroke-linecap': 'round',
		})
		const arrowHead = svgEl('polygon', {
			class: 'agent-edge-arrow',
			points: `${x2},${y2} ${x2 - 6},${y2 - 11} ${x2 + 6},${y2 - 11}`,
			fill: '#2fae74',
		})
		const labelX = (x1 + x2) / 2
		const labelY = midY
		const labelW = Math.max(84, demo.edgeLabel.length * 8 + 18)
		const labelBg = svgEl('rect', {
			class: 'agent-edge-label-bg',
			x: labelX - labelW / 2,
			y: labelY - 12,
			width: labelW,
			height: 24,
			rx: 6,
			fill: '#f4f7f8',
			stroke: '#2fae74',
			'stroke-width': 1.5,
			'stroke-dasharray': '4 3',
		})
		const labelText = svgEl('text', {
			class: 'agent-edge-label-text',
			x: labelX,
			y: labelY + 4,
			'text-anchor': 'middle',
			fill: '#0f2a4a',
			'font-family': 'Source Sans 3, system-ui, sans-serif',
			'font-size': 13,
			'font-weight': 600,
		})
		labelText.textContent = demo.edgeLabel
		const boxRect = svgEl('rect', {
			class: 'agent-box-rect',
			x: n.x,
			y: n.y,
			width: n.w,
			height: n.h,
			rx: 10,
			fill: 'rgba(47, 174, 116, 0.10)',
			stroke: '#2fae74',
			'stroke-width': 2.75,
			'stroke-dasharray': '8 5',
		})
		const tagText = svgEl('text', {
			class: 'agent-box-tag',
			x: n.x + n.w - 10,
			y: n.y + 18,
			'text-anchor': 'end',
			fill: '#1e7e52',
			'font-family': 'Fragment Mono, ui-monospace, monospace',
			'font-size': 11,
			'font-weight': 600,
		})
		tagText.textContent = 'agent proposal'
		const lines = n.text.split('\n')
		const textEl = svgEl('text', {
			class: 'agent-box-text',
			x: n.x + n.w / 2,
			y: n.y + n.h / 2 - (lines.length - 1) * 10 + 6,
			'text-anchor': 'middle',
			fill: '#0f2a4a',
			'font-family': 'Source Sans 3, system-ui, sans-serif',
			'font-size': n.h >= 120 ? 22 : 17,
			'font-weight': 650,
		})
		lines.forEach((line, idx) => {
			const tspan = svgEl('tspan', { x: n.x + n.w / 2, dy: idx === 0 ? 0 : 24 })
			tspan.textContent = line
			textEl.append(tspan)
		})
		g.append(edgePath, arrowHead, labelBg, labelText, boxRect, tagText, textEl)
		svg.append(g)
		return g
	}
	const resetCoedit = () => {
		clearCoeditTimers()
		if (coedit.layer) coedit.layer.remove()
		if (coedit.node) {
			if (selected === coedit.node) select(null, { move: false })
			nodes?.delete(coedit.node.key)
		}
		if (coedit.anchor && coedit.origNext) coedit.anchor.next = coedit.origNext
		coedit = { state: 'idle', timers: [], layer: null, anchor: null, origNext: null, node: null }
		if (coeditPanel) coeditPanel.hidden = true
		if (coeditBtn) coeditBtn.setAttribute('aria-pressed', 'false')
	}
	const commitCoedit = () => {
		if (coedit.state !== 'proposed' || !coedit.layer || !coedit.anchor || !coedit.node) return
		coedit.state = 'committed'
		const g = coedit.layer
		g.classList.remove('proposed')
		g.classList.add('committed')
		const boxRect = g.querySelector('.agent-box-rect')
		const edgePath = g.querySelector('.agent-edge-path')
		const arrowHead = g.querySelector('.agent-edge-arrow')
		const labelBg = g.querySelector('.agent-edge-label-bg')
		const tagText = g.querySelector('.agent-box-tag')
		if (boxRect) {
			boxRect.removeAttribute('stroke-dasharray')
			boxRect.setAttribute('stroke', '#0f2a4a')
			boxRect.setAttribute('stroke-width', '2.5')
			boxRect.setAttribute('fill', '#ffffff')
		}
		if (edgePath) {
			edgePath.removeAttribute('stroke-dasharray')
			edgePath.setAttribute('stroke', '#0f2a4a')
			edgePath.setAttribute('stroke-width', '2.25')
		}
		if (arrowHead) arrowHead.setAttribute('fill', '#0f2a4a')
		if (labelBg) {
			labelBg.removeAttribute('stroke-dasharray')
			labelBg.setAttribute('stroke', '#0f2a4a')
		}
		if (tagText) {
			tagText.textContent = 'committed'
			tagText.setAttribute('fill', '#2fae74')
		}
		nodes.set(coedit.node.key, coedit.node)
		coedit.anchor.next = [...coedit.origNext, { key: coedit.node.key, text: coedit.node.text.replace('\n', ' ') }]
		setBeats(3, true)
		$('coedit-badge').textContent = 'Committed to canvas'
		$('coedit-badge').classList.add('committed')
		$('coedit-status').textContent = `Committed "${coedit.node.text.replace('\n', ' ')}" with solid outline. Click the new box on the canvas to inspect it, or click Undo to revert.`
		$('coedit-accept').disabled = true
		$('coedit-reject').textContent = 'Undo'
	}
	const startCoedit = () => {
		if (!map || !coeditPanel) return
		const demo = COEDIT_DEMOS[map.id] ?? COEDIT_DEMOS.shop
		const anchor = nodes.get(demo.anchorKey)
		if (!anchor) return
		resetCoedit()
		select(null, { move: false })
		coedit.state = 'proposed'
		coedit.anchor = anchor
		coedit.origNext = [...anchor.next]
		coedit.node = {
			...demo.node,
			synthetic: true,
			see: [],
			prev: [{ key: anchor.key, text: anchor.text.replace('\n', ' ') }],
			next: [],
		}
		coeditPanel.hidden = false
		if (coeditBtn) coeditBtn.setAttribute('aria-pressed', 'true')
		$('coedit-badge').textContent = 'Agent proposal'
		$('coedit-badge').classList.remove('committed')
		$('coedit-payload').hidden = true
		$('coedit-actions').hidden = true
		$('coedit-accept').disabled = false
		$('coedit-reject').textContent = 'Undo / Reject'
		setBeats(1)
		$('coedit-status').textContent = `Beat 1/3: Agent proposes adding "${demo.node.text.replace('\n', ' ')}" linked from "${anchor.text.replace('\n', ' ')}" (Starboard green #2fae74 dotted outline).`
		coedit.layer = renderProposalSvg(demo, anchor)
		// Frame both anchor and proposed box cleanly in the remaining viewport.
		const focus = {
			x: Math.min(anchor.x, demo.node.x),
			y: Math.min(anchor.y, demo.node.y),
			w: Math.max(anchor.x + anchor.w, demo.node.x + demo.node.w) - Math.min(anchor.x, demo.node.x),
			h: Math.max(anchor.y + anchor.h, demo.node.y + demo.node.h) - Math.min(anchor.y, demo.node.y),
		}
		centre(focus)
		coedit.timers.push(setTimeout(() => {
			setBeats(2)
			$('coedit-cli').textContent = demo.cli
			$('coedit-mcp').textContent = demo.mcp
			$('coedit-payload').hidden = false
			$('coedit-status').textContent = 'Beat 2/3: Exact toucan CLI & MCP proposal payload (no API key or backend required in this preview).'
		}, 650))
		coedit.timers.push(setTimeout(() => {
			setBeats(3)
			$('coedit-actions').hidden = false
			$('coedit-status').textContent = 'Beat 3/3: Accept to commit the box & edge with a solid outline, or Undo / Reject to revert cleanly.'
		}, 1250))
	}

	function show(id, box) {
		resetCoedit()
		map = maps[id]
		nodes = new Map(map.nodes.map((n) => [n.key, n]))
		world.innerHTML = map.svg
		const svg = world.querySelector('svg')
		// The SVG's viewBox is in page coordinates, the same ones as the boxes.
		const vb = svg.viewBox.baseVal
		offset = { x: vb.x, y: vb.y }
		bounds = { w: vb.width, h: vb.height }
		svg.setAttribute('width', vb.width)
		svg.setAttribute('height', vb.height)
		svg.style.removeProperty('width')
		svg.style.removeProperty('height')
		for (const { el } of labels) el.remove()
		labels = map.frames.map((f) => {
			const el = document.createElement('div')
			el.className = 'frame-label'
			el.textContent = f.name
			stage.append(el)
			return { el, f }
		})
		$('blurb').textContent = map.blurb
		document.title = `${map.title}: explore — toucan`
		for (const b of document.querySelectorAll('.maps button')) b.setAttribute('aria-current', String(b.dataset.map === id))
		selected = null
		card.hidden = true
		fit()
		const start = box && nodes.get(box)
		if (start) select(start)
		else {
			syncUrl()
			renderCmd()
		}
	}

	document.querySelector('.maps').append(...order.map((id) => {
		const b = button(maps[id].title, () => show(id))
		b.dataset.map = id
		return b
	}))

	// Drag to move; a press that doesn't travel is a click on what's under it.
	let drag = null
	stage.addEventListener('pointerdown', (e) => {
		drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false }
		stage.setPointerCapture(e.pointerId)
		stage.classList.add('dragging')
	})
	stage.addEventListener('pointermove', (e) => {
		if (!drag) return
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y
		if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true
		if (drag.moved) {
			cam.x = drag.cx + dx
			cam.y = drag.cy + dy
			apply()
		}
	})
	const release = (e) => {
		if (drag && !drag.moved && e.type === 'pointerup') select(hit(pointOn(e)))
		drag = null
		stage.classList.remove('dragging')
	}
	stage.addEventListener('pointerup', release)
	stage.addEventListener('pointercancel', release)
	stage.addEventListener('wheel', (e) => {
		e.preventDefault()
		const r = stage.getBoundingClientRect()
		zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top)
	}, { passive: false })
	$('zoom-in').onclick = () => zoomAt(1.25, room().w / 2, room().h / 2)
	$('zoom-out').onclick = () => zoomAt(0.8, room().w / 2, room().h / 2)
	$('zoom-fit').onclick = () => fit()
	$('close').onclick = () => select(null)
	addEventListener('keydown', (e) => {
		if (e.key === 'Escape') {
			if (coedit.state === 'proposed') return resetCoedit()
			return select(null)
		}
		if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
		e.preventDefault()
		if (!selected) return select(map.nodes[0])
		const to = (e.key === 'ArrowRight' ? selected.next : selected.prev)[0]
		if (to) go(to.key)
	})
	addEventListener('resize', () => (selected ? apply() : fit()))

	// Command preview panel & #state= share button
	const flash = (btn, label) => {
		const prev = btn.textContent
		btn.textContent = label
		setTimeout(() => (btn.textContent = prev), 1500)
	}
	const copyText = async (text, btn, okLabel) => {
		try {
			await navigator.clipboard.writeText(text)
			flash(btn, okLabel)
		} catch {
			flash(btn, 'Copy failed')
		}
	}
	if ($('toggle-cmd') && cmdPanel) {
		$('toggle-cmd').onclick = () => {
			cmdPanel.hidden = !cmdPanel.hidden
			$('toggle-cmd').setAttribute('aria-expanded', String(!cmdPanel.hidden))
			if (hint) hint.classList.toggle('shifted', !cmdPanel.hidden)
		}
	}
	for (const b of document.querySelectorAll('.cmd-tabs button')) {
		b.onclick = () => {
			mode = ['mcp', 'agent'].includes(b.dataset.mode) ? b.dataset.mode : 'cli'
			syncUrl()
			renderCmd()
		}
	}
	if ($('copy-cmd')) $('copy-cmd').onclick = () => copyText(cmdCode.textContent, $('copy-cmd'), 'Copied!')
	if ($('share-link')) {
		$('share-link').onclick = () => {
			syncUrl()
			copyText(location.href, $('share-link'), 'Link copied!')
		}
	}
	if (coeditBtn) coeditBtn.onclick = () => (coedit.state === 'idle' ? startCoedit() : resetCoedit())
	if ($('coedit-accept')) $('coedit-accept').onclick = () => commitCoedit()
	if ($('coedit-reject')) $('coedit-reject').onclick = () => resetCoedit()
	if ($('coedit-close')) $('coedit-close').onclick = () => resetCoedit()
	if ($('coedit-copy')) {
		$('coedit-copy').onclick = () => {
			const combined = `# CLI\n${$('coedit-cli').textContent}\n\n# MCP\n${$('coedit-mcp').textContent}`
			copyText(combined, $('coedit-copy'), 'Copied!')
		}
	}

	const loadFromLocation = () => {
		const s = decodeState(location.hash)
		if (s && order.includes(s.map)) {
			mode = ['mcp', 'agent'].includes(s.mode) ? s.mode : 'cli'
			show(s.map, s.box ?? null)
			return
		}
		if (['mcp', 'agent'].includes(params.get('mode'))) mode = params.get('mode')
		show(order.includes(params.get('map')) ? params.get('map') : order[0], params.get('box'))
	}
	addEventListener('hashchange', () => {
		const s = decodeState(location.hash)
		if (s && order.includes(s.map)) {
			mode = ['mcp', 'agent'].includes(s.mode) ? s.mode : 'cli'
			show(s.map, s.box ?? null)
		}
	})
	loadFromLocation()
})()
