import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ImagesIcon } from 'lucide-react'
import { Button } from '@lyra-forge/leyline/ui/button'
import { Textarea } from '@lyra-forge/leyline/ui/textarea'
import { AppBarButton } from '@lyra-forge/leyline/app-bar'
import { api, canvasName, token } from './net'
import { LivePreviewTrigger } from './LivePreview'
import { buildHandoffCard, buildRouteFlowEdge, placeBesideView, routeKeyFor } from '../lib/spatial-browse.mjs'

type Point = { x: number; y: number }
type ViewMode = 'overview' | 'compare' | 'open'
type Revision = {
	id: string; artifact: string; producer: string; number: number; title: string; caption: string | null
	at: string; previous: string | null
}
type Note = {
	id: string; revision: string; at: string; pin: Point; author: string; text: string; closedAt: string | null
	reply: { text: string; producer: string; replacement: string | null } | null
}
type Review = { revisions: Revision[]; notes: Note[] }
const protocol = 'toucan.review/1'
const path = `/api/canvases/${encodeURIComponent(canvasName)}/review`
const date = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function useScreenshot(id?: string) {
	const [image, setImage] = useState<{ id: string; url?: string; error?: string } | null>(null)
	useEffect(() => {
		if (!id) return
		const controller = new AbortController()
		let url: string | undefined
		fetch(`${path}/${id}/image`, { headers: { authorization: `Bearer ${token}` }, signal: controller.signal })
			.then((res) => {
				if (!res.ok) throw new Error(`Screenshot unavailable (${res.status})`)
				return res.blob()
			})
			.then((blob) => {
				if (controller.signal.aborted) return
				url = URL.createObjectURL(blob)
				setImage({ id, url })
			})
			.catch((err) => {
				if (!controller.signal.aborted) setImage({ id, error: err.message })
			})
		return () => {
			controller.abort()
			if (url) URL.revokeObjectURL(url)
		}
	}, [id])
	return image?.id === id ? image : null
}

export function ReviewButton() {
	const dialog = useRef<HTMLDialogElement>(null)
	const [open, setOpen] = useState(false)
	return <>
		<AppBarButton icon={ImagesIcon} label="Review" title="Review screenshots" onClick={() => { dialog.current?.showModal(); setOpen(true) }} />
		<dialog ref={dialog} onClose={() => setOpen(false)} aria-labelledby="review-title" className="toucan-ui fixed inset-0 m-auto max-h-[90dvh] w-[min(96vw,76rem)] max-w-none overflow-auto rounded-lg border bg-background p-0 text-foreground shadow-xl backdrop:bg-black/50">
			<div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-background px-4 py-3">
				<h2 id="review-title" className="font-semibold">Screenshot review</h2>
				<Button variant="ghost" size="sm" onClick={() => dialog.current?.close()}>Close</Button>
			</div>
			{open && <ReviewContent />}
		</dialog>
	</>
}

