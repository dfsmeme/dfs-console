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
import { memo, type ReactNode, type SyntheticEvent, useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { startClimb } from '@/climb/climb-action'
import { MenuRow, MenuTitle } from '@/components/menu-parts'
import { menuTarget, PageMenu, type PageMenuState, usePageMenu } from '@/components/page-menu'
import type { FrameStore } from '@/editor/frame-store'
import { clockSpan, durationText } from '@/editor/timecode'
import { embedded, openViewInHost } from '@/lib/host'
import { panelRulerCopy } from '../copy/timeline/panel-ruler'
import { type Cluster, clusterOverlaps, condense } from './condense'
import { rulerLabelParts } from './labels'
import type { VisibleRange } from './media-views'
import { findSegment, type RulerRow, type RulerSegment, type SegmentPlay, segmentIndexAt } from './panels'
import { type RulerMenuAction, rulerMenuModel } from './ruler-menu-model'
import { hideTip } from './tooltip'

export const PANEL_RULER_HEIGHT = 24
export const PANEL_RULER_MENU = 'panel-ruler'

const CODE_WIDTH = 30
const MOTION_LANE = 20
const MOTION_LANES_ROOM = 42
const MOTION_LANE_MIN = 6
const MOTION_TEXT_LANE = 14
const MOTION_NARROW = 14
const MOTION_COUNT_WIDTH = 44

export function panelRulerHeight(rows: readonly RulerRow[]) {
  return rows.length * PANEL_RULER_HEIGHT
}

export function motionLaneHeight(lanes: number, open: boolean) {
  if (open || lanes < 1) return MOTION_LANE
  return Math.max(MOTION_LANE_MIN, Math.min(MOTION_LANE, Math.floor(MOTION_LANES_ROOM / lanes)))
}

export function motionsCrowded(segments: readonly RulerSegment[], pixelsPerFrame: number) {
  const widths = segments.map((segment) => (segment.to - segment.from) * pixelsPerFrame).sort((a, b) => a - b)
  return widths.length > 1 && (widths[Math.floor(widths.length / 2)] as number) < MOTION_NARROW
}

export function openSegmentInStoryboard(segment: Pick<RulerSegment, 'layer' | 'open'>) {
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

interface SharedProps {
  store: FrameStore
  play: SegmentPlay | null
  pickedKey: string | null
  pixelsPerFrame: number
  labelWidth: number
  contentWidth: number
  fps: number
  visible: VisibleRange
  onPick: (segment: RulerSegment) => void
  onZoom: (from: number, to: number) => void
}

function clusterLabel(cluster: Cluster<RulerSegment>) {
  const first = cluster.items[0] as RulerSegment
  const last = cluster.items.at(-1) as RulerSegment
  return first.label === last.label ? first.label : `${first.label}–${last.label}`
}

function SegmentBlock({
  cluster,
  current,
  height,
  pickedKey,
  play,
  pixelsPerFrame,
  labelWidth,
  fps,
  onPick,
  onZoom,
}: Omit<SharedProps, 'store' | 'contentWidth' | 'visible'> & {
  cluster: Cluster<RulerSegment>
  current: boolean
  height: number
}) {
  const copy = useCopy(panelRulerCopy)
  const first = cluster.items[0] as RulerSegment
  const merged = cluster.items.length > 1
  const motion = first.layer === 'motion'
  const width = (cluster.to - cluster.from) * pixelsPerFrame
  const looped = cluster.items.some((item) => item.key === play?.key)
  const picked = cluster.items.some((item) => item.key === pickedKey)
  const missing = cluster.items.every((item) => item.missing)
  const whole = merged ? (motion ? copy.motions(cluster.items.length) : clusterLabel(cluster)) : first.label
  const fits = (text: string) => rulerLabelParts(width - 2, text, merged ? null : first.secondary, looped)
  const short = motion ? String(cluster.items.length) : `${first.label}+`
  const label = merged && !looped && !fits(whole).id ? short : whole
  const parts = fits(label)
  const readable = height >= MOTION_TEXT_LANE
  const squeezed = height < MOTION_LANE
  const title = merged ? whole : first.title
  const detail = merged
    ? [clockSpan(cluster.from, cluster.to, fps), ...cluster.items.slice(0, 6).map((item) => item.title)].join('\n')
    : tipDetail(first, fps)
  const open = () => (merged ? onZoom(cluster.from, cluster.to) : onPick(first))
  return (
    <button
      type="button"
      className={cn(
        'absolute flex cursor-pointer items-center overflow-clip rounded-sm border text-left leading-none whitespace-nowrap text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:z-[2] focus-visible:ring-2 focus-visible:ring-ring',
        squeezed ? 'inset-y-px' : 'inset-y-0.5',
        parts.compact ? 'justify-center px-px' : 'px-1',
        squeezed || parts.compact ? 'text-[10px]' : 'text-[11px]',
        motion && missing
          ? 'border-dashed border-border bg-transparent'
          : missing
            ? 'border-dashed border-border bg-background'
            : motion
              ? 'border-transparent bg-track-sequence/20'
              : 'border-transparent bg-muted',
        current && 'z-[1] border-primary/40 bg-primary/10 text-foreground',
        picked && 'z-[1] ring-2 ring-primary',
      )}
      style={{ left: cluster.from * pixelsPerFrame, width: Math.max(2, width - 1) }}
      data-tip={title}
      data-tip-detail={detail}
      data-panel-span={cluster.key}
      data-panel={merged ? undefined : (first.open ?? undefined)}
      data-merged={merged ? cluster.items.length : undefined}
      data-missing={missing || undefined}
      data-current={current || undefined}
      data-picked={picked || undefined}
      aria-label={merged ? copy.zoomTo(title) : copy.jumpStart(title)}
      onClick={(event) => {
        if (merged && event.detail > 0) onPick(first)
        else open()
      }}
      onDoubleClick={() => onZoom(cluster.from, cluster.to)}
      {...menuTarget(PANEL_RULER_MENU, first.key)}
    >
      {readable ? (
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
            <span className={cn('shrink-0 font-medium tabular-nums', !missing && 'text-foreground')}>{label}</span>
          ) : null}
          {parts.name ? <span className="truncate leading-normal">{first.secondary}</span> : null}
        </span>
      ) : null}
    </button>
  )
}

