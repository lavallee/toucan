import { useMemo, useState } from 'react'
import { MousePointerClickIcon, PencilLineIcon, RefreshCwIcon, ShieldAlertIcon, SparklesIcon } from 'lucide-react'
import { Button } from '@lyra-forge/leyline/ui/button'
import { cn } from '@/lib/utils'
import {
	buildIterationPrompt,
	buildSandboxedSrcDoc,
	collectFrameAnnotations,
	MAKE_REAL_SANDBOX,
} from '../lib/make-real.mjs'

export type MakeRealInteractionMode = 'interact' | 'annotate'

export interface MakeRealFrameBox {
	id?: string
	key?: string
	x: number
	y: number
	w: number
	h: number
}

export type MakeRealAnnotation = ReturnType<typeof collectFrameAnnotations>[number]
export type MakeRealIterationPacket = ReturnType<typeof buildIterationPrompt>

export interface MakeRealFrameProps {
	/** Stable canvas key for this Make Real frame. */
	frameKey: string
	/** Display title shown in the frame header and document `<title>`. */
	title?: string
	/** Generated component HTML markup. */
	html: string
	/** Optional generated CSS injected into `<style>`. */
	css?: string
	/** Optional generated JS injected into `<script>`. */
	js?: string
	/** Opt-in network access inside the sandboxed CSP (defaults to false). */
	allowNetwork?: boolean
	/** Initial interaction mode: `'interact'` lets users click buttons/forms; `'annotate'` disables iframe pointer-events so humans can sketch/drop stickies on top. */
	initialMode?: MakeRealInteractionMode
	/** Optional controlled mode override. */
	mode?: MakeRealInteractionMode
	/** Callback fired when toggling between `'annotate'` and `'interact'`. */
	onModeChange?: (mode: MakeRealInteractionMode) => void
	/** Frame bounding box on the canvas, used with `shapes` and `threads` to capture overlaid annotations. */
	frameBox?: MakeRealFrameBox
	/** Canvas shapes to check for overlapping sticky notes, sketches, and marks. */
	shapes?: Array<Record<string, any>>
	/** Canvas comment threads to check for overlapping or pinned feedback. */
	threads?: Array<Record<string, any>>
	/** Optional pre-collected annotations (overrides automatic `collectFrameAnnotations` when provided). */
	annotations?: MakeRealAnnotation[]
	/** Callback invoked when the user clicks "Iterate with annotations". */
	onIterate?: (packet: MakeRealIterationPacket) => void
	className?: string
}

/**
 * Sandboxed Make Real HTML/component frame with an explicit "Annotate on top" vs "Interact" toggle
 * and one-click "Iterate with annotations" handoff.
 * Runs generated HTML/CSS/JS inside an opaque sandboxed `<iframe sandbox="allow-scripts" srcDoc={...} />`.
 */
