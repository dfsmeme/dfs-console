import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  ChevronDown,
  ChevronUp,
  CircleCheck,
  GalleryHorizontalEnd,
  Layers,
  MessageSquarePlus,
  Plus,
  X,
} from 'lucide-react'
import type { KeyboardEvent, ReactNode, Ref, RefObject } from 'react'
import { Hint } from '@/components/hint'
import { clockSpan, clockTime, durationText } from '@/editor/timecode'
import { XS_GHOST_AT_START, XS_LABELED_GHOST_AT_END } from '@/lib/ghost-edge'
import { embedded, NOT_EMBEDDED_MESSAGE } from '@/lib/host'
import type { PickMatch } from '@/timeline/pick-match'
import { occurrenceText } from '@/timeline/references'
import { pickPanelCopy } from '../copy/pick/pick-panel'
import { layerDepthText, type SelectedLayer, shortLocation, shownName } from './selection'

export type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'composed' }
  | { kind: 'staged' }
  | { kind: 'failed'; error: string }

export type StillState = { kind: 'pending' } | { kind: 'ready' } | { kind: 'failed'; error: string }

export interface PickPanelProps {
  variant: 'popover' | 'panel'
  layers: readonly SelectedLayer[]
  index: number
  frame: number
  fps: number
  match: PickMatch | null | undefined
  listOpen: boolean
  text: string
  send: SendState
  still: StillState
  textRef: Ref<HTMLTextAreaElement>
  listRef: RefObject<HTMLOListElement | null>
  onListOpen: (open: boolean) => void
  onLayer: (index: number) => void
  onMove: (delta: 1 | -1) => void
  onText: (text: string) => void
  onSend: () => void
  onStage: () => void
  onClose: () => void
}

