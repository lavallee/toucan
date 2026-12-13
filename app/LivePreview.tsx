import { useState, useSyncExternalStore } from 'react'
import { ExternalLinkIcon, MonitorIcon, PlayIcon, RefreshCwIcon, ShieldAlertIcon, SmartphoneIcon, XIcon } from 'lucide-react'
import { Button } from '@lyra-forge/leyline/ui/button'
import { cn } from '@/lib/utils'
import {
	createLivePreviewState,
	LIVE_PREVIEW_SANDBOX,
	LIVE_PREVIEW_VIEWPORTS,
} from '../lib/live-preview.mjs'

/** Shared single-active-frame controller for opt-in live previews across the canvas. */
export const livePreviewState = createLivePreviewState()

/** Subscribe to a live preview controller (defaults to the shared canvas controller). */
export function useLivePreview(controller = livePreviewState) {
	return useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
}

export interface LivePreviewProps {
	/** Optional custom controller (defaults to the shared single-active-frame controller). */
	controller?: typeof livePreviewState
	/** Optional callback fired when the user explicitly deactivates the preview. */
	onDeactivate?: () => void
	className?: string
}

function toSafeExternalUrl(raw: string | null | undefined): string | null {
	if (!raw) return null
	try {
		const parsed = new URL(raw)
		if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
			return null
		}
		return parsed.href
	} catch {
		return null
	}
}

/**
 * Opt-in live interactive preview frame for cooperating local dev origins.
 * Renders nothing until explicitly activated via `livePreviewState.activate(...)` or `<LivePreviewTrigger />`.
 * Guarantees at most one active iframe, supports 390px Mobile / 1440px Desktop width switching,
 * applies strict sandbox attributes, and falls back gracefully when blocked by origin policy or framing headers.
 */
