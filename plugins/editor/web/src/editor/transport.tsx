import { FullscreenButton } from '@dfs/ui/components/fullscreen-button'
import { Button } from '@dfs/ui/components/ui/button'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import type { Fullscreen } from '@dfs/ui/lib/fullscreen'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { ReactNode, Ref, SyntheticEvent } from 'react'
import { CompactSelect } from '@/components/compact-select'
import { Hint } from '@/components/hint'
import { ICON_SM_GHOST_AT_END, ICON_SM_GHOST_AT_START } from '@/lib/ghost-edge'
import { transportCopy } from '../copy/editor/transport'

export const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2]

export interface TransportProps {
  playing: boolean
  rate: number
  muted: boolean
  onToggle: (gesture: SyntheticEvent) => void
  onStep: (frames: number) => void
  onStepSeconds: (seconds: number) => void
  onStart: () => void
  onEnd: () => void
  onRate: (rate: number) => void
  onMuted: (muted: boolean) => void
  readout: ReactNode
  toolsRef: Ref<HTMLDivElement>
  fullscreen?: Fullscreen
}

function IconButton({
  label,
  shortcut,
  onClick,
  className,
  children,
}: {
  label: string
  shortcut: string
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  const copy = useCopy(transportCopy)

  return (
    <Hint label={copy.labelShortcut(label, shortcut)}>
      <Button variant="ghost" size="icon-sm" className={className} aria-label={label} onClick={onClick}>
        {children}
      </Button>
    </Hint>
  )
}

export function Transport(props: TransportProps) {
  const copy = useCopy(transportCopy)

  const { playing, rate, muted } = props
  const fullscreen = props.fullscreen?.supported ? props.fullscreen : null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 @[37.5rem]/transport:gap-x-4">
      <div className={cn('flex items-center gap-0.5', ICON_SM_GHOST_AT_START)}>
        <IconButton
          label={copy.toStart}
          shortcut="Home"
          className="hidden @[16rem]/transport:inline-flex"
          onClick={props.onStart}
        >
          <ChevronFirst />
        </IconButton>
        <IconButton
          label={copy.back}
          shortcut="Shift+←"
          className="hidden @[37.5rem]/transport:inline-flex"
          onClick={() => props.onStepSeconds(-1)}
        >
          <ChevronsLeft />
        </IconButton>
        <IconButton label={copy.prevFrame} shortcut="←" onClick={() => props.onStep(-1)}>
          <ChevronLeft />
        </IconButton>
        <Hint label={copy.playPause(playing)}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={playing ? copy.pause : copy.play}
            onClick={props.onToggle}
            data-testid="play-toggle"
          >
            {playing ? <Pause /> : <Play />}
          </Button>
        </Hint>
        <IconButton label={copy.nextFrame} shortcut="→" onClick={() => props.onStep(1)}>
          <ChevronRight />
        </IconButton>
        <IconButton
          label={copy.forward}
          shortcut="Shift+→"
          className="hidden @[37.5rem]/transport:inline-flex"
          onClick={() => props.onStepSeconds(1)}
        >
          <ChevronsRight />
        </IconButton>
        <IconButton
          label={copy.toEnd}
          shortcut="End"
          className="hidden @[16rem]/transport:inline-flex"
          onClick={props.onEnd}
        >
          <ChevronLast />
        </IconButton>
      </div>
      <div className="order-last flex min-w-0 basis-full items-center gap-3 @[27rem]/transport:order-none @[27rem]/transport:flex-1 @[27rem]/transport:basis-0">
        {props.readout}
        <div
          ref={props.toolsRef}
          className="flex min-w-0 flex-1 items-center justify-end gap-0.5"
          data-testid="timeline-tools"
        />
      </div>
      <div className="ml-auto flex items-center gap-2">
        <CompactSelect
          label={copy.speed}
          title={copy.speedHint}
          labelClassName="hidden @[37.5rem]/transport:inline"
          ghost
          value={String(rate)}
          options={PLAYBACK_RATES.map((value) => ({ value: String(value), label: `${value}×` }))}
          onChange={(value) => props.onRate(Number(value))}
          testId="rate-select"
        />
        <Hint label={muted ? copy.unmute : copy.mute}>
          <Toggle
            size="sm"
            className={fullscreen ? undefined : ICON_SM_GHOST_AT_END}
            aria-label={muted ? copy.unmute : copy.mute}
            pressed={muted}
            onPressedChange={props.onMuted}
            data-testid="mute-toggle"
          >
            {muted ? <VolumeX /> : <Volume2 />}
          </Toggle>
        </Hint>
        {fullscreen ? (
          <span className={cn('inline-flex', ICON_SM_GHOST_AT_END)}>
            <FullscreenButton fullscreen={fullscreen} />
          </span>
        ) : null}
      </div>
    </div>
  )
}
