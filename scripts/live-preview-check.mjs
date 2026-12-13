// Checks for lib/live-preview.mjs and opt-in LivePreview frame wiring in app/.
//   node scripts/live-preview-check.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	checkFrameability,
	createLivePreviewState,
	LIVE_PREVIEW_SANDBOX,
	LIVE_PREVIEW_VIEWPORTS,
	validatePreviewOrigin,
} from '../lib/live-preview.mjs'

// 1. Constants
assert.equal(LIVE_PREVIEW_SANDBOX, 'allow-scripts allow-same-origin allow-forms')
assert.equal(LIVE_PREVIEW_VIEWPORTS.mobile.width, 390)
assert.equal(LIVE_PREVIEW_VIEWPORTS.desktop.width, 1440)

// 2. Strict cooperating local dev origin validator
for (const url of [
	'http://localhost:3000',
	'http://localhost:5173/dashboard?tab=1#top',
	'http://localhost',
	'http://127.0.0.1:8080/preview',
	'http://[::1]:4000/route',
]) {
	const res = validatePreviewOrigin(url)
	assert.equal(res.ok, true, `expected local dev origin to be allowed: ${url}`)
	assert.equal(res.code, 'ok')
	assert.equal(res.allowlisted, false)
	assert.equal(res.reason, null)
}

for (const [url, expectedCode] of [
	['file:///etc/passwd', 'disallowed_protocol'],
	['javascript:alert(1)', 'disallowed_protocol'],
	['data:text/html,<h1>hi</h1>', 'disallowed_protocol'],
	['blob:http://localhost:3000/abc', 'disallowed_protocol'],
	['https://example.com', 'disallowed_origin'],
	['http://example.com:3000', 'disallowed_origin'],
	['http://localhost.evil.com:3000', 'disallowed_origin'],
	['http://127.0.0.1.evil.com:3000', 'disallowed_origin'],
	['https://localhost:3000', 'disallowed_origin'],
	['http://user:pass@localhost:3000', 'credentials_not_allowed'],
	['', 'invalid_url'],
	['not a url', 'invalid_url'],
	[null, 'invalid_url'],
]) {
	const res = validatePreviewOrigin(url)
	assert.equal(res.ok, false, `expected URL to be rejected: ${String(url)}`)
	assert.equal(res.code, expectedCode, `expected code ${expectedCode} for ${String(url)}, got ${res.code}`)
}

// Explicit extraAllowlist allows listed http/https origins, but never dangerous schemes
{
	const allowlist = ['https://localhost:8443', 'http://dev.local:3000', 'file:///tmp', 'javascript:alert(1)']
	const okHttps = validatePreviewOrigin('https://localhost:8443/app', allowlist)
	assert.equal(okHttps.ok, true)
	assert.equal(okHttps.allowlisted, true)
	assert.equal(okHttps.origin, 'https://localhost:8443')

	const okCustom = validatePreviewOrigin('http://dev.local:3000/route', allowlist)
	assert.equal(okCustom.ok, true)
	assert.equal(okCustom.allowlisted, true)

	assert.equal(validatePreviewOrigin('https://other.example.com', allowlist).ok, false)
	assert.equal(validatePreviewOrigin('file:///tmp/index.html', allowlist).ok, false)
	assert.equal(validatePreviewOrigin('javascript:alert(1)', allowlist).ok, false)
}

