import { copyOf, listSeparator, localized } from '@dfs/contracts'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Repeat } from 'lucide-react'
import { type KeyboardEvent, memo, useCallback, useMemo, useSyncExternalStore } from 'react'
import { timelineCopy } from '../copy/timeline/timeline'
import type { FrameStore } from '../editor/frame-store'
import { clockSpan, durationText } from '../editor/timecode'
import { loopsText } from './actions'
import type { PublicMedia } from './media'
import { ThumbnailTiles, type VisibleRange, WaveformView } from './media-views'
import { RulerLabel } from './panel-ruler'
import { type PanelSpan, panelsOverlapping, panelsText } from './panels'
import { codeLocationOf, isSelectable, locationText, type Selected } from './references'
import { hideTip } from './tooltip'
import {
  activeItemAt,
  isReference,
  itemsInRange,
  KIND_NAME,
  type TimelineItem,
  type Track,
  type TrackKind,
} from './tracks'

const MAX_LISTED_NAMES = 6
const MIN_BAR_WIDTH = 16
const MIN_TEXT_WIDTH = 28
const NARRATION_TEXT = 15

const TRACK_HEIGHT: Record<TrackKind, number> = {
  narration: 38,
  sequence: 22,
  image: 22,
  video: 36,
  audio: 28,
}

const STACKED_HEIGHT = 24

export function trackHeight(tracks: readonly Track[], index: number, roomy: boolean) {
  const track = tracks[index] as Track
  const stacked = tracks[index - 1]?.label === track.label || tracks[index + 1]?.label === track.label
  const height = TRACK_HEIGHT[track.kind]
  return stacked && !roomy && track.kind !== 'narration' ? Math.min(height, STACKED_HEIGHT) : height
}

const KIND_BAR: Record<TrackKind, string> = {
  narration: 'before:bg-track-audio/60',
  sequence: 'before:bg-track-sequence/45',
  video: 'before:bg-track-video/45',
  image: 'before:bg-track-image/50',
  audio: 'before:bg-track-audio/45',
}

export interface RowProps {
  store: FrameStore
  labelWidth: number
  contentWidth: number
  pixelsPerFrame: number
  settledPixels: number
  visible: VisibleRange
  fps: number
  panels: readonly PanelSpan[]
  mediaOf: (src: string | null) => PublicMedia | null
  showThumbnails: boolean
  showWaveforms: boolean
  pickedKeys: ReadonlySet<string> | null
  selectedKey: string | null
  loopKey: string | null
  roots: readonly string[]
  onSelect: (selected: Selected) => void
  onSeek: (frame: number) => void
}

function itemDetail(item: TimelineItem, panels: readonly PanelSpan[], fps: number, roots: readonly string[]) {
  const copy = copyOf(timelineCopy)
  const range = copy.spanDuration(clockSpan(item.from, item.to, fps), durationText((item.to - item.from) / fps))
  const lines = [`${range}${item.loops ? copy.loops(loopsText(item.loops)) : ''}`]
  const panel = panelsText(panelsOverlapping(panels, item.from, item.to))
  if (panel) lines.push(copy.panel(panel))
  if (item.note) return [...lines, ...item.note].join('\n')
  const location = codeLocationOf(item.at, roots)
  if (location) lines.push(copy.code(locationText(location)))
  if (item.sound) lines.push(copy.originalAudio)
  else if (item.kind === 'video' && item.muted) lines.push(copy.muted)
  if (item.names.length > 1) {
    const listed = item.names.slice(0, MAX_LISTED_NAMES).join(listSeparator())
    lines.push(item.names.length > MAX_LISTED_NAMES ? copy.listed(listed, item.names.length) : listed)
  }
  return lines.join('\n')
}

function onEnter(event: KeyboardEvent, act: () => void) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  act()
}

export const TrackRow = memo(function TrackRow({
  track,
  first,
  height,
  ...row
}: RowProps & { track: Track; first: boolean; height: number }) {
  const copy = useCopy(timelineCopy)
  const { store, visible } = row
  const activeKey = useSyncExternalStore(
    store.subscribe,
    useCallback(() => activeItemAt(track.items, store.get())?.key ?? null, [track.items, store]),
  )
  return (
    <div
      className="flex border-b border-border/60"
      style={{ height }}
      data-track={track.id}
      data-kind={track.kind}
      data-active={activeKey ? true : undefined}
    >
      <RulerLabel label={first ? track.label : ''} width={row.labelWidth} count={copy.clips(track.items.length)} />
      <div className="relative shrink-0" style={{ width: row.contentWidth }} data-lane data-seek>
        {itemsInRange(track.items, visible.from, visible.to).map((item) => (
          <Clip
            key={item.key}
            item={item}
            kind={track.kind}
            jumps={track.jumps ?? false}
            height={height}
            stickyLeft={row.labelWidth}
            active={item.key === activeKey}
            picked={row.pickedKeys?.has(item.key) ?? false}
            selected={item.key === row.selectedKey}
            looped={item.key === row.loopKey}
            pixelsPerFrame={row.pixelsPerFrame}
            settledPixels={row.settledPixels}
            visible={visible}
            fps={row.fps}
            panels={row.panels}
            roots={row.roots}
            mediaOf={row.mediaOf}
            showThumbnails={row.showThumbnails}
            showWaveforms={row.showWaveforms}
            onSelect={row.onSelect}
            onSeek={row.onSeek}
          />
        ))}
      </div>
    </div>
  )
})