export function MakeRealFrame({
	frameKey,
	title = 'Make Real Frame',
	html,
	css = '',
	js = '',
	allowNetwork = false,
	initialMode = 'interact',
	mode: controlledMode,
	onModeChange,
	frameBox,
	shapes,
	threads,
	annotations: explicitAnnotations,
	onIterate,
	className,
}: MakeRealFrameProps) {
	const [internalMode, setInternalMode] = useState<MakeRealInteractionMode>(initialMode)
	const [reloadNonce, setReloadNonce] = useState(0)

	const mode = controlledMode ?? internalMode
	const annotating = mode === 'annotate'

	const setMode = (next: MakeRealInteractionMode) => {
		if (controlledMode === undefined) setInternalMode(next)
		onModeChange?.(next)
	}

	const compiled = useMemo(() => {
		try {
			return {
				ok: true as const,
				srcDoc: buildSandboxedSrcDoc(html, { css, js, title, allowNetwork }),
				error: null,
			}
		} catch (err) {
			return {
				ok: false as const,
				srcDoc: null,
				error: err instanceof Error ? err.message : 'Unable to build sandboxed component document.',
			}
		}
	}, [html, css, js, title, allowNetwork])

	const capturedAnnotations = useMemo(() => {
		if (Array.isArray(explicitAnnotations)) return explicitAnnotations
		if (!frameBox) return []
		try {
			return collectFrameAnnotations(frameBox, shapes ?? [], threads ?? [])
		} catch {
			return []
		}
	}, [explicitAnnotations, frameBox, shapes, threads])

	const handleIterate = () => {
		if (!onIterate) return
		const packet = buildIterationPrompt({
			frameKey,
			title,
			currentHtml: html,
			annotations: capturedAnnotations,
		})
		onIterate(packet)
	}

	return (
		<section
			aria-label={`Make Real frame: ${title}`}
			data-make-real-frame={frameKey}
			data-make-real-mode={mode}
			className={cn(
				'toucan-ui flex h-full w-full flex-col overflow-hidden rounded-xl border bg-background text-sm shadow-sm',
				className,
			)}
		>
			<header className="flex flex-wrap items-center gap-1.5 border-b bg-muted/30 px-2.5 py-1.5">
				<div className="min-w-0 flex-1">
					<h3 className="truncate text-xs font-medium">{title}</h3>
				</div>

				<div className="flex items-center gap-0.5 rounded-md border bg-background p-0.5" role="group" aria-label="Frame interaction mode">
					<Button
						type="button"
						variant={annotating ? 'secondary' : 'ghost'}
						size="xs"
						aria-pressed={annotating}
						onClick={() => setMode('annotate')}
						title="Disable iframe pointer events so you can sketch or drop sticky notes directly on top"
					>
						<PencilLineIcon className="size-3.5" />
						<span>Annotate on top</span>
					</Button>
					<Button
						type="button"
						variant={!annotating ? 'secondary' : 'ghost'}
						size="xs"
						aria-pressed={!annotating}
						onClick={() => setMode('interact')}
						title="Enable iframe pointer events to test buttons, inputs, and live interactions"
					>
						<MousePointerClickIcon className="size-3.5" />
						<span>Interact</span>
					</Button>
				</div>

				{compiled.ok && (
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label="Reload sandboxed component"
						title="Reload sandboxed component"
						onClick={() => setReloadNonce((n) => n + 1)}
					>
						<RefreshCwIcon className="size-3.5" />
					</Button>
				)}

				{onIterate && (
					<Button
						type="button"
						variant="default"
						size="xs"
						onClick={handleIterate}
						title="Send current HTML and overlaid annotations to the next agent turn"
					>
						<SparklesIcon className="size-3.5" />
						<span>Iterate with annotations</span>
						{capturedAnnotations.length > 0 && (
							<span className="ml-0.5 rounded-full bg-primary-foreground/20 px-1.5 text-[10px] font-semibold">
								{capturedAnnotations.length}
							</span>
						)}
					</Button>
				)}
			</header>

			<div className="relative min-h-0 flex-1 bg-white">
				{compiled.ok ? (
					<iframe
						key={`${frameKey}:${reloadNonce}`}
						title={`Sandboxed component: ${title}`}
						sandbox={MAKE_REAL_SANDBOX}
						srcDoc={compiled.srcDoc}
						referrerPolicy="no-referrer"
						className={cn(
							'h-full w-full border-0 bg-white',
							annotating ? 'pointer-events-none select-none' : 'pointer-events-auto',
						)}
					/>
				) : (
					<div role="alert" className="flex h-full flex-col items-center justify-center gap-2 bg-muted/20 p-6 text-center">
						<ShieldAlertIcon className="size-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />
						<p className="text-sm font-medium">Sandboxed frame blocked</p>
						<p className="max-w-md text-xs text-muted-foreground">{compiled.error}</p>
					</div>
				)}
			</div>
		</section>
	)
}
