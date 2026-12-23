import { climbRoundName, type Engine, type HostClimbRound } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Slider } from '@dfs/ui/components/ui/slider'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Pause, Play } from 'lucide-react'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { SegmentedChoice } from '@/components/segmented-choice'
import { FramePlayer } from '@/hyperframes/frame-player'
import type { FrameTimeline } from '@/hyperframes/timeline-message'
import { RENEW_MS } from '@/hyperframes/use-sandbox-pass'
import { requestClimbPlay } from '@/lib/api'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import { roundPlayerCopy } from '../copy/climb/round-player'
import { secondsText } from './climb'

export type Side = 'a' | 'b'
export interface SeekRequest {
  seconds: number
  nonce: number
}

interface Page {
  engine: Engine | null
  path: string | null
  error: string | null
}

const NO_PAGE: Page = { engine: null, path: null, error: null }

function useRoundPage(climbId: string, n: number): Page {
  const [page, setPage] = useState<Page>(NO_PAGE)
  const pass = useRef<string | null>(null)
  useEffect(() => {
    let live = true
    pass.current = null
    setPage(NO_PAGE)
    const renew = async () => {
      try {
        const issued = await requestClimbPlay(climbId, n, pass.current)
        if (!live) return
        pass.current = issued.pass
        setPage({ engine: issued.engine, path: issued.path, error: null })
      } catch (error) {
        if (live && pass.current === null) setPage({ ...NO_PAGE, error: (error as Error).message })
      }
    }
    void renew()
    const timer = setInterval(() => void renew(), RENEW_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [climbId, n])
  return page
}

interface SideEvents {
  timeline: (side: Side, timeline: FrameTimeline) => void
  frame: (side: Side, frame: number) => void
  playing: (side: Side, playing: boolean) => void
  fault: (side: Side, message: string | null) => void
  waiting: (side: Side, waiting: boolean) => void
}

function useSidePlayer(side: Side, { engine, path }: Page, events: RefObject<SideEvents>) {
  const player = useRef<FramePlayer | null>(null)
  const loaded = useRef<string | null>(null)
  const pageRef = useRef({ engine, path })
  pageRef.current = { engine, path }
  const attach = useCallback(
    (host: HTMLDivElement | null) => {
      player.current?.destroy()
      player.current = null
      loaded.current = null
      if (!host) return
      const created = new FramePlayer(
        host,
        {
          onTimeline: (timeline) => events.current.timeline(side, timeline),
          onFacts: () => {},
          onFrame: (frame) => events.current.frame(side, frame),
          onPlaying: (playing) => events.current.playing(side, playing),
          onEnded: () => {},
          onFaults: (faults) =>
            events.current.fault(side, faults.find((fault) => fault.kind === 'error')?.message ?? null),
          onWaiting: (waiting) => events.current.waiting(side, waiting),
        },
        { frame: 0, muted: true },
      )
      player.current = created
      const page = pageRef.current
      if (page.path && page.engine) {
        loaded.current = page.path
        created.load(page.path, page.engine)
      }
    },
    [side, events],
  )
  useEffect(() => {
    if (!path || !engine || !player.current || loaded.current === path) return
    loaded.current = path
    player.current.load(path, engine)
  }, [engine, path])
  return { attach, player }
}

const OTHER: Record<Side, Side> = { a: 'b', b: 'a' }

function frameAt(seconds: number, timeline: FrameTimeline) {
  return Math.min(Math.round(seconds * timeline.fps), timeline.durationInFrames - 1)
}

export function RoundPlayer({
  climbId,
  a,
  b,
  side,
  onSide,
  seek,
}: {
  climbId: string
  a: HostClimbRound
  b: HostClimbRound
  side: Side
  onSide: (side: Side) => void
  seek: SeekRequest | null
}) {
  const copy = useCopy(roundPlayerCopy)

  const pages: Record<Side, Page> = { a: useRoundPage(climbId, a.n), b: useRoundPage(climbId, b.n) }
  const [timelines, setTimelines] = useState<Record<Side, FrameTimeline | null>>({ a: null, b: null })
  const [faults, setFaults] = useState<Record<Side, string | null>>({ a: null, b: null })
  const [waiting, setWaiting] = useState<Record<Side, boolean>>({ a: true, b: true })
  const [seconds, setSeconds] = useState(0)
  const [playing, setPlaying] = useState(false)
  const sideRef = useRef(side)
  sideRef.current = side
  const timelinesRef = useRef(timelines)
  timelinesRef.current = timelines
  const events = useRef<SideEvents>({
    timeline: (which, timeline) => setTimelines((current) => ({ ...current, [which]: timeline })),
    frame: (which, frame) => {
      const fps = timelinesRef.current[which]?.fps
      if (which === sideRef.current && fps) setSeconds(frame / fps)
    },
    playing: (which, next) => {
      if (which === sideRef.current) setPlaying(next)
    },
    fault: (which, message) => setFaults((current) => ({ ...current, [which]: message })),
    waiting: (which, next) => setWaiting((current) => ({ ...current, [which]: next })),
  })
  const players: Record<Side, ReturnType<typeof useSidePlayer>> = {
    a: useSidePlayer('a', pages.a, events),
    b: useSidePlayer('b', pages.b, events),
  }
  const playersRef = useRef(players)
  playersRef.current = players

  const pending = useRef<Record<Side, number | null>>({ a: null, b: null })

  const seekBoth = useCallback((target: number) => {
    setSeconds(target)
    for (const which of ['a', 'b'] as const) {
      const timeline = timelinesRef.current[which]
      const player = playersRef.current[which].player.current
      pending.current[which] = timeline && player ? null : target
      if (timeline && player) player.seek(frameAt(target, timeline))
    }
  }, [])

  useEffect(() => {
    if (seek) seekBoth(seek.seconds)
  }, [seek, seekBoth])

  useEffect(() => {
    for (const which of ['a', 'b'] as const) {
      const target = pending.current[which]
      const timeline = timelines[which]
      const player = playersRef.current[which].player.current
      if (target === null || !timeline || !player) continue
      pending.current[which] = null
      player.seek(frameAt(target, timeline))
    }
  }, [timelines])

  const switchTo = (next: Side) => {
    if (next === side) return
    const from = players[side].player.current
    const to = players[next].player.current
    const resume = from?.isPlaying() ?? false
    from?.pause()
    from?.setMuted(true)
    const timeline = timelines[next]
    if (to && timeline) to.seek(frameAt(seconds, timeline))
    to?.setMuted(false)
    if (resume) to?.play()
    setPlaying(resume)
    onSide(next)
  }

  const toggle = () => {
    const player = players[side].player.current
    if (!player) return
    if (player.isPlaying()) {
      player.pause()
      return
    }
    player.setMuted(false)
    player.play()
  }

  const shown = timelines[side] ?? timelines[OTHER[side]]
  const duration = shown ? shown.durationInFrames / shown.fps : 0
  const problem = pages[side].error ?? faults[side]
  const busy = !problem && (waiting[side] || !pages[side].path)
  const ratio = shown ? `${shown.width} / ${shown.height}` : '9 / 16'

  return (
    <div className="flex flex-col gap-2" data-testid="climb-player">
      <div className="flex justify-center rounded-lg border bg-muted/40 p-2">
        <div className="relative h-[60svh] max-w-full overflow-hidden" style={{ aspectRatio: ratio }}>
          {(['a', 'b'] as const).map((which) => (
            <div
              key={which}
              ref={players[which].attach}
              className={cn('absolute inset-0', which === side ? 'visible' : 'invisible')}
              data-testid={`climb-player-${which}`}
            />
          ))}
          {busy ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner className="size-5 text-muted-foreground" />
            </div>
          ) : null}
          {problem ? (
            <div className="absolute inset-0 flex items-center justify-center bg-background/80 p-4">
              <p className={cn('text-center text-muted-foreground text-sm', WRAP_AT_PUNCTUATION)}>{problem}</p>
            </div>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="icon-sm"
          variant="outline"
          onClick={toggle}
          disabled={busy || Boolean(problem)}
          aria-label={playing ? copy.pause : copy.play}
          data-testid="climb-play"
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <SegmentedChoice
          label={copy.whichRound}
          value={side}
          onChange={switchTo}
          options={[
            { value: 'a', label: climbRoundName(a.n), testId: 'climb-side-a' },
            { value: 'b', label: climbRoundName(b.n), testId: 'climb-side-b' },
          ]}
        />
        <span className="text-muted-foreground text-xs tabular-nums">
          {secondsText(seconds)} / {secondsText(duration)}
        </span>
        <div className="min-w-32 flex-1 px-1">
          <Slider
            min={0}
            max={Math.max(duration, 0.1)}
            step={0.1}
            value={Math.min(seconds, duration)}
            disabled={!shown}
            className="*:data-[slot=slider-control]:min-w-0"
            getAriaLabel={() => copy.time}
            onValueChange={(next) => seekBoth(Array.isArray(next) ? (next[0] ?? 0) : next)}
            data-testid="climb-seek"
          />
        </div>
      </div>
    </div>
  )
}
