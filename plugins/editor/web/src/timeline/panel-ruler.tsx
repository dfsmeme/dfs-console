import {
  copyOf,
  SHOTLIST_PLUGIN_ID,
  SHOTLIST_SHOT_PARAM,
  STORYBOARD_PANEL_PARAM,
  STORYBOARD_PLUGIN_ID,
} from '@dfs/contracts'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { BookOpen, MessageSquarePlus, Mountain, Play, Repeat, SkipBack, Square } from 'lucide-react'
import { memo, type ReactNode, type SyntheticEvent, useCallback, useState, useSyncExternalStore } from 'react'
import { startClimb } from '@/climb/climb-action'
import { MenuRow, MenuTitle } from '@/components/menu-parts'
import { menuTarget, PageMenu, type PageMenuState, usePageMenu } from '@/components/page-menu'
import type { FrameStore } from '@/editor/frame-store'
import { clockSpan, durationText } from '@/editor/timecode'
import { embedded, openViewInHost } from '@/lib/host'
import { panelRulerCopy } from '../copy/timeline/panel-ruler'
import { floatingRulerLabel, rulerLabelParts, uncoveredSlice } from './labels'
import type { VisibleRange } from './media-views'
import { findSegment, type RulerRow, type RulerSegment, type SegmentPlay, segmentIndexAt } from './panels'
import { type RulerMenuAction, rulerMenuModel } from './ruler-menu-model'
import { hideTip } from './tooltip'

export const PANEL_RULER_HEIGHT = 28
export const PANEL_RULER_MENU = 'panel-ruler'

export function panelRulerHeight(rows: readonly RulerRow[]) {
  return rows.length * PANEL_RULER_HEIGHT
}

export interface PanelRulerProps {
  rows: RulerRow[]
  store: FrameStore
  play: SegmentPlay | null
  pixelsPerFrame: number
  labelWidth: number
  contentWidth: number
  viewWidth: number
  fps: number
  visible: VisibleRange
  onSeek: (frame: number) => void
  onZoom: (from: number, to: number) => void
  onPlay: (segment: RulerSegment | null, loop: boolean, gesture?: SyntheticEvent) => void
  onNote?: (segment: RulerSegment) => void
}

export function openSegmentInStoryboard(segment: RulerSegment) {
  if (!segment.open) return
  const view: { plugin: string; params: Record<string, string> } =
    segment.layer !== 'panel'
      ? { plugin: SHOTLIST_PLUGIN_ID, params: { [SHOTLIST_SHOT_PARAM]: segment.open } }
      : { plugin: STORYBOARD_PLUGIN_ID, params: { [STORYBOARD_PANEL_PARAM]: segment.open } }
  openViewInHost(view).catch((error: Error) =>
    toastManager.add({ title: copyOf(panelRulerCopy).openFailed, description: error.message, type: 'error' }),
  )
}

function climbSegment(segment: RulerSegment) {
  if (segment.open && segment.layer !== 'motion')
    startClimb({ id: segment.open, label: segment.label, layer: segment.layer })
}

function tipDetail(segment: RulerSegment, fps: number) {
  return [
    copyOf(panelRulerCopy).spanDuration(
      clockSpan(segment.from, segment.to, fps),
      durationText((segment.to - segment.from) / fps),
    ),
    ...segment.detail,
  ].join('\n')
}

const ICONS: Record<RulerMenuAction, (stop: boolean) => ReactNode> = {
  seek: () => <SkipBack />,
  play: (stop) => (stop ? <Square /> : <Play />),
  loop: () => <Repeat />,
  open: () => <BookOpen />,
  climb: () => <Mountain />,
  note: () => <MessageSquarePlus />,
}

function RulerMenuContent({
  state,
  segment,
  play,
  onSeek,
  onPlay,
  onNote,
}: {
  state: PageMenuState
  segment: RulerSegment
  play: SegmentPlay | null
  onSeek: (frame: number) => void
  onPlay: (segment: RulerSegment | null, loop: boolean, gesture?: SyntheticEvent) => void
  onNote?: (segment: RulerSegment) => void
}) {
  const mine = play?.key === segment.key ? play : null
  const run = (action: RulerMenuAction, event: SyntheticEvent) => {
    if (action === 'seek') onSeek(segment.from)
    else if (action === 'play') onPlay(mine && !mine.loop ? null : segment, false, event)
    else if (action === 'loop') onPlay(mine?.loop ? null : segment, true, event)
    else if (action === 'climb') climbSegment(segment)
    else if (action === 'note') onNote?.(segment)
    else openSegmentInStoryboard(segment)
  }
  return (
    <>
      <MenuTitle full={segment.detail.join('\n')}>{segment.title}</MenuTitle>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {rulerMenuModel(segment, { play, embedded })
          .filter((entry) => entry.action !== 'note' || onNote)
          .map((entry) => (
            <MenuRow
              key={entry.action}
              id={entry.action}
              icon={ICONS[entry.action](entry.action === 'play' && mine !== null && !mine.loop)}
              label={entry.label}
              disabled={entry.disabled}
              inlineReason={state.openedBy !== 'mouse'}
              onRun={(event) => run(entry.action, event)}
            />
          ))}
      </ContextMenuGroup>
    </>
  )
}

interface RowProps {
  row: RulerRow
  store: FrameStore
  play: SegmentPlay | null
  pixelsPerFrame: number
  labelWidth: number
  contentWidth: number
  viewWidth: number
  fps: number
  visible: VisibleRange
  onSeek: (frame: number) => void
  onZoom: (from: number, to: number) => void
}

