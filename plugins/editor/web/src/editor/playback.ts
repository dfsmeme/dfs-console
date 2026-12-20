import { type SyntheticEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { readStored, storageKeys, writeStored } from '@/lib/storage'
import { canLoop, type LoopRange, rangeLoopAfterSeek } from '@/timeline/loop'
import {
  findSegment,
  type RulerRow,
  type RulerSegment,
  type SegmentPlay,
  segmentPlayAfterSeek,
} from '@/timeline/panels'
import type { FrameRange } from '@/timeline/time-range'
import type { FrameStore } from './frame-store'
import { clampFrame } from './timecode'

export type Gesture = SyntheticEvent | Event

interface PlaybackControls {
  isPlaying(): boolean
  play(gesture?: Gesture): void
  pause(): void
}

export function togglePlayback(player: PlaybackControls, gesture: Gesture) {
  if (player.isPlaying()) player.pause()
  else player.play(gesture)
}

export function scrubPlayback(player: () => PlaybackControls | null) {
  let resume = false
  return {
    onScrubStart() {
      const current = player()
      resume = current?.isPlaying() ?? false
      if (resume) current?.pause()
    },
    onScrubEnd(gesture: Gesture) {
      if (resume) player()?.play(gesture)
      resume = false
    },
  }
}

export type PlaybackRange = FrameRange & { loop: boolean }

interface PlaybackOptions {
  store: FrameStore
  durationInFrames: number
  rows: readonly RulerRow[]
  player: () => PlaybackControls | null
  seekTo: (frame: number) => void
  setRange?: (range: PlaybackRange | null) => void
}

export function usePlayback(options: PlaybackOptions) {
  const { store, durationInFrames, rows, setRange } = options
  const controls = useRef(options)
  controls.current = options
  const [rate, setRate] = useState(1)
  const [muted, setMuted] = useState(() => readStored(storageKeys.muted) === '1')
  const changeMuted = useCallback((next: boolean) => {
    setMuted(next)
    writeStored(storageKeys.muted, next ? '1' : '0')
  }, [])

  const [target, setTarget] = useState<LoopRange | SegmentPlay | null>(null)
  const loopRange = target && 'from' in target ? target : null
  const segment = findSegment(rows, target && 'loop' in target ? target.key : null)
  const segmentPlay = target && 'loop' in target && segment && canLoop(segment) ? target : null
  const range = useMemo(() => {
    const span = loopRange ?? (segmentPlay && segment)
    return span ? { from: span.from, to: span.to, loop: segmentPlay?.loop ?? true } : null
  }, [loopRange, segmentPlay, segment])
  const rangeRef = useRef(range)
  rangeRef.current = range
  useEffect(() => setRange?.(range), [setRange, range])

  const ended = useCallback(() => {
    const current = rangeRef.current
    if (!current || current.loop) return 0
    setTarget(null)
    return current.from
  }, [])
  const move = useCallback(
    (frame: number) => {
      store.set(frame)
      controls.current.seekTo(frame)
    },
    [store],
  )
  const seek = useCallback(
    (frame: number) => {
      const next = clampFrame(frame, durationInFrames)
      move(next)
      const currentRows = controls.current.rows
      setTarget((current) =>
        current && 'from' in current
          ? rangeLoopAfterSeek(current, next)
          : segmentPlayAfterSeek(currentRows, current, next),
      )
    },
    [durationInFrames, move],
  )
  const playSegment = useCallback(
    (next: RulerSegment | null, repeat: boolean, gesture?: Gesture) => {
      setTarget(next ? { key: next.key, loop: repeat } : null)
      if (!next) return
      if (!repeat || store.get() < next.from || store.get() >= next.to) move(next.from)
      controls.current.setRange?.({ from: next.from, to: next.to, loop: repeat })
      if (gesture) controls.current.player()?.play(gesture)
    },
    [move, store],
  )
  const loopRangeOn = useCallback(
    (next: LoopRange | null) => {
      setTarget(next)
      if (next && !rangeLoopAfterSeek(next, store.get())) move(next.from)
    },
    [move, store],
  )
  const playFrom = useCallback(
    (frame: number, gesture: Gesture) => {
      seek(frame)
      controls.current.player()?.play(gesture)
    },
    [seek],
  )
  const toggle = useCallback((gesture: Gesture) => {
    const player = controls.current.player()
    if (player) togglePlayback(player, gesture)
  }, [])
  const pausePlayer = useCallback(() => controls.current.player()?.pause(), [])
  const [scrub] = useState(() => scrubPlayback(() => controls.current.player()))

  return {
    rate,
    setRate,
    muted,
    changeMuted,
    loopRange,
    loopRangeOn,
    segmentPlay,
    playSegment,
    range,
    ended,
    seek,
    playFrom,
    toggle,
    pausePlayer,
    ...scrub,
  }
}
