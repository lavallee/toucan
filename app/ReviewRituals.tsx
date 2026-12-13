import { useEffect, useMemo, useRef, useState } from 'react'
import { MinusIcon, PauseIcon, PlayIcon, PlusIcon, RotateCcwIcon, TimerIcon, TrophyIcon } from 'lucide-react'
import { Button } from '@lyra-forge/leyline/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@lyra-forge/leyline/ui/popover'
import { Separator } from '@lyra-forge/leyline/ui/separator'
import {
	createReviewTimer,
	createVoteStore,
	DEFAULT_MAX_VOTES_PER_ACTOR,
	STAMP_KINDS,
	STAMP_PALETTE,
	TIMER_PRESETS,
	type SerializedVoteStore,
	type StampKind,
	type TimerPresetId,
} from '../lib/review-rituals.mjs'

export interface ReviewRitualsProps {
	/** Keys of currently selected frames or shapes on the canvas. */
	selectedKeys?: string[]
	/** Actor casting votes (e.g. 'human' or '@architect'). Defaults to 'human'. */
	actor?: string
	/** Optional external vote store; a local store is created when omitted. */
	voteStore?: ReturnType<typeof createVoteStore>
	/** Optional external review timer; a local timer is created when omitted. */
	timer?: ReturnType<typeof createReviewTimer>
	/** Maximum votes per actor when creating a local vote store (default 5). */
	maxVotesPerActor?: number
	/** Called whenever a vote is added or removed. */
	onVotesChange?: (state: SerializedVoteStore) => void
	/** Called once when the running timer reaches 00:00. */
	onTimerDone?: () => void
	/** Optional className appended to the bar container. */
	className?: string
}

const STAMP_TONE_CLASSES: Record<StampKind, string> = {
	dot: 'text-blue-600 dark:text-blue-400',
	ship: 'text-emerald-600 dark:text-emerald-400',
	question: 'text-amber-600 dark:text-amber-400',
	risk: 'text-rose-600 dark:text-rose-400',
}

/**
 * Compact review-rituals bar for async architecture reviews:
 * quick review timer presets/controls and FigJam-style voting dots & reaction stamps
 * for the currently selected frames or shapes. Engine-neutral.
 */