function MatchRow({ match, fps }: { match: PickMatch | null; fps: number }) {
  const copy = useCopy(pickPanelCopy)

  if (!match) {
    return (
      <p className="flex items-center gap-1.5 text-muted-foreground" data-testid="pick-no-item">
        <GalleryHorizontalEnd className="size-3.5 shrink-0" />
        {copy.noClip}
      </p>
    )
  }
  const { item } = match
  return (
    <div className="flex min-w-0 items-start gap-1.5" data-testid="pick-item">
      <GalleryHorizontalEnd className="mt-px size-3.5 shrink-0 text-primary" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="truncate" title={`${match.track} · ${item.label}`}>
          <span className="font-medium">{match.track}</span>
          <span className="text-muted-foreground"> · </span>
          {item.label}
        </p>
        <p className="text-muted-foreground tabular-nums" data-testid="pick-item-range">
          {copy.inVideo(clockSpan(item.from, item.to, fps), durationText((item.to - item.from) / fps))}
        </p>
        {match.occurrence ? (
          <p className="text-muted-foreground" data-testid="pick-item-occurrence">
            {occurrenceText(match.occurrence)}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function StatusLine({ send, still }: { send: SendState; still: StillState }) {
  const copy = useCopy(pickPanelCopy)

  let content: ReactNode
  if (send.kind === 'failed') content = <span className="text-destructive-foreground">{send.error}</span>
  else if (!embedded) content = NOT_EMBEDDED_MESSAGE()
  else if (still.kind === 'pending')
    content = (
      <span className="inline-flex items-center gap-1">
        <Spinner className="size-3" />
        {copy.capturing}
      </span>
    )
  else if (still.kind === 'failed')
    content = (
      <span className="text-warning-foreground">
        {copy.captureFailed}
        {still.error}
      </span>
    )
  else return null
  return (
    <p className="text-[11px] text-muted-foreground" data-testid="pick-status">
      {content}
    </p>
  )
}

export function PickPanel(props: PickPanelProps) {
  const copy = useCopy(pickPanelCopy)

  const { variant, layers, index, frame, fps, match, listOpen, text, send } = props
  const layer = layers[index]
  if (!layer) return null
  const panel = variant === 'panel'
  const done = send.kind === 'composed' || send.kind === 'staged'

  const onTextKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    props.onStage()
  }

  const header = (
    <div className={cn('flex items-start gap-2', panel && 'border-b px-4 py-3')}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate font-medium text-sm" title={layer.text ?? shownName(layer)} data-testid="pick-title">
          {shownName(layer)}
          {layer.text ? (
            <span className="font-normal text-muted-foreground">
              {copy.open}
              {layer.text}
              {copy.close}
            </span>
          ) : null}
        </p>
        <p
          className="truncate font-mono text-muted-foreground"
          title={layer.at ? `${layer.at.file}:${layer.at.line}:${layer.at.column}` : undefined}
          data-testid="pick-location"
        >
          {layer.label ? <span className="font-sans">{layer.name} · </span> : null}
          {layer.at ? `${layer.at.file}:${layer.at.line}` : copy.component}
        </p>
        <p className="text-muted-foreground tabular-nums">{copy.atFrame(clockTime(frame, fps), frame)}</p>
      </div>
      {panel ? (
        <Button variant="outline" size="xs" className="shrink-0" onClick={props.onClose} data-testid="pick-close">
          {copy.exit}
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={copy.exit}
          title={copy.exitHint}
          onClick={props.onClose}
          data-testid="pick-close"
        >
          <X />
        </Button>
      )}
    </div>
  )

  const layerRow = (
    <div className={cn('flex items-center gap-0.5', XS_GHOST_AT_START, XS_LABELED_GHOST_AT_END)}>
      <Button
        variant="ghost"
        size="xs"
        className="min-w-0 shrink"
        aria-expanded={listOpen}
        onClick={() => props.onListOpen(!listOpen)}
        data-testid="pick-layer-list-toggle"
      >
        <Layers />
        <span className="truncate">{copy.layers(layerDepthText(index, layers.length), layers.length)}</span>
      </Button>
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <Hint label={index >= layers.length - 1 ? copy.outermost : null}>
          <Button
            variant="ghost"
            size="xs"
            disabled={index >= layers.length - 1}
            onClick={() => props.onMove(1)}
            data-testid="pick-outer"
          >
            <ChevronUp />
            {copy.outer}
          </Button>
        </Hint>
        <Hint label={index <= 0 ? copy.innermost : null}>
          <Button
            variant="ghost"
            size="xs"
            disabled={index <= 0}
            onClick={() => props.onMove(-1)}
            data-testid="pick-inner"
          >
            <ChevronDown />
            {copy.inner}
          </Button>
        </Hint>
      </div>
    </div>
  )

  const list = listOpen ? (
    <ol
      ref={props.listRef}
      className={cn('shrink-0 overflow-auto rounded-lg border p-0.5', panel ? 'max-h-40' : 'max-h-28')}
      data-testid="pick-layers"
    >
      {layers
        .map((candidate, position) => ({ candidate, position }))
        .reverse()
        .map(({ candidate, position }) => (
          <li key={`${position}:${candidate.name}`}>
            <button
              type="button"
              onClick={() => props.onLayer(position)}
              className={cn(
                'flex w-full min-w-0 items-baseline gap-2 rounded-sm px-2 py-1 text-left outline-none hover:bg-accent focus-visible:bg-accent',
                position === index && 'bg-accent font-medium text-accent-foreground',
              )}
              data-index={position}
              aria-current={position === index || undefined}
            >
              <span className="min-w-0 truncate">
                {shownName(candidate)}
                {candidate.label ? <span className="text-muted-foreground"> · {candidate.name}</span> : null}
              </span>
              <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">
                {shortLocation(candidate.at)}
              </span>
            </button>
          </li>
        ))}
    </ol>
  ) : null

  const sent = (
    <p className="flex items-center gap-1.5 py-2 text-success-foreground" data-testid="pick-sent">
      <CircleCheck className="size-4" />
      {send.kind === 'staged' ? copy.staged : copy.filled}
    </p>
  )

  const input = (
    <Textarea
      ref={props.textRef}
      value={text}
      onChange={(event) => props.onText(event.target.value)}
      onKeyDown={onTextKey}
      placeholder={copy.note}
      aria-label={copy.note}
      rows={2}
      size="sm"
      className={cn('shrink-0 *:min-h-14 *:resize-none', panel ? '*:max-h-24' : '*:max-h-40')}
      data-testid="pick-text"
    />
  )

  const buttons = (
    <div className="flex items-center justify-end gap-2">
      <Hint label={text.trim() ? null : copy.needNote}>
        <Button
          variant="outline"
          size="sm"
          onClick={props.onStage}
          disabled={!text.trim() || send.kind === 'sending'}
          data-testid="pick-stage"
        >
          <Plus />
          {copy.stage}
        </Button>
      </Hint>
      <Hint label={!embedded ? NOT_EMBEDDED_MESSAGE() : !text.trim() ? copy.needNote : null}>
        <Button
          size="sm"
          onClick={props.onSend}
          disabled={!embedded || !text.trim()}
          loading={send.kind === 'sending'}
          data-testid="pick-send"
        >
          <MessageSquarePlus />
          {copy.fill}
        </Button>
      </Hint>
    </div>
  )

  const body = (
    <>
      {match === undefined ? null : <MatchRow match={match} fps={fps} />}
      {layerRow}
      {list}
      {done ? (
        sent
      ) : (
        <>
          {input}
          <StatusLine send={send} still={props.still} />
        </>
      )}
    </>
  )

  if (panel) {
    return (
      <div className="flex min-h-0 flex-1 flex-col text-xs" data-testid="pick-panel">
        {header}
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 py-3" data-testid="pick-panel-scroll">
          {match === undefined ? null : <MatchRow match={match} fps={fps} />}
          {layerRow}
          {list}
        </div>
        <div className="flex shrink-0 flex-col gap-2 border-t px-4 py-2.5" data-testid="pick-composer">
          {done ? (
            sent
          ) : (
            <>
              {input}
              <StatusLine send={send} still={props.still} />
              {buttons}
            </>
          )}
        </div>
      </div>
    )
  }
  return (
    <>
      {header}
      {body}
      {done ? null : buttons}
    </>
  )
}