function Lane({
  clusters,
  height,
  store,
  contentWidth,
  visible,
  ...rest
}: SharedProps & { clusters: readonly Cluster<RulerSegment>[]; height: number }) {
  const currentKey = useSyncExternalStore(
    store.subscribe,
    useCallback(() => clusters[segmentIndexAt(clusters, store.get())]?.key ?? null, [clusters, store]),
  )
  return (
    <div className="relative shrink-0" style={{ width: contentWidth, height }} data-lane data-seek>
      {clusters.map((cluster) =>
        cluster.to < visible.from || cluster.from > visible.to ? null : (
          <SegmentBlock
            key={cluster.key}
            cluster={cluster}
            current={cluster.key === currentKey}
            height={height}
            {...rest}
          />
        ),
      )}
    </div>
  )
}

export function RulerLabel({ label, width, count }: { label: string; width: number; count?: string }) {
  return (
    <div
      className="sticky left-0 z-10 flex shrink-0 items-center border-r bg-background px-2 text-[11px] text-muted-foreground"
      style={{ width }}
      data-tip={label}
      data-tip-detail={count ?? ''}
      data-no-seek
    >
      <span className="truncate">{label}</span>
    </div>
  )
}

const ShotRow = memo(function ShotRow({ row, ...rest }: SharedProps & { row: RulerRow }) {
  const { pixelsPerFrame } = rest
  const clusters = useMemo(
    () => condense(row.segments, pixelsPerFrame, CODE_WIDTH, (segment) => segment.group ?? null),
    [row.segments, pixelsPerFrame],
  )
  return (
    <div className="flex border-b" style={{ height: PANEL_RULER_HEIGHT }} data-testid={`panel-ruler-${row.layer}`}>
      <RulerLabel label={row.name} width={rest.labelWidth} />
      <Lane clusters={clusters} height={PANEL_RULER_HEIGHT - 1} {...rest} />
    </div>
  )
})