export function LivePreview({ controller = livePreviewState, onDeactivate, className }: LivePreviewProps) {
	const state = useLivePreview(controller)
	const [reloadNonce, setReloadNonce] = useState(0)

	const active = state.active
	const blocked = state.blocked
	if (!active && !blocked) return null

	const frameability = active?.frameability ?? null
	const isBlocked = Boolean(blocked) || (frameability !== null && !frameability.frameable)
	const displayTitle = active?.title ?? blocked?.title ?? 'Live preview'
	const displayUrl = active?.url ?? blocked?.url ?? null
	const safeExternalUrl = toSafeExternalUrl(displayUrl)
	const blockReason = blocked?.reason ?? frameability?.reason ?? 'Live preview is unavailable for this origin. Open in new tab instead.'
	const currentViewport = active?.viewport ?? 'desktop'
	const frameWidth = active?.width ?? LIVE_PREVIEW_VIEWPORTS.desktop.width

	const handleDeactivate = () => {
		controller.deactivate()
		onDeactivate?.()
	}

	return (
		<section
			aria-label="Live preview"
			onKeyDown={(e) => {
				e.stopPropagation()
				if (e.key === 'Escape') handleDeactivate()
			}}
			className={cn(
				'toucan-ui absolute inset-y-2 right-2 z-[470] flex w-[min(64rem,calc(100%-1rem))] max-w-[calc(100%-1rem)] flex-col overflow-hidden rounded-xl border bg-background text-sm shadow-lg',
				className,
			)}
		>
			<header className="flex flex-wrap items-center gap-1.5 border-b py-1.5 pr-1.5 pl-3">
				<span className="inline-flex size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-xs font-medium">{displayTitle}</h2>
					{displayUrl && (
						<p className="truncate font-mono text-[11px] text-muted-foreground" title={displayUrl}>
							{displayUrl}
						</p>
					)}
				</div>

				{active && !isBlocked && (
					<div className="flex items-center gap-0.5 rounded-md border bg-muted/40 p-0.5" role="group" aria-label="Viewport width">
						<Button
							type="button"
							variant={currentViewport === 'mobile' ? 'secondary' : 'ghost'}
							size="xs"
							aria-pressed={currentViewport === 'mobile'}
							onClick={() => controller.setViewport('mobile')}
							title="Mobile viewport (390px)"
						>
							<SmartphoneIcon className="size-3.5" />
							<span>390px</span>
						</Button>
						<Button
							type="button"
							variant={currentViewport === 'desktop' ? 'secondary' : 'ghost'}
							size="xs"
							aria-pressed={currentViewport === 'desktop'}
							onClick={() => controller.setViewport('desktop')}
							title="Desktop viewport (1440px)"
						>
							<MonitorIcon className="size-3.5" />
							<span>1440px</span>
						</Button>
					</div>
				)}

				{active && !isBlocked && (
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label="Reload live preview"
						title="Reload live preview"
						onClick={() => setReloadNonce((n) => n + 1)}
					>
						<RefreshCwIcon className="size-3.5" />
					</Button>
				)}

				{safeExternalUrl && (
					<Button variant="ghost" size="icon-sm" asChild>
						<a href={safeExternalUrl} target="_blank" rel="noopener noreferrer" aria-label="Open in new tab" title="Open in new tab">
							<ExternalLinkIcon className="size-3.5" />
						</a>
					</Button>
				)}

				<Button
					type="button"
					variant="outline"
					size="xs"
					aria-label="Deactivate live preview"
					title="Deactivate live preview (Esc)"
					onClick={handleDeactivate}
				>
					<XIcon className="size-3.5" />
					<span>Deactivate</span>
				</Button>
			</header>

			{isBlocked ? (
				<div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 bg-muted/20 p-6 text-center">
					<div className="flex max-w-md flex-col items-center gap-2 rounded-lg border bg-background p-5 shadow-xs">
						<ShieldAlertIcon className="size-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />
						<p className="text-sm font-medium">Live preview blocked</p>
						<p className="text-xs text-muted-foreground">{blockReason}</p>
						<div className="mt-2 flex flex-wrap items-center justify-center gap-2">
							{safeExternalUrl && (
								<Button size="sm" asChild>
									<a href={safeExternalUrl} target="_blank" rel="noopener noreferrer">
										<ExternalLinkIcon className="size-3.5" />
										<span>Open in new tab</span>
									</a>
								</Button>
							)}
							<Button type="button" variant="outline" size="sm" onClick={handleDeactivate}>
								Deactivate
							</Button>
						</div>
					</div>
				</div>
			) : (
				<div className="min-h-0 flex-1 overflow-auto bg-muted/30 p-3">
					<div
						className="mx-auto h-full min-h-[420px] overflow-hidden rounded-lg border bg-white shadow-xs transition-[width] duration-150"
						style={{ width: `${frameWidth}px`, maxWidth: currentViewport === 'mobile' ? '100%' : undefined }}
					>
						<iframe
							key={`${active!.id}:${active!.activationSeq}:${reloadNonce}`}
							src={active!.url}
							title={`Live preview: ${displayTitle}`}
							sandbox={LIVE_PREVIEW_SANDBOX}
							referrerPolicy="no-referrer"
							className="h-full w-full border-0 bg-white"
						/>
					</div>
				</div>
			)}
		</section>
	)
}

export interface LivePreviewTriggerProps {
	id?: string
	url: string
	title?: string
	viewport?: 'mobile' | 'desktop'
	headers?: Headers | Record<string, string | string[]> | [string, string][]
	extraAllowlist?: string[]
	controller?: typeof livePreviewState
	className?: string
}

/** Opt-in toggle button that activates or deactivates a single live preview frame for a target URL. */
export function LivePreviewTrigger({
	id,
	url,
	title,
	viewport = 'desktop',
	headers,
	extraAllowlist,
	controller = livePreviewState,
	className,
}: LivePreviewTriggerProps) {
	const state = useLivePreview(controller)
	const targetId = id ?? url
	const activeHere = state.active?.id === targetId || state.active?.url === url

	return (
		<Button
			type="button"
			variant={activeHere ? 'secondary' : 'outline'}
			size="xs"
			aria-pressed={activeHere}
			className={className}
			onClick={() => {
				if (activeHere) {
					controller.deactivate(state.active?.id)
					return
				}
				controller.activate({
					id: targetId,
					url,
					title,
					viewport,
					headers,
					hostOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
					extraAllowlist,
				})
			}}
		>
			{activeHere ? <XIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
			<span>{activeHere ? 'Deactivate preview' : 'Live preview'}</span>
		</Button>
	)
}