function RulerRowView({
  row,
  store,
  play,
  pixelsPerFrame,
  labelWidth,
  contentWidth,
  viewWidth,
  fps,
  visible,
  onSeek,
  onZoom,
}: RowProps) {
  const copy = useCopy(panelRulerCopy)

  const { segments } = row
  const currentIndex = useSyncExternalStore(
    store.subscribe,
    useCallback(() => segmentIndexAt(segments, store.get()), [segments, store]),
  )
  const current = segments[currentIndex] ?? null
  const marked = (segment: RulerSegment) => play?.key === segment.key
  const currentFloat = current
    ? floatingRulerLabel(
        rulerLabelParts(
          (current.to - current.from) * pixelsPerFrame - 2,
          current.label,
          current.secondary,
          marked(current),
        ),
        { id: current.label, name: current.secondary, marked: false },
        { left: current.from * pixelsPerFrame, width: (current.to - current.from) * pixelsPerFrame },
        contentWidth,
        viewWidth,
      )
    : null
  return (
    <div className="flex border-b" style={{ height: PANEL_RULER_HEIGHT }} data-testid={`panel-ruler-${row.layer}`}>
      <div
        className="sticky left-0 z-10 flex shrink-0 items-center border-r bg-background px-3 text-[11px] font-medium text-muted-foreground"
        style={{ width: labelWidth }}
        data-no-seek
      >
        {row.name}
      </div>
      <div className="relative shrink-0" style={{ width: contentWidth }}>
        {current && currentFloat ? (
          <div
            aria-hidden
            className="pointer-events-none absolute top-1 bottom-[7px] z-[2] flex items-center gap-1 overflow-hidden rounded-sm border border-primary bg-popover px-1.5 text-[11px] leading-none whitespace-nowrap text-popover-foreground"
            style={{ left: currentFloat.left, width: currentFloat.width }}
            data-testid="panel-ruler-current"
          >
            <span className="shrink-0 font-medium">{current.label}</span>
            {currentFloat.name ? <span className="truncate text-muted-foreground">{currentFloat.name}</span> : null}
          </div>
        ) : null}
        {segments.map((segment, index) => {
          if (segment.to < visible.from || segment.from > visible.to) return null
          const width = (segment.to - segment.from) * pixelsPerFrame
          const isCurrent = index === currentIndex
          const looped = marked(segment)
          const pill = { left: segment.from * pixelsPerFrame + 1, width: Math.max(2, width - 2) }
          const slice = isCurrent ? null : uncoveredSlice(pill, currentFloat)
          const parts = rulerLabelParts(
            slice ? slice.end - slice.start : width - 2,
            segment.label,
            segment.secondary,
            looped,
          )
          const inset = parts.compact ? 1 : 4
          return (
            <button
              key={segment.key}
              type="button"
              className={cn(
                'absolute top-1 bottom-1 flex items-center overflow-clip rounded-sm text-left leading-none whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground',
                parts.compact ? 'justify-center px-px text-[10px]' : 'px-1 text-[11px]',
                segment.missing ? 'border border-dashed border-border bg-background' : 'bg-muted',
                isCurrent && 'z-[1] text-foreground shadow-[inset_0_0_0_2px_var(--primary)]',
              )}
              style={{
                ...pill,
                ...(slice ? { paddingLeft: slice.start + inset, paddingRight: pill.width - slice.end + inset } : null),
              }}
              data-tip={segment.title}
              data-tip-detail={tipDetail(segment, fps)}
              data-panel-span={segment.key}
              data-panel={segment.open ?? undefined}
              data-missing={segment.missing || undefined}
              data-current={isCurrent || undefined}
              aria-label={copy.jumpStart(segment.title)}
              onClick={() => onSeek(segment.from)}
              onDoubleClick={() => onZoom(segment.from, segment.to)}
              {...menuTarget(PANEL_RULER_MENU, segment.key)}
            >
              <span
                className={cn('flex min-w-0 items-center gap-1', !parts.compact && 'sticky')}
                style={parts.compact ? undefined : { left: labelWidth + 4 }}
              >
                {parts.loop ? (
                  play?.loop ? (
                    <Repeat className="size-3 shrink-0 text-primary" />
                  ) : (
                    <Play className="size-3 shrink-0 text-primary" />
                  )
                ) : null}
                {parts.id ? (
                  <span
                    className={cn(
                      'shrink-0 font-medium',
                      segment.missing ? 'text-muted-foreground' : 'text-foreground',
                    )}
                  >
                    {segment.label}
                  </span>
                ) : null}
                {parts.name ? (
                  <span
                    className={cn('truncate', segment.missing ? 'text-warning-foreground' : 'text-muted-foreground')}
                  >
                    {segment.secondary}
                  </span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export const PanelRuler = memo(function PanelRuler({ rows, play, onSeek, onPlay, onNote, ...rest }: PanelRulerProps) {
  const [menuSegment, setMenuSegment] = useState<RulerSegment | null>(null)
  const { menu, close } = usePageMenu(PANEL_RULER_MENU, {
    onTrigger: (trigger, show) => {
      const segment = findSegment(rows, trigger.key)
      if (!segment) return
      hideTip()
      setMenuSegment(segment)
      show()
    },
  })
  return (
    <div className="flex flex-col" data-testid="panel-ruler">
      {rows.map((row) => (
        <RulerRowView
          key={`${row.layer}:${row.segments[0]?.key ?? ''}`}
          row={row}
          play={play}
          onSeek={onSeek}
          {...rest}
        />
      ))}
      <PageMenu menu={menu} close={close} testId="panel-menu">
        {(state) =>
          menuSegment ? (
            <RulerMenuContent
              key={state.opened}
              state={state}
              segment={menuSegment}
              play={play}
              onSeek={onSeek}
              onPlay={onPlay}
              onNote={onNote}
            />
          ) : null
        }
      </PageMenu>
    </div>
  )
})
