// Cheap visual-state signatures and delta-gated thumbnail scheduling for browser tabs and tests.

/** Fast deterministic 64-bit (dual FNV-1a) hex digest; zero dependencies, works in browser and Node. */
export function hashString(input) {
	let h1 = 0x811c9dc5
	let h2 = 0x01000193
	for (let i = 0; i < input.length; i++) {
		const c = input.charCodeAt(i)
		h1 = Math.imul(h1 ^ c, 0x01000193)
		h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b)
	}
	return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

const r2 = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) : 0)

/**
 * Cheap visual signature for a tldraw page's thumbnail.
 * Covers pageId, palette, page bounds, and every shape's visual properties/order while ignoring
 * non-visual fields (`meta`, `isLocked`, other pages, presence).
 * Returns null when there is nothing to draw.
 */
export function tldrawThumbSignature(shapes, bounds, pageId = '', palette = '') {
	if (!shapes?.length || !bounds) return null
	const parts = [
		String(pageId ?? ''),
		String(palette ?? ''),
		`${r2(bounds.x)},${r2(bounds.y)},${r2(bounds.w)},${r2(bounds.h)}`,
	]
	for (let i = 0; i < shapes.length; i++) {
		const s = shapes[i]
		if (!s) continue
		parts.push(
			`${s.id}|${s.type}|${s.parentId ?? ''}|${s.index ?? ''}|${r2(s.x)},${r2(s.y)},${r2(s.rotation)},${r2(s.opacity)}|${JSON.stringify(s.props ?? null)}`,
		)
	}
	return hashString(parts.join('\u0001'))
}

/**
 * Cheap visual signature for an Excalidraw scene's thumbnail.
 * Covers live (non-deleted) elements' visual properties and z-order while ignoring bookkeeping
 * fields (`version`, `versionNonce`, `updated`, `customData`).
 * Returns null when there are no live elements to draw.
 */
export function excalidrawThumbSignature(elements) {
	if (!elements?.length) return null
	const parts = []
	for (let i = 0; i < elements.length; i++) {
		const e = elements[i]
		if (!e || e.isDeleted) continue
		parts.push(
			JSON.stringify([
				e.id,
				e.type,
				r2(e.x),
				r2(e.y),
				r2(e.width),
				r2(e.height),
				r2(e.angle),
				e.strokeColor,
				e.backgroundColor,
				e.fillStyle,
				e.strokeWidth,
				e.strokeStyle,
				e.roughness,
				e.opacity,
				e.roundness,
				e.seed,
				e.text,
				e.fontSize,
				e.fontFamily,
				e.textAlign,
				e.verticalAlign,
				e.points,
				e.fileId,
				e.startBinding?.elementId ?? null,
				e.endBinding?.elementId ?? null,
				e.groupIds,
				e.frameId ?? null,
				e.name ?? null,
				e.startArrowhead ?? null,
				e.endArrowhead ?? null,
				e.elbowed ?? null,
				e.scale ?? null,
				e.crop ?? null,
			]),
		)
	}
	if (!parts.length) return null
	return hashString(parts.join('\u0001'))
}

/**
 * Debounced, delta-gated thumbnail controller.
 * Coalesces rapid change bursts and skips both `render()` and `upload()` whenever `getSignature()`
 * matches the last successfully uploaded signature.
 */
export function createThumbnailController({
	getSignature,
	render,
	upload,
	subscribe,
	isVisible = () => true,
	initialDelayMs = 3000,
	changeDelayMs = 8000,
	retryDelayMs = 3000,
	maxRetries = 5,
	setTimer = setTimeout,
	clearTimer = clearTimeout,
	onError = (_e) => {},
}) {
	let timer
	let tries = 0
	let lastUploadedSig = null
	let inFlight = false
	let dirtyWhileInFlight = false
	let pendingWhileHidden = false
	let stopped = false

	const counts = {
		checks: 0,
		skippedUnchanged: 0,
		skippedHidden: 0,
		skippedEmpty: 0,
		renders: 0,
		uploads: 0,
		errors: 0,
	}

	const schedule = (ms) => {
		if (stopped) return
		clearTimer(timer)
		timer = setTimer(run, ms)
	}

	const run = async () => {
		if (stopped) return
		timer = undefined
		if (inFlight) {
			dirtyWhileInFlight = true
			return
		}
		if (!isVisible()) {
			pendingWhileHidden = true
			counts.skippedHidden++
			return
		}
		pendingWhileHidden = false
		counts.checks++

		let sig
		if (getSignature) {
			try {
				sig = getSignature()
			} catch (e) {
				counts.errors++
				onError(e)
				return
			}
			if (sig === null) {
				counts.skippedEmpty++
				if (tries++ < maxRetries) schedule(retryDelayMs)
				return
			}
			if (sig === lastUploadedSig) {
				counts.skippedUnchanged++
				return
			}
		}

		inFlight = true
		dirtyWhileInFlight = false
		try {
			counts.renders++
			const blob = await render()
			if (stopped) return
			if (!blob) {
				counts.skippedEmpty++
				if (tries++ < maxRetries) schedule(retryDelayMs)
				return
			}
			tries = 0
			await upload(blob)
			if (stopped) return
			counts.uploads++
			if (sig !== undefined) lastUploadedSig = sig
		} catch (e) {
			counts.errors++
			onError(e)
		} finally {
			inFlight = false
			if (!stopped && dirtyWhileInFlight) {
				dirtyWhileInFlight = false
				schedule(changeDelayMs)
			}
		}
	}

	schedule(initialDelayMs)
	const unsub = subscribe(() => schedule(changeDelayMs))

	return {
		/** Trigger a check when a previously hidden tab becomes visible again. */
		onVisible: () => {
			if (!stopped && pendingWhileHidden && isVisible()) schedule(initialDelayMs)
		},
		/** Immediately run a delta-gated check (primarily for tests). */
		flush: () => {
			clearTimer(timer)
			timer = undefined
			return run()
		},
		stop: () => {
			stopped = true
			clearTimer(timer)
			timer = undefined
			unsub?.()
		},
		lastSignature: () => lastUploadedSig,
		stats: () => ({ ...counts }),
	}
}