// 3. Single-active-frame enforcement
{
	const ctrl = createLivePreviewState()
	const events = []
	const unsub = ctrl.subscribe((snap) => events.push(snap))

	assert.equal(ctrl.getActive(), null, 'starts inactive (opt-in)')
	assert.equal(ctrl.getState().activationCount, 0)

	// Activate first route
	const r1 = ctrl.activate({ id: 'route-home', url: 'http://localhost:3000/', title: 'Home' })
	assert.equal(r1.ok, true)
	assert.equal(ctrl.isActive('route-home'), true)
	assert.equal(ctrl.getActive().viewport, 'desktop')
	assert.equal(ctrl.getActive().width, 1440)
	assert.equal(ctrl.getState().activationCount, 1)

	// Activate second route: automatically deactivates the first (single active frame)
	const r2 = ctrl.activate({
		id: 'route-settings',
		url: 'http://127.0.0.1:5173/settings',
		title: 'Settings',
		viewport: 'mobile',
	})
	assert.equal(r2.ok, true)
	assert.equal(ctrl.isActive('route-home'), false, 'previous route automatically deactivated')
	assert.equal(ctrl.isActive('route-settings'), true, 'new route is active')
	assert.equal(ctrl.getActive().viewport, 'mobile')
	assert.equal(ctrl.getActive().width, 390)
	assert.equal(ctrl.getState().activationCount, 2)

	// Switch viewport on active frame without multiplying frames
	ctrl.setViewport('desktop')
	assert.equal(ctrl.getActive().viewport, 'desktop')
	assert.equal(ctrl.getActive().width, 1440)
	assert.equal(ctrl.getState().activationCount, 2)

	// Stale deactivate call for previous route must not close current active route
	assert.equal(ctrl.deactivate('route-home'), false)
	assert.equal(ctrl.isActive('route-settings'), true)

	// Disallowed origin activation rejects and clears active frame so no stale iframe lingers
	const r3 = ctrl.activate({ id: 'external', url: 'https://example.com/app', title: 'External' })
	assert.equal(r3.ok, false)
	assert.equal(r3.code, 'disallowed_origin')
	assert.equal(r3.fallbackAction, 'open-in-new-tab')
	assert.equal(ctrl.getActive(), null)
	assert.equal(ctrl.getState().blocked?.code, 'disallowed_origin')

	// Explicit deactivate clears blocked banner too
	assert.equal(ctrl.deactivate(), true)
	assert.equal(ctrl.getState().blocked, null)
	assert.equal(ctrl.deactivate(), false)

	// Regression: credentialed, malformed, and unsafe-scheme URLs never leak into blocked.url or blocked.title
	const credRes = ctrl.activate({ id: 'cred', url: 'http://alice:supersecret@localhost:3000/app' })
	assert.equal(credRes.ok, false)
	assert.equal(credRes.code, 'credentials_not_allowed')
	assert.equal(credRes.blocked.url, null, 'credentialed URL must not leak into blocked.url')
	assert.ok(!credRes.blocked.title.includes('supersecret'), 'credentialed URL must not leak into blocked.title')
	assert.equal(credRes.fallbackAction, null)

	const badSchemeRes = ctrl.activate({ id: 'js', url: 'javascript:alert(1)' })
	assert.equal(badSchemeRes.ok, false)
	assert.equal(badSchemeRes.code, 'disallowed_protocol')
	assert.equal(badSchemeRes.blocked.url, null)

	const malformedRes = ctrl.activate({ id: 'bad', url: 'not a valid url' })
	assert.equal(malformedRes.ok, false)
	assert.equal(malformedRes.code, 'invalid_url')
	assert.equal(malformedRes.blocked.url, null)

	// Regression: self-framing rejection when target origin matches hostOrigin
	const selfFrameRes = ctrl.activate({
		id: 'self-frame',
		url: 'http://localhost:4173/canvas/demo',
		hostOrigin: 'http://localhost:4173',
	})
	assert.equal(selfFrameRes.ok, false)
	assert.equal(selfFrameRes.code, 'self_framing_not_allowed')
	assert.equal(selfFrameRes.active, null)
	assert.equal(selfFrameRes.blocked.origin, 'http://localhost:4173')
	assert.equal(selfFrameRes.fallbackAction, 'open-in-new-tab')
	assert.equal(ctrl.getActive(), null)

	const beforeUnsub = events.length
	unsub()
	ctrl.activate({ id: 'after-unsub', url: 'http://localhost:3000/x' })
	assert.equal(events.length, beforeUnsub, 'unsubscribed listener receives no further updates')
}