function ReviewContent() {
	const [review, setReview] = useState<Review | null>(null)
	const [loadError, setLoadError] = useState('')
	const [selected, setSelected] = useState('')
	const [viewMode, setViewMode] = useState<ViewMode>('open')
	const [compareBase, setCompareBase] = useState<string | null>(null)
	const [active, setActive] = useState('')
	const [pin, setPin] = useState<Point | null>(null)
	const [draft, setDraft] = useState('')
	const [writeError, setWriteError] = useState('')
	const [busy, setBusy] = useState(false)
	const [canvasStatus, setCanvasStatus] = useState('')
	const [handoffOpen, setHandoffOpen] = useState(false)
	const [handoffSourceFile, setHandoffSourceFile] = useState('')
	const [handoffCopycatUrl, setHandoffCopycatUrl] = useState('')
	const [handoffAppUrl, setHandoffAppUrl] = useState('')
	const [handoffViewport, setHandoffViewport] = useState(() => (typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '1440x900'))
	const writes = useRef(0)
	const retry = useRef<{ payload: string; mutation: string } | null>(null)

	useEffect(() => {
		let stopped = false
		let timer: ReturnType<typeof setTimeout>
		const refresh = async () => {
			try {
				const seen = writes.current
				const snapshot = await api(path)
				if (!stopped && seen === writes.current) { setReview(snapshot); setLoadError('') }
			} catch (err) {
				if (!stopped) setLoadError((err as Error).message)
			}
			if (!stopped) timer = setTimeout(refresh, 4000)
		}
		void refresh()
		return () => { stopped = true; clearTimeout(timer) }
	}, [])

	const all = review?.revisions ?? []
	const current = all.find((rev) => rev.id === selected) ?? all.at(-1)
	const previous = viewMode === 'compare' ? all.find((rev) => rev.id === (compareBase ?? current?.previous)) : undefined
	const latestByArtifact = new Map(all.map((rev) => [rev.artifact, rev]))
	const artifacts = [...latestByArtifact.values()]
	const notes = review?.notes.filter((note) => note.revision === current?.id) ?? []
	const openNotes = notes.filter((note) => !note.closedAt)
	const screenshot = useScreenshot(current?.id)
	const before = useScreenshot(previous?.id)
	const canCompare = Boolean(current?.previous || compareBase)

	const handoffCard = current
		? buildHandoffCard({
			route: current.artifact,
			viewport: handoffViewport,
			revision: { id: current.id, number: current.number, title: current.title },
			sourceFile: handoffSourceFile,
			copycatUrl: handoffCopycatUrl,
			appUrl: handoffAppUrl,
			notes: openNotes,
		})
		: null

	function select(id: string) {
		setSelected(id)
		setCompareBase(null)
		setActive('')
		setPin(null)
		setDraft('')
		setWriteError('')
		setCanvasStatus('')
	}

	async function openBesideOnCanvas(sourceRev: Revision, destRev: Revision, trigger: 'modified-click' | 'button') {
		const toucan = window.toucan
		if (!toucan?.applyGraph) {
			setCanvasStatus('Canvas bridge unavailable.')
			return
		}
		const sourceKey = routeKeyFor(sourceRev.artifact)
		const destKey = destRev.artifact === sourceRev.artifact
			? routeKeyFor(`${destRev.artifact}@v${destRev.number}`)
			: routeKeyFor(destRev.artifact)
		const shapes = toucan.summary?.()?.shapes ?? []
		const sourceShape = shapes.find((s: any) => s.key === sourceKey)
		const sourceBox = sourceShape
			? { x: sourceShape.x, y: sourceShape.y, w: sourceShape.w, h: sourceShape.h }
			: { x: 80, y: 80, w: 320, h: 220 }
		const existingBoxes = shapes.map((s: any) => ({ x: s.x, y: s.y, w: s.w, h: s.h }))
		const destBox = placeBesideView(sourceBox, existingBoxes, { gap: 64, width: 320, height: 220 })
		const flowEdge = buildRouteFlowEdge(sourceKey, destKey, {
			label: trigger === 'modified-click' ? 'cmd-click' : 'open beside',
			trigger,
		})
		const nodes: any[] = []
		if (!sourceShape) {
			nodes.push({
				key: sourceKey,
				text: `${sourceRev.title}\n${sourceRev.artifact} · v${sourceRev.number}`,
				box: sourceBox,
				style: { color: 'grey', fill: 'semi', size: 's' },
				meta: { kind: 'review-route', route: sourceRev.artifact, revision: sourceRev.id, number: sourceRev.number, pinnedRouteIdentity: true },
			})
		}
		nodes.push({
			key: destKey,
			text: `${destRev.title}\n${destRev.artifact} · v${destRev.number}${destRev.caption ? `\n${destRev.caption.slice(0, 80)}` : ''}`,
			box: destBox,
			style: { color: 'blue', fill: 'semi', size: 's' },
			meta: { kind: 'review-route', route: destRev.artifact, revision: destRev.id, number: destRev.number, pinnedRouteIdentity: true },
		})
		try {
			await toucan.applyGraph({ nodes, edges: [flowEdge] }, { move: false })
			toucan.pulse?.([destKey, flowEdge.key])
			toucan.zoomTo?.([sourceKey, destKey])
			setCanvasStatus(`Opened "${destRev.title}" beside "${sourceRev.title}" on canvas.`)
		} catch (err) {
			setCanvasStatus(`Could not place beside view: ${(err as Error).message}`)
		}
	}

	async function placeHandoffOnCanvas(sourceRev: Revision) {
		if (!handoffCard) return
		const toucan = window.toucan
		if (!toucan?.applyGraph) {
			setCanvasStatus('Canvas bridge unavailable.')
			return
		}
		const sourceKey = routeKeyFor(sourceRev.artifact)
		const shapes = toucan.summary?.()?.shapes ?? []
		const sourceShape = shapes.find((s: any) => s.key === sourceKey)
		const sourceBox = sourceShape
			? { x: sourceShape.x, y: sourceShape.y, w: sourceShape.w, h: sourceShape.h }
			: { x: 80, y: 80, w: 320, h: 220 }
		const existingBoxes = shapes.map((s: any) => ({ x: s.x, y: s.y, w: s.w, h: s.h }))
		const cardBox = placeBesideView(sourceBox, existingBoxes, { gap: 64, width: 340, height: 240 })
		const flowEdge = buildRouteFlowEdge(sourceKey, handoffCard.key, { label: 'handoff', trigger: 'handoff' })
		const nodes: any[] = []
		if (!sourceShape) {
			nodes.push({
				key: sourceKey,
				text: `${sourceRev.title}\n${sourceRev.artifact} · v${sourceRev.number}`,
				box: sourceBox,
				style: { color: 'grey', fill: 'semi', size: 's' },
				meta: { kind: 'review-route', route: sourceRev.artifact, revision: sourceRev.id, number: sourceRev.number, pinnedRouteIdentity: true },
			})
		}
		nodes.push({
			key: handoffCard.key,
			text: handoffCard.text,
			box: cardBox,
			style: { color: 'violet', fill: 'semi', size: 's' },
			meta: handoffCard.meta,
		})
		try {
			await toucan.applyGraph({ nodes, edges: [flowEdge] }, { move: false })
			toucan.pulse?.([handoffCard.key, flowEdge.key])
			toucan.zoomTo?.([sourceKey, handoffCard.key])
			setCanvasStatus(`Placed Copycat / source handoff card beside "${sourceRev.title}" on canvas.`)
		} catch (err) {
			setCanvasStatus(`Could not place handoff card: ${(err as Error).message}`)
		}
	}

	function handleOverviewCardClick(event: MouseEvent<HTMLButtonElement>, rev: Revision) {
		if (current && (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)) {
			event.preventDefault()
			void openBesideOnCanvas(current, rev, 'modified-click')
			return
		}
		select(rev.id)
		setViewMode('open')
	}

	function pick(event: MouseEvent<HTMLButtonElement>) {
		const bounds = event.currentTarget.getBoundingClientRect()
		setPin(event.detail ? { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height } : { x: 0.5, y: 0.5 })
		setActive('')
		setSelected(current?.id ?? '')
	}

	async function mutate(input: object) {
		if (busy) return
		setWriteError('')
		setBusy(true)
		const payload = JSON.stringify(input)
		if (retry.current?.payload !== payload) retry.current = { payload, mutation: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('') }
		try {
			const { note } = await api(path, { method: 'POST', body: JSON.stringify({ protocol, mutation: retry.current.mutation, ...input }) })
			writes.current++
			setReview((old) => old && { ...old, notes: [...old.notes.filter((n) => n.id !== note.id), note].sort((a, b) => a.at.localeCompare(b.at)) })
			if ('op' in input && input.op === 'pin') {
				setActive(note.id)
				setPin(null)
				setDraft('')
			}
			retry.current = null
		} catch (err) { setWriteError((err as Error).message) }
		finally { setBusy(false) }
	}

	const marker = 'absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white bg-blue-700 text-xs font-semibold text-white shadow'
	return <div className="space-y-4 p-4">
		{loadError && <p role="alert" className="text-sm text-destructive">{loadError}</p>}
		{!review && !loadError && <p role="status">Loading review…</p>}
		{review && !current && <p className="text-sm text-muted-foreground">No screenshots yet. Publish one with <code>toucan review post</code>.</p>}
		{current && <>
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="flex flex-wrap items-end gap-3">
					<label className="grid min-w-0 gap-1 text-xs font-medium">Artifact
						<select className="max-w-full rounded border bg-background p-1.5 text-sm" value={current.artifact} disabled={busy} onChange={(event) => {
							const revision = latestByArtifact.get(event.target.value)
							if (revision) select(revision.id)
						}}>
							{artifacts.map((rev) => <option key={rev.artifact} value={rev.artifact}>{rev.title} · {rev.artifact}</option>)}
						</select>
					</label>
					<label className="grid gap-1 text-xs font-medium">Revision
						<select className="rounded border bg-background p-1.5 text-sm" value={current.id} disabled={busy} onChange={(event) => select(event.target.value)}>
							{all.filter((rev) => rev.artifact === current.artifact).reverse().map((rev) => <option key={rev.id} value={rev.id}>v{rev.number} · {date(rev.at)}</option>)}
						</select>
					</label>
				</div>
				<div role="group" aria-label="Review view mode" className="inline-flex rounded border bg-muted/40 p-0.5">
					<Button size="sm" variant={viewMode === 'overview' ? 'secondary' : 'ghost'} aria-pressed={viewMode === 'overview'} onClick={() => setViewMode('overview')}>Overview</Button>
					<Button size="sm" variant={viewMode === 'compare' ? 'secondary' : 'ghost'} disabled={!canCompare} aria-pressed={viewMode === 'compare'} onClick={() => { setCompareBase(null); setViewMode(viewMode === 'compare' ? 'open' : 'compare') }}>Compare</Button>
					<Button size="sm" variant={viewMode === 'open' ? 'secondary' : 'ghost'} aria-pressed={viewMode === 'open'} onClick={() => setViewMode('open')}>Open</Button>
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<Button size="sm" variant="outline" onClick={() => void openBesideOnCanvas(current, current, 'button')}>Open beside view</Button>
				<Button size="sm" variant={handoffOpen ? 'secondary' : 'outline'} aria-expanded={handoffOpen} onClick={() => setHandoffOpen((open) => !open)}>Copycat / Source Handoff</Button>
				{canvasStatus && <span role="status" className="text-xs text-muted-foreground">{canvasStatus}</span>}
			</div>
			{handoffOpen && handoffCard && <section aria-label="Copycat and source handoff" className="space-y-3 rounded-md border bg-muted/20 p-3 text-sm">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h3 className="font-medium">Copycat / Source Handoff · {handoffCard.route}</h3>
						<p className="text-xs text-muted-foreground">Pinned route key: <code>{handoffCard.routeKey}</code> · {handoffCard.revision?.label ?? `v${current.number}`}</p>
					</div>
					<Button size="sm" onClick={() => void placeHandoffOnCanvas(current)}>Place handoff card on canvas</Button>
				</div>
				<div className="grid gap-2 md:grid-cols-2">
					<label className="grid gap-1 text-xs font-medium">Source file
						<input type="text" className="rounded border bg-background px-2 py-1 text-sm" placeholder="app/Review.tsx" value={handoffSourceFile} onChange={(event) => setHandoffSourceFile(event.target.value)} />
					</label>
					<label className="grid gap-1 text-xs font-medium">Viewport
						<input type="text" className="rounded border bg-background px-2 py-1 text-sm" placeholder="1440x900" value={handoffViewport} onChange={(event) => setHandoffViewport(event.target.value)} />
					</label>
					<label className="grid gap-1 text-xs font-medium">Copycat URL (http/https)
						<input type="url" className="rounded border bg-background px-2 py-1 text-sm" placeholder="https://copycat.example/..." value={handoffCopycatUrl} onChange={(event) => setHandoffCopycatUrl(event.target.value)} />
					</label>
					<label className="grid gap-1 text-xs font-medium">Live app URL (http/https)
						<input type="url" className="rounded border bg-background px-2 py-1 text-sm" placeholder="https://app.example/..." value={handoffAppUrl} onChange={(event) => setHandoffAppUrl(event.target.value)} />
					</label>
				</div>
				{handoffCard.rejected.length > 0 && <ul role="alert" className="space-y-1 text-xs text-destructive">
					{handoffCard.rejected.map((item) => <li key={`${item.field}:${item.reason}`}>Rejected {item.field}: {item.reason}</li>)}
				</ul>}
				{(handoffCard.actions.length > 0 || handoffCard.links.app) && <div className="flex flex-wrap items-center gap-2">
					{handoffCard.actions.map((action) => action.url
						? <a key={action.kind} href={action.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded border bg-background px-2.5 py-1 text-xs font-medium underline-offset-4 hover:underline">{action.label}</a>
						: <span key={action.kind} className="inline-flex items-center rounded border bg-background px-2.5 py-1 text-xs font-mono">{action.sourceFile}</span>)}
					{handoffCard.links.app && <LivePreviewTrigger id={handoffCard.key} url={handoffCard.links.app} title={`${current.title} · ${handoffCard.route}`} />}
				</div>}
			</section>}
			{viewMode === 'overview' && <section aria-label="Review overview" className="space-y-2">
				<p className="text-xs text-muted-foreground">Click a card to open it, or Cmd/Ctrl-click (or use Open beside view) to place it beside the active route frame on the canvas.</p>
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{artifacts.map((rev) => {
						const revNotes = review?.notes.filter((n) => n.revision === rev.id && !n.closedAt).length ?? 0
						const isCurrent = rev.artifact === current.artifact
						return <article key={rev.artifact} className={`flex flex-col justify-between gap-3 rounded-md border p-3 ${isCurrent ? 'border-blue-500 bg-blue-500/5' : ''}`}>
							<button type="button" className="space-y-1 text-left" onClick={(event) => handleOverviewCardClick(event, rev)}>
								<p className="text-sm font-semibold">{rev.title}</p>
								<p className="text-xs text-muted-foreground"><code>{rev.artifact}</code> · v{rev.number} · {revNotes} open {revNotes === 1 ? 'note' : 'notes'}</p>
								{rev.caption && <p className="line-clamp-2 text-xs text-muted-foreground">{rev.caption}</p>}
							</button>
							<div className="flex flex-wrap gap-1.5">
								<Button size="sm" variant="outline" onClick={() => void openBesideOnCanvas(current, rev, 'button')}>Open beside view</Button>
								<Button size="sm" variant="ghost" onClick={() => { select(rev.id); setHandoffOpen(true); setViewMode('open') }}>Copycat / Source Handoff</Button>
							</div>
						</article>
					})}
				</div>
			</section>}
			{viewMode !== 'overview' && <>
				{current.caption && <p className="whitespace-pre-wrap break-words text-sm">{current.caption}</p>}
				<div className={previous ? 'grid gap-3 md:grid-cols-2' : 'grid gap-3'}>
					{previous && <figure className="min-w-0">
						<figcaption className="pb-1 text-xs font-medium">Before · v{previous.number}</figcaption>
						{before?.url ? <img src={before.url} alt={previous.title} className="w-full rounded border" /> : <p role="status">{before?.error ?? 'Loading previous screenshot…'}</p>}
					</figure>}
					<figure className="min-w-0">
						<figcaption className="pb-1 text-xs font-medium">{previous ? `After · v${current.number}` : 'Select a point on the screenshot to leave feedback.'}</figcaption>
						{screenshot?.url ? <div className="relative">
							<button type="button" disabled={busy} className="block w-full cursor-crosshair rounded outline outline-1 outline-border" aria-label="Place feedback pin on screenshot" onClick={pick}>
								<img src={screenshot.url} alt={current.title} className="w-full" />
							</button>
							{notes.map((note, i) => <button type="button" key={note.id} aria-label={`Show note ${i + 1}`} aria-pressed={active === note.id} className={`${marker} ${note.closedAt ? 'opacity-60' : ''} aria-pressed:ring-2 aria-pressed:ring-blue-500`} style={{ left: `${note.pin.x * 100}%`, top: `${note.pin.y * 100}%` }} onClick={() => {
								setActive(note.id)
								document.getElementById(`review-note-${note.id}`)?.scrollIntoView({ block: 'nearest' })
							}}>{i + 1}</button>)}
							{pin && <span aria-hidden className={`${marker} pointer-events-none`} style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}>+</span>}
						</div> : <p role="status">{screenshot?.error ?? 'Loading screenshot…'}</p>}
					</figure>
				</div>
				{pin && <form className="space-y-2" onSubmit={(event) => {
					event.preventDefault()
					void mutate({ op: 'pin', revision: current.id, pin, author: 'Reviewer', text: draft })
				}}>
					<label className="block text-sm font-medium" htmlFor="review-draft">Feedback</label>
					<Textarea id="review-draft" required maxLength={4000} value={draft} onChange={(event) => setDraft(event.target.value)} />
					<Button type="submit" size="sm" disabled={busy || !draft.trim()}>Post feedback</Button>
					<Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setPin(null); setDraft('') }}>Cancel</Button>
				</form>}
				{writeError && <p role="alert" className="text-sm text-destructive">{writeError}</p>}
				{notes.length > 0 && <ol aria-label="Feedback" className="space-y-2">
					{notes.map((note, i) => <li key={note.id} id={`review-note-${note.id}`} className={`space-y-2 rounded border p-3 text-sm ${active === note.id ? 'border-blue-500' : ''}`}>
						<p className="text-xs text-muted-foreground">{i + 1} · {note.author} · {date(note.at)} · {note.closedAt ? 'Closed' : note.reply ? 'Answered' : 'Awaiting reply'}</p>
						<p className="whitespace-pre-wrap break-words">{note.text}</p>
						{note.reply && <div className="space-y-1 border-l-2 pl-3">
							<p className="text-xs text-muted-foreground">Reply · {note.reply.producer}</p>
							<p className="whitespace-pre-wrap break-words">{note.reply.text}</p>
							{note.reply.replacement && <Button variant="outline" size="sm" onClick={() => { select(note.reply!.replacement!); setCompareBase(note.revision); setViewMode('compare') }}>View revised screenshot</Button>}
						</div>}
						{!note.closedAt && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void mutate({ op: 'close', note: note.id })}>Close note</Button>}
					</li>)}
				</ol>}
			</>}
		</>}
	</div>
}