function useRulerMenu(rows: readonly RulerRow[]) {
  const [segment, setSegment] = useState<RulerSegment | null>(null)
  const { menu, close } = usePageMenu(PANEL_RULER_MENU, {
    onTrigger: (trigger, show) => {
      const found = findSegment(rows, trigger.key)
      if (!found) return
      hideTip()
      setSegment(found)
      show()
    },
  })
  return { segment, menu, close }
}

export interface PanelRulerProps extends SharedProps {
  rows: readonly RulerRow[]
}

export const PanelRuler = memo(function PanelRuler({ rows, ...rest }: PanelRulerProps) {
  return (
    <div className="flex flex-col" data-testid="panel-ruler">
      {rows.map((row) => (
        <ShotRow key={row.layer} row={row} {...rest} />
      ))}
    </div>
  )
})

export function motionRoom(rows: readonly RulerRow[], open: boolean) {
  return rows.length ? rows.length * motionLaneHeight(rows.length, open) + 1 : 0
}

export function motionBlockHeight(rows: readonly RulerRow[], open: boolean, pixelsPerFrame: number) {
  const segments = rows.flatMap((row) => row.segments)
  if (motionsCrowded(segments, pixelsPerFrame)) return MOTION_LANE + 1
  return motionRoom(rows, open)
}

export const MotionRows = memo(function MotionRows({
  rows,
  open,
  ...rest
}: SharedProps & { rows: readonly RulerRow[]; open: boolean }) {
  const { pixelsPerFrame, labelWidth } = rest
  const lanes = useMemo(() => {
    const segments = rows.flatMap((row) => row.segments)
    if (motionsCrowded(segments, pixelsPerFrame)) return [clusterOverlaps(segments, pixelsPerFrame, MOTION_COUNT_WIDTH)]
    return rows.map((row) => condense(row.segments, 1, 0, () => null))
  }, [rows, pixelsPerFrame])
  const height = lanes.length < rows.length ? MOTION_LANE : motionLaneHeight(lanes.length, open)
  const count = rows.reduce((sum, row) => sum + row.segments.length, 0)
  const copy = useCopy(panelRulerCopy)
  return (
    <div className="flex border-b border-border/60" data-testid="motion-rows">
      <RulerLabel label={rows[0]?.name ?? ''} width={labelWidth} count={copy.motions(count)} />
      <div className="flex flex-col">
        {lanes.map((clusters) => (
          <Lane key={clusters[0]?.key} clusters={clusters} height={height} {...rest} />
        ))}
      </div>
    </div>
  )
})

export function RulerMenu({
  rows,
  play,
  onSeek,
  onPlay,
  onNote,
}: {
  rows: readonly RulerRow[]
  play: SegmentPlay | null
  onSeek: (frame: number) => void
  onPlay: (segment: RulerSegment | null, loop: boolean, gesture?: SyntheticEvent) => void
  onNote?: (segment: RulerSegment) => void
}) {
  const { segment, menu, close } = useRulerMenu(rows)
  return (
    <PageMenu menu={menu} close={close} testId="panel-menu">
      {(state) =>
        segment ? (
          <RulerMenuContent
            key={state.opened}
            state={state}
            segment={segment}
            play={play}
            onSeek={onSeek}
            onPlay={onPlay}
            onNote={onNote}
          />
        ) : null
      }
    </PageMenu>
  )
}