export function ReviewRituals({
	selectedKeys = [],
	actor = 'human',
	voteStore: externalStore,
	timer: externalTimer,
	maxVotesPerActor = DEFAULT_MAX_VOTES_PER_ACTOR,
	onVotesChange,
	onTimerDone,
	className,
}: ReviewRitualsProps) {
	const localStoreRef = useRef<ReturnType<typeof createVoteStore> | null>(null)
	if (!externalStore && !localStoreRef.current) {
		localStoreRef.current = createVoteStore({ maxVotesPerActor })
	}
	const store = externalStore ?? localStoreRef.current!

	const localTimerRef = useRef<ReturnType<typeof createReviewTimer> | null>(null)
	if (!externalTimer && !localTimerRef.current) {
		localTimerRef.current = createReviewTimer()
	}
	const timer = externalTimer ?? localTimerRef.current!

	const [voteTick, setVoteTick] = useState(0)
	const [timerSnap, setTimerSnap] = useState(() => timer.snapshot())
	const prevStatusRef = useRef(timerSnap.status)

	useEffect(() => {
		setTimerSnap(timer.snapshot())
	}, [timer])

	useEffect(() => {
		if (timerSnap.status !== 'running') return
		const id = window.setInterval(() => {
			setTimerSnap(timer.snapshot())
		}, 250)
		return () => window.clearInterval(id)
	}, [timer, timerSnap.status])

	useEffect(() => {
		const prev = prevStatusRef.current
		prevStatusRef.current = timerSnap.status
		if (prev === 'running' && timerSnap.status === 'done') {
			onTimerDone?.()
		}
	}, [timerSnap.status, onTimerDone])

	const normalizedActor = actor.trim() || 'human'
	const activeKeys = useMemo(
		() => [...new Set(selectedKeys.map((k) => k.trim()).filter(Boolean))],
		[selectedKeys],
	)
	const primaryKey = activeKeys.length === 1 ? activeKeys[0] : null

	const actorBudget = useMemo(() => {
		void voteTick
		return store.votesForActor(normalizedActor)
	}, [store, normalizedActor, voteTick])

	const selectedStampCounts = useMemo(() => {
		void voteTick
		const counts: Record<StampKind, number> = { dot: 0, ship: 0, question: 0, risk: 0 }
		for (const key of activeKeys) {
			const t = store.tally({ targetKey: key })
			for (const kind of STAMP_KINDS) counts[kind] += t.byStamp[kind]
		}
		return counts
	}, [store, activeKeys, voteTick])

	const leaderboard = useMemo(() => {
		void voteTick
		return store.leaderboard()
	}, [store, voteTick])

	const totalVotes = useMemo(
		() => leaderboard.reduce((sum, entry) => sum + entry.total, 0),
		[leaderboard],
	)

	const startPreset = (preset: TimerPresetId) => {
		setTimerSnap(timer.start(preset))
	}

	const toggleTimer = () => {
		if (timerSnap.status === 'running') {
			setTimerSnap(timer.pause())
		} else if (timerSnap.status === 'paused') {
			setTimerSnap(timer.resume())
		} else {
			setTimerSnap(timer.start('5m'))
		}
	}

	const addMinute = () => {
		setTimerSnap(timer.addTime(60_000))
	}

	const resetTimer = () => {
		setTimerSnap(timer.reset())
	}

	const handleCast = (stamp: StampKind) => {
		if (!activeKeys.length) return
		let changed = false
		for (const targetKey of activeKeys) {
			const res = store.castVote({ actor: normalizedActor, targetKey, stamp })
			if (res.ok) changed = true
			else break
		}
		if (changed) {
			setVoteTick((n) => n + 1)
			onVotesChange?.(store.toJSON())
		}
	}

	const handleRemove = (stamp: StampKind) => {
		if (!activeKeys.length) return
		for (let i = activeKeys.length - 1; i >= 0; i--) {
			const res = store.removeVote({ actor: normalizedActor, targetKey: activeKeys[i], stamp })
			if (res.ok) {
				setVoteTick((n) => n + 1)
				onVotesChange?.(store.toJSON())
				return
			}
		}
	}

	const canVote = activeKeys.length > 0 && actorBudget.remaining > 0
	const timerDone = timerSnap.status === 'done'

	return (
		<div
			className={[
				'toucan-ui flex items-center gap-1.5 rounded-lg border bg-background px-2 py-1 text-xs shadow-sm',
				className,
			]
				.filter(Boolean)
				.join(' ')}
			role="toolbar"
			aria-label="Review rituals"
		>
			{/* Quick review timer */}
			<div className="flex items-center gap-1" aria-label="Review timer">
				<Popover>
					<PopoverTrigger asChild>
						<Button
							variant={timerDone ? 'destructive' : 'ghost'}
							size="xs"
							className="font-mono tabular-nums"
							title="Quick review timer presets"
						>
							<TimerIcon />
							<span>{timerSnap.formatted}</span>
						</Button>
					</PopoverTrigger>
					<PopoverContent align="start" className="w-48 p-2 text-xs">
						<div className="mb-1.5 font-medium text-muted-foreground">Quick timer</div>
						<div className="grid grid-cols-4 gap-1">
							{TIMER_PRESETS.map((p) => (
								<Button
									key={p.id}
									variant={timerSnap.preset === p.id && timerSnap.status !== 'idle' ? 'default' : 'outline'}
									size="xs"
									onClick={() => startPreset(p.id)}
								>
									{p.label}
								</Button>
							))}
						</div>
					</PopoverContent>
				</Popover>

				<Button
					variant="ghost"
					size="icon-xs"
					onClick={toggleTimer}
					aria-label={timerSnap.status === 'running' ? 'Pause timer' : 'Start or resume timer'}
					title={timerSnap.status === 'running' ? 'Pause timer' : timerSnap.status === 'paused' ? 'Resume timer' : 'Start 5m timer'}
				>
					{timerSnap.status === 'running' ? <PauseIcon /> : <PlayIcon />}
				</Button>

				<Button
					variant="ghost"
					size="xs"
					onClick={addMinute}
					aria-label="Add 1 minute"
					title="Add 1 minute"
				>
					<PlusIcon />
					<span>1m</span>
				</Button>

				{timerSnap.status !== 'idle' && (
					<Button
						variant="ghost"
						size="icon-xs"
						onClick={resetTimer}
						aria-label="Reset timer"
						title="Reset timer"
					>
						<RotateCcwIcon />
					</Button>
				)}
			</div>

			<Separator orientation="vertical" className="h-4" />

			{/* Voting dots & reaction stamps */}
			<div className="flex items-center gap-1" aria-label="Voting dots and stamps">
				<span className="max-w-28 truncate text-muted-foreground" title={primaryKey ?? undefined}>
					{primaryKey ?? (activeKeys.length > 1 ? `${activeKeys.length} selected` : 'Select frame')}
				</span>

				{STAMP_KINDS.map((kind) => {
					const meta = STAMP_PALETTE[kind]
					const count = selectedStampCounts[kind]
					return (
						<div key={kind} className="inline-flex items-center">
							<Button
								variant={count > 0 ? 'secondary' : 'ghost'}
								size="xs"
								disabled={!canVote}
								onClick={() => handleCast(kind)}
								title={
									!activeKeys.length
										? 'Select a frame or shape to vote'
										: actorBudget.remaining === 0
											? `${normalizedActor} has no votes remaining`
											: `Cast ${meta.label} (${actorBudget.remaining} left)`
								}
								aria-label={`Cast ${meta.label} stamp`}
							>
								<span className={STAMP_TONE_CLASSES[kind]} aria-hidden="true">
									{meta.glyph}
								</span>
								<span className="font-mono tabular-nums">{count}</span>
							</Button>
							{count > 0 && (
								<Button
									variant="ghost"
									size="icon-xs"
									className="size-5 text-muted-foreground"
									onClick={() => handleRemove(kind)}
									aria-label={`Remove ${meta.label} stamp`}
									title={`Remove your ${meta.label} stamp`}
								>
									<MinusIcon />
								</Button>
							)}
						</div>
					)
				})}

				<span
					className="px-1 font-mono text-[11px] tabular-nums text-muted-foreground"
					title={`${actorBudget.remaining} of ${actorBudget.maxVotesPerActor} votes left for ${normalizedActor}`}
				>
					{actorBudget.remaining}/{actorBudget.maxVotesPerActor}
				</span>

				<Popover>
					<PopoverTrigger asChild>
						<Button variant="outline" size="xs" title="Review vote leaderboard" aria-label="Vote leaderboard">
							<TrophyIcon />
							<span className="font-mono tabular-nums">{totalVotes}</span>
						</Button>
					</PopoverTrigger>
					<PopoverContent align="end" className="w-72 p-2 text-xs">
						<div className="mb-1.5 flex items-center justify-between">
							<span className="font-medium">Vote leaderboard</span>
							<span className="font-mono text-[11px] text-muted-foreground">
								{totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
							</span>
						</div>
						{leaderboard.length === 0 ? (
							<p className="py-2 text-center text-muted-foreground">No votes cast yet.</p>
						) : (
							<ol className="max-h-60 space-y-1 overflow-auto">
								{leaderboard.map((entry, idx) => (
									<li
										key={entry.targetKey}
										className="flex items-center justify-between gap-2 rounded-md border px-2 py-1"
									>
										<div className="min-w-0 flex-1">
											<div className="truncate font-medium">
												<span className="mr-1 font-mono text-muted-foreground">#{idx + 1}</span>
												{entry.targetKey}
											</div>
											<div className="flex items-center gap-2 text-[11px] text-muted-foreground">
												{STAMP_KINDS.filter((k) => entry.byStamp[k] > 0).map((k) => (
													<span key={k} className="font-mono">
														<span className={STAMP_TONE_CLASSES[k]}>{STAMP_PALETTE[k].glyph}</span>
														{entry.byStamp[k]}
													</span>
												))}
											</div>
										</div>
										<span className="font-mono font-semibold tabular-nums">{entry.total}</span>
									</li>
								))}
							</ol>
						)}
					</PopoverContent>
				</Popover>
			</div>
		</div>
	)
}