const Clip = memo(function Clip({
  item,
  kind,
  jumps,
  height,
  stickyLeft,
  active,
  picked,
  selected,
  looped,
  pixelsPerFrame,
  settledPixels,
  visible,
  fps,
  panels,
  roots,
  mediaOf,
  showThumbnails,
  showWaveforms,
  onSelect,
  onSeek,
}: Omit<RowProps, 'store' | 'labelWidth' | 'contentWidth' | 'pickedKeys' | 'selectedKey' | 'loopKey'> & {
  item: TimelineItem
  kind: TrackKind
  jumps: boolean
  height: number
  stickyLeft: number
  active: boolean
  picked: boolean
  selected: boolean
  looped: boolean
}) {
  const copy = useCopy(timelineCopy)
  const inner = height - 4
  const narration = kind === 'narration'
  const selectable = isSelectable(item)
  const reference = isReference(item)
  const media = useMemo(() => (reference ? mediaOf(item.src) : null), [reference, item.src, mediaOf])
  const detail = useMemo(() => itemDetail(item, panels, fps, roots), [item, panels, fps, roots])
  const width = Math.max(2, (item.to - item.from) * pixelsPerFrame - 1)
  const readable = width > MIN_TEXT_WIDTH
  const thumbnails = media && item.kind === 'video' && showThumbnails
  const waveform = media && item.kind === 'audio' && showWaveforms
  const textRoom = narration && readable ? NARRATION_TEXT : 0
  const select = () => {
    hideTip()
    onSelect({ kind: 'reference', item })
  }
  const act = selectable ? select : jumps ? () => onSeek(item.from) : null
  const interactive = act
    ? {
        role: 'button',
        tabIndex: 0,
        'aria-label': copy.itemLabel(localized(KIND_NAME[kind]), item.label),
        'data-no-seek': true,
        onClick: act,
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => onEnter(event, act),
      }
    : {}
  return (
    <div
      className={cn(
        'absolute top-px overflow-clip rounded-sm border text-xs leading-[16px] text-foreground',
        width >= MIN_BAR_WIDTH &&
          "before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:z-[1] before:w-[3px] before:content-['']",
        width >= MIN_BAR_WIDTH && KIND_BAR[kind],
        'border-border',
        active ? 'bg-[color-mix(in_oklab,var(--primary)_9%,var(--muted))]' : 'bg-muted',
        act && 'cursor-pointer outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring',
        (picked || selected) && 'z-[1] ring-2 ring-primary',
      )}
      style={{ left: item.from * pixelsPerFrame, width, height: height - 2 }}
      data-tip={item.sound && !item.line ? copy.videoSound(item.label) : item.label}
      data-tip-detail={detail}
      data-item={item.key}
      data-line={item.line?.id}
      data-active={active || undefined}
      data-picked={picked || undefined}
      data-selected={selected || undefined}
      {...interactive}
    >
      {thumbnails || waveform ? (
        <div className="pointer-events-none absolute bottom-0 left-0" style={{ top: textRoom }}>
          {thumbnails ? (
            <ThumbnailTiles
              item={item}
              media={media}
              pixelsPerFrame={pixelsPerFrame}
              settledPixelsPerFrame={settledPixels}
              visible={visible}
              height={inner}
            />
          ) : null}
          {waveform ? (
            <WaveformView
              item={item}
              media={media}
              pixelsPerFrame={pixelsPerFrame}
              visible={visible}
              height={inner - textRoom}
            />
          ) : null}
        </div>
      ) : null}
      {readable ? (
        <span
          className={cn(
            'sticky inline-flex max-w-full items-center gap-1 px-1 whitespace-nowrap',
            (thumbnails || (waveform && !narration)) && 'rounded-br-sm bg-background/80',
          )}
          style={{ left: stickyLeft }}
        >
          {looped ? <Repeat className="size-3 shrink-0 text-primary" /> : null}
          <span className="truncate">{item.label}</span>
        </span>
      ) : null}
    </div>
  )
})
