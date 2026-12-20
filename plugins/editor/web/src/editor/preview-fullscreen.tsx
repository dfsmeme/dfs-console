import { FullscreenButton } from '@dfs/ui/components/fullscreen-button'
import { Button } from '@dfs/ui/components/ui/button'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import {
  blurryInFullscreen,
  FULLSCREEN_BAR,
  FULLSCREEN_IDLE,
  FULLSCREEN_ROOT,
  type Fullscreen,
  useFullscreen,
  useFullscreenKey,
  useIdle,
  useStageClick,
} from '@dfs/ui/lib/fullscreen'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronLeft, ChevronRight, Pause, Play, ScanEye, Volume2, VolumeX } from 'lucide-react'
import { type SyntheticEvent, useRef, useState } from 'react'
import { Hint } from '@/components/hint'
import { createValueStore } from '@/lib/value-store'
import { Overview, type ViewWindow } from '@/timeline/overview'
import type { RulerRow } from '@/timeline/panels'
import type { FrameRange } from '@/timeline/time-range'
import type { Track } from '@/timeline/tracks'
import { previewFullscreenCopy } from '../copy/editor/preview-fullscreen'
import type { FrameStore } from './frame-store'
import { FrameReadout, PLAYBACK_RATES } from './transport'
import { useElementSize } from './use-element-size'

export function nextRate(rate: number) {
  const index = PLAYBACK_RATES.indexOf(rate)
  return PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length] ?? 1
}

export function previewBlurry({
  active,
  original,
  compositionWidth,
  compressedWidth,
  pictureWidth,
  pixelRatio,
}: {
  active: boolean
  original: boolean
  compositionWidth: number
  compressedWidth: number | null
  pictureWidth: number
  pixelRatio: number
}) {
  if (original) return false
  return blurryInFullscreen(active, compressedWidth, compositionWidth, pictureWidth * pixelRatio)
}

export function usePreviewFullscreen(toggle: (gesture: SyntheticEvent) => void, picking: boolean) {
  const fullscreen = useFullscreen()
  const idle = useIdle(fullscreen)
  useFullscreenKey(fullscreen)
  const stageClick = useStageClick<SyntheticEvent & { detail: number }>(toggle, fullscreen, !picking)
  return { fullscreen, idle, stageClick }
}

export function fullscreenBoxClass(active: boolean, idle: boolean) {
  return cn(active && FULLSCREEN_ROOT, idle && FULLSCREEN_IDLE)
}

export function playerFrameClass(active: boolean) {
  return cn('relative overflow-hidden bg-black', !active && 'rounded-sm shadow-md/10 ring-1 ring-border')
}

export interface OriginalChoice {
  original: boolean
  blurry: boolean
  onToggle: () => void
}

export function FullscreenBar({
  idle,
  fullscreen,
  playing,
  rate,
  muted,
  store,
  total,
  fps,
  rulerRows,
  tracks,
  original,
  onToggle,
  onStep,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onRate,
  onMuted,
}: {
  idle: boolean
  fullscreen: Fullscreen
  playing: boolean
  rate: number
  muted: boolean
  store: FrameStore
  total: number
  fps: number
  rulerRows: readonly RulerRow[]
  tracks: readonly Track[]
  original: OriginalChoice | null
  onToggle: (gesture: SyntheticEvent) => void
  onStep: (frames: number) => void
  onSeek: (frame: number) => void
  onScrubStart: () => void
  onScrubEnd: (gesture: SyntheticEvent) => void
  onRate: (rate: number) => void
  onMuted: (muted: boolean) => void
}) {
  const copy = useCopy(previewFullscreenCopy)
  const [view] = useState(() => createValueStore<ViewWindow>({ from: 0, to: 1, full: true }))
  const [range] = useState(() => createValueStore<FrameRange | null>(null))
  const barRef = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(barRef)

  return (
    <div
      ref={barRef}
      className={cn(FULLSCREEN_BAR, idle && 'pointer-events-none opacity-0')}
      data-fullscreen-bar
      data-testid="fullscreen-bar"
    >
      <Overview
        store={store}
        view={view}
        range={range}
        rulerRows={rulerRows}
        tracks={tracks}
        total={Math.max(1, total)}
        fps={fps}
        width={Math.max(1, width - 32)}
        onSeek={onSeek}
        onScrubStart={onScrubStart}
        onScrubEnd={onScrubEnd}
        onPan={() => {}}
        className="border-0 bg-transparent p-0"
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="-ms-1.5 flex items-center gap-0.5">
          <Hint label={copy.prevFrame}>
            <Button variant="ghost" size="icon-sm" aria-label={copy.prevFrame} onClick={() => onStep(-1)}>
              <ChevronLeft />
            </Button>
          </Hint>
          <Hint label={copy.playPause(playing)}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={playing ? copy.pause : copy.play}
              onClick={onToggle}
              data-testid="fullscreen-play"
            >
              {playing ? <Pause /> : <Play />}
            </Button>
          </Hint>
          <Hint label={copy.nextFrame}>
            <Button variant="ghost" size="icon-sm" aria-label={copy.nextFrame} onClick={() => onStep(1)}>
              <ChevronRight />
            </Button>
          </Hint>
        </div>
        <FrameReadout store={store} durationInFrames={total} fps={fps} />
        <div className="ms-auto flex items-center gap-1.5">
          <Hint label={copy.speedHint}>
            <Button
              variant="ghost"
              size="sm"
              className="tabular-nums"
              aria-label={copy.speed(rate)}
              onClick={() => onRate(nextRate(rate))}
              data-testid="fullscreen-rate"
            >
              {rate}×
            </Button>
          </Hint>
          <Hint label={muted ? copy.unmute : copy.mute}>
            <Toggle
              size="sm"
              aria-label={muted ? copy.unmute : copy.mute}
              pressed={muted}
              onPressedChange={onMuted}
              data-testid="fullscreen-mute"
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </Toggle>
          </Hint>
          {original ? (
            <Toggle
              variant="outline"
              size="sm"
              pressed={original.original}
              onPressedChange={original.onToggle}
              className="relative"
              data-testid="fullscreen-original"
            >
              <ScanEye />
              {original.original ? copy.viewingSource : copy.viewSource}
              {original.blurry && !original.original ? (
                <span
                  className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-info ring-2 ring-background"
                  data-testid="fullscreen-original-dot"
                />
              ) : null}
            </Toggle>
          ) : null}
          <FullscreenButton fullscreen={fullscreen} />
        </div>
      </div>
    </div>
  )
}