// 4. X-Frame-Options and CSP frame-ancestors preflight
{
	// X-Frame-Options: DENY
	const deny = checkFrameability({ 'X-Frame-Options': 'DENY' }, { hostOrigin: 'http://localhost:4173', targetOrigin: 'http://localhost:3000' })
	assert.equal(deny.frameable, false)
	assert.equal(deny.code, 'x_frame_options_deny')
	assert.equal(deny.fallbackAction, 'open-in-new-tab')
	assert.match(deny.reason, /open in new tab/i)

	// X-Frame-Options: SAMEORIGIN (cross-port local dev blocked, same-origin allowed)
	const sameCross = checkFrameability({ 'x-frame-options': 'SAMEORIGIN' }, { hostOrigin: 'http://localhost:4173', targetOrigin: 'http://localhost:3000' })
	assert.equal(sameCross.frameable, false)
	assert.equal(sameCross.code, 'x_frame_options_sameorigin')
	assert.equal(sameCross.fallbackAction, 'open-in-new-tab')

	const sameOk = checkFrameability({ 'x-frame-options': 'SAMEORIGIN' }, { hostOrigin: 'http://localhost:3000', targetOrigin: 'http://localhost:3000' })
	assert.equal(sameOk.frameable, true)

	// CSP frame-ancestors 'none'
	const cspNone = checkFrameability({ 'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'" })
	assert.equal(cspNone.frameable, false)
	assert.equal(cspNone.code, 'csp_frame_ancestors_none')
	assert.equal(cspNone.fallbackAction, 'open-in-new-tab')

	// CSP frame-ancestors 'self' (cross-origin local dev blocked, same-origin allowed)
	const cspSelfCross = checkFrameability(
		{ 'Content-Security-Policy': "default-src 'self'; frame-ancestors 'self'" },
		{ hostOrigin: 'http://localhost:4173', targetOrigin: 'http://localhost:3000' },
	)
	assert.equal(cspSelfCross.frameable, false)
	assert.equal(cspSelfCross.code, 'csp_frame_ancestors_blocked')
	assert.equal(cspSelfCross.fallbackAction, 'open-in-new-tab')
	assert.match(cspSelfCross.reason, /frame-ancestors 'self'/)
	assert.match(cspSelfCross.reason, /open in new tab/i)

	const cspSelfSame = checkFrameability(
		{ 'Content-Security-Policy': "frame-ancestors 'self'" },
		{ hostOrigin: 'http://localhost:3000', targetOrigin: 'http://localhost:3000' },
	)
	assert.equal(cspSelfSame.frameable, true)

	// CSP frame-ancestors explicit cooperating origin + wildcard port
	const cspExplicitOk = checkFrameability(
		{ 'Content-Security-Policy': "frame-ancestors 'self' http://localhost:4173" },
		{ hostOrigin: 'http://localhost:4173', targetOrigin: 'http://localhost:3000' },
	)
	assert.equal(cspExplicitOk.frameable, true)

	const cspExplicitMiss = checkFrameability(
		{ 'Content-Security-Policy': "frame-ancestors 'self' http://localhost:4173" },
		{ hostOrigin: 'http://localhost:9999', targetOrigin: 'http://localhost:3000' },
	)
	assert.equal(cspExplicitMiss.frameable, false)

	const cspWildcardPort = checkFrameability(
		{ 'Content-Security-Policy': 'frame-ancestors http://localhost:*' },
		{ hostOrigin: 'http://localhost:4173', targetOrigin: 'http://localhost:3000' },
	)
	assert.equal(cspWildcardPort.frameable, true)

	const cspWildcardStar = checkFrameability({ 'Content-Security-Policy': 'frame-ancestors *' })
	assert.equal(cspWildcardStar.frameable, true)

	// Per W3C CSP spec, frame-ancestors overrides X-Frame-Options when present
	const cspOverridesXfo = checkFrameability(
		{ 'X-Frame-Options': 'DENY', 'Content-Security-Policy': 'frame-ancestors http://localhost:4173' },
		{ hostOrigin: 'http://localhost:4173', targetOrigin: 'http://localhost:3000' },
	)
	assert.equal(cspOverridesXfo.frameable, true)

	// Multiple CSP headers: any blocking policy blocks framing
	const multiCsp = checkFrameability(
		[
			['content-security-policy', 'frame-ancestors http://localhost:4173'],
			['content-security-policy', "frame-ancestors 'self'"],
		],
		{ hostOrigin: 'http://localhost:4173', targetOrigin: 'http://localhost:3000' },
	)
	assert.equal(multiCsp.frameable, false)

	// Headers instance and Map support
	const fetchHeaders = new Headers({ 'X-Frame-Options': 'DENY' })
	assert.equal(checkFrameability(fetchHeaders).frameable, false)

	const mapHeaders = new Map([['content-security-policy', "frame-ancestors 'none'"]])
	assert.equal(checkFrameability(mapHeaders).frameable, false)

	// No framing restrictions -> frameable
	assert.equal(checkFrameability({ 'content-type': 'text/html' }).frameable, true)
	assert.equal(checkFrameability(null).frameable, true)

	// Integration with createLivePreviewState
	const ctrl = createLivePreviewState()
	const blockedActivation = ctrl.activate({
		id: 'copycat-app',
		url: 'http://localhost:3000/',
		headers: { 'content-security-policy': "frame-ancestors 'self'" },
		hostOrigin: 'http://localhost:4173',
	})
	assert.equal(blockedActivation.ok, true, 'origin is valid')
	assert.equal(blockedActivation.active.frameability.frameable, false, 'header blocker recorded')
	assert.equal(blockedActivation.fallbackAction, 'open-in-new-tab')
}

// 5. Static component wiring checks
{
	const livePreviewSrc = readFileSync(new URL('../app/LivePreview.tsx', import.meta.url), 'utf8')
	assert.match(livePreviewSrc, /LIVE_PREVIEW_SANDBOX/, 'LivePreview.tsx applies LIVE_PREVIEW_SANDBOX')
	assert.match(livePreviewSrc, /390px/, 'LivePreview.tsx exposes 390px Mobile viewport switcher')
	assert.match(livePreviewSrc, /1440px/, 'LivePreview.tsx exposes 1440px Desktop viewport switcher')
	assert.match(livePreviewSrc, /Deactivate/, 'LivePreview.tsx provides explicit Deactivate button')
	assert.match(livePreviewSrc, /Open in new tab/, 'LivePreview.tsx provides Open in new tab fallback')
	assert.match(livePreviewSrc, /@lyra-forge\/leyline\/ui\/button/, 'LivePreview.tsx uses Leyline Button primitive')
	assert.match(livePreviewSrc, /new URL\(/, 'LivePreview.tsx validates external hrefs via new URL(...)')
	assert.match(livePreviewSrc, /parsed\.username\s*\|\|\s*parsed\.password/, 'LivePreview.tsx rejects credentialed external hrefs')
	assert.doesNotMatch(livePreviewSrc, /\^https\?:\\\/\\\//, 'LivePreview.tsx must not rely on naive regex for external hrefs')

	const appSrc = readFileSync(new URL('../app/App.tsx', import.meta.url), 'utf8')
	assert.match(appSrc, /<LivePreview\s*\/>/, 'App.tsx mounts opt-in <LivePreview />')
}

console.log('ok  live preview origin validation, single-active-frame controller, and framing header preflight')
