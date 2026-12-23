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
import {
  type Dispatch,
  type ReactNode,
  type Ref,
  type SetStateAction,
  type SyntheticEvent,
  useSyncExternalStore,
} from 'react'
import { CompactSelect } from '@/components/compact-select'
import { Hint } from '@/components/hint'
import { ICON_SM_GHOST_AT_END, ICON_SM_GHOST_AT_START } from '@/lib/ghost-edge'
import { type PanelSpan, panelJumpTarget } from '@/timeline/panels'
import { transportCopy } from '../copy/editor/transport'
import type { FrameStore } from './frame-store'
import { timecode } from './timecode'
import { type ShortcutHandlers, useShortcuts } from './use-shortcuts'

export const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2]

interface Timing {
  store: FrameStore
  durationInFrames: number
  fps: number
}

export function useTransport({
  store,
  durationInFrames,
  fps,
  panels,
  seek,
  toggle,
  setRate,
}: Timing & {
  panels: readonly PanelSpan[]
  seek: (frame: number) => void
  toggle: ShortcutHandlers['toggle']
  setRate: Dispatch<SetStateAction<number>>
}) {
  const jumpPanel = (direction: 1 | -1) => {
    const target = panelJumpTarget(panels, store.get(), fps, direction)
    if (target !== null) seek(target)
  }
  const changeRate = (direction: 1 | -1) =>
    setRate((current) => PLAYBACK_RATES[PLAYBACK_RATES.indexOf(current) + direction] ?? current)
  const navigation = {
    step: (frames: number) => seek(store.get() + frames),
    stepSeconds: (seconds: number) => seek(store.get() + Math.round(seconds * fps)),
    toStart: () => seek(0),
    toEnd: () => seek(durationInFrames - 1),
  }
  useShortcuts({
    ...navigation,
    toggle,
    faster: () => changeRate(1),
    slower: () => changeRate(-1),
    previousPanel: () => jumpPanel(-1),
    nextPanel: () => jumpPanel(1),
  })
  return navigation
}

function Timecode({ text }: { text: string }) {
  const lead = /^(?:00:){0,2}/.exec(text)?.[0] ?? ''
  return (
    <span className="font-semibold text-foreground text-sm" data-testid="timecode">
      <span className="font-normal text-muted-foreground">{lead}</span>
      {text.slice(lead.length)}
    </span>
  )
}

export function FrameReadout({ store, durationInFrames, fps }: Timing) {
  const copy = useCopy(transportCopy)
  const frame = useSyncExternalStore(store.subscribe, store.get)
  const last = Math.max(0, durationInFrames - 1)
  return (
    <div
      className="flex shrink-0 items-center gap-2 whitespace-nowrap font-mono text-xs tabular-nums @[31rem]/transport:@max-[37.5rem]/transport:flex-col @[31rem]/transport:@max-[37.5rem]/transport:items-start @[31rem]/transport:@max-[37.5rem]/transport:gap-0"
      data-testid="frame-readout"
    >
      <div className="flex flex-col @[43rem]/transport:flex-row @[43rem]/transport:items-baseline @[43rem]/transport:gap-1.5">
        <Timecode text={timecode(frame, fps)} />
        <span
          className="hidden text-muted-foreground @[16rem]/transport:inline @[31rem]/transport:hidden @[37.5rem]/transport:inline"
          data-testid="timecode-total"
        >
          <span className="hidden @[43rem]/transport:inline">/ </span>
          {timecode(last, fps)}
        </span>
      </div>
      <span className="flex items-baseline gap-1 text-muted-foreground">
        <span className="font-sans">{copy.frame}</span>
        <span className="text-foreground" style={{ minWidth: `${String(last).length}ch` }} data-testid="frame-number">
          {frame}
        </span>
      </span>
    </div>
  )
}

interface TransportProps extends Timing {
  ref: Ref<HTMLDivElement>
  navigation: ReturnType<typeof useTransport>
  playing: boolean
  rate: number
  muted: boolean
  onToggle: (gesture: SyntheticEvent) => void
  onRate: (rate: number) => void
  onMuted: (muted: boolean) => void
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

  const { playing, rate, muted, navigation } = props
  const fullscreen = props.fullscreen?.supported ? props.fullscreen : null
  return (
    <div ref={props.ref} className="@container/transport shrink-0 border-t bg-background px-4 py-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 @[37.5rem]/transport:gap-x-4">
        <div className={cn('flex items-center gap-0.5', ICON_SM_GHOST_AT_START)}>
          <IconButton
            label={copy.toStart}
            shortcut="Home"
            className="hidden @[16rem]/transport:inline-flex"
            onClick={navigation.toStart}
          >
            <ChevronFirst />
          </IconButton>
          <IconButton
            label={copy.back}
            shortcut="Shift+←"
            className="hidden @[37.5rem]/transport:inline-flex"
            onClick={() => navigation.stepSeconds(-1)}
          >
            <ChevronsLeft />
          </IconButton>
          <IconButton label={copy.prevFrame} shortcut="←" onClick={() => navigation.step(-1)}>
            <ChevronLeft />
          </IconButton>
          <Hint label={copy.playPause(playing)}>
            <Button
              size="icon"
              className="rounded-full"
              aria-label={playing ? copy.pause : copy.play}
              onClick={props.onToggle}
              data-testid="play-toggle"
            >
              {playing ? <Pause className="fill-current" /> : <Play className="translate-x-px fill-current" />}
            </Button>
          </Hint>
          <IconButton label={copy.nextFrame} shortcut="→" onClick={() => navigation.step(1)}>
            <ChevronRight />
          </IconButton>
          <IconButton
            label={copy.forward}
            shortcut="Shift+→"
            className="hidden @[37.5rem]/transport:inline-flex"
            onClick={() => navigation.stepSeconds(1)}
          >
            <ChevronsRight />
          </IconButton>
          <IconButton
            label={copy.toEnd}
            shortcut="End"
            className="hidden @[16rem]/transport:inline-flex"
            onClick={navigation.toEnd}
          >
            <ChevronLast />
          </IconButton>
        </div>
        <div className="order-last flex min-w-0 flex-wrap basis-full items-center gap-x-2 gap-y-1 @[31rem]/transport:order-none @[31rem]/transport:flex-1 @[31rem]/transport:basis-0">
          <FrameReadout store={props.store} fps={props.fps} durationInFrames={props.durationInFrames} />
          <div
            ref={props.toolsRef}
            className="flex min-w-9 flex-1 items-center justify-end gap-0.5 overflow-clip [overflow-clip-margin:3px]"
            data-testid="timeline-tools"
          />
        </div>
        <div className="ml-auto flex items-center gap-1 @[31rem]/transport:border-s @[31rem]/transport:ps-2">
          <CompactSelect
            label={copy.speed}
            title={copy.speedHint}
            className="gap-1 px-1.5"
            labelClassName="hidden @[52rem]/transport:inline"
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
    </div>
  )
}
