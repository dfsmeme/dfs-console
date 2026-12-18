import type { SourceLocation } from '@dfs/contracts'
import { bothOf, copyOf, type LocalizedText, listSeparator, localized } from '@dfs/contracts'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  Eye,
  FileSearch,
  MessageSquarePlus,
  MousePointerClick,
  Repeat,
} from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { BLOCK_EMPTY_TITLE } from '@/components/area-empty'
import { Hint } from '@/components/hint'
import { menuTarget } from '@/components/page-menu'
import { type Tone, ToneBadge } from '@/components/tone'
import { clockSpan, durationText } from '@/editor/timecode'
import { fetchMediaInfo, useCompressionStatus, useServerEvent } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import { errorText } from '@/lib/failure'
import { ICON_XS_GHOST_AT_END } from '@/lib/ghost-edge'
import { encodePublicPath } from '@/remotion/static-files'
import { usedSpanText } from '@/solo/solo'
import { SoloPreview } from '@/solo/solo-preview'
import { AssetLocate, repoPathOf, useSoloMedia } from '@/solo/sources'
import { OpenViewerButton, viewerRequestFor } from '@/viewer/open-viewer'
import type { CompressedState, MediaInfo, MediaProject } from '../../../shared/api'
import { selectionPanelCopy } from '../copy/timeline/selection-panel'
import { loopsText } from './actions'
import { CLIP_PANEL_MENU } from './clip-menu'
import { UNKNOWN_FILE } from './clip-menu-model'
import { canLoop, type LoopRange, MIN_LOOP_FRAMES } from './loop'
import { type PanelSpan, panelsOverlapping, panelsText } from './panels'
import {
  adjacentSelected,
  codeLocationOf,
  fileRangeOf,
  locationText,
  occurrenceText,
  type PathOf,
  type Selected,
  shortLocationText,
} from './references'
import type { TimelineItem, Track } from './tracks'
import { useReferenceContext } from './use-reference-context'

const BUTTON_ROW = '-ms-2.5 flex flex-wrap gap-1.5'
const TOGGLE_PADDING = 'px-[calc(--spacing(2.5)-1px)]'

const COMPRESSED_TEXT: Record<CompressedState, { text: LocalizedText; tone: Tone }> = {
  ready: { text: bothOf(selectionPanelCopy, 'compressed'), tone: 'muted' },
  pending: { text: bothOf(selectionPanelCopy, 'pending'), tone: 'warning' },
  failed: { text: bothOf(selectionPanelCopy, 'failed'), tone: 'danger' },
  original: { text: bothOf(selectionPanelCopy, 'original'), tone: 'muted' },
  off: { text: bothOf(selectionPanelCopy, 'off'), tone: 'muted' },
}

function sizeText(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

function spanText(from: number, to: number, fps: number) {
  return copyOf(selectionPanelCopy).spanDuration(clockSpan(from, to, fps), durationText((to - from) / fps))
}

function Row({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 py-0.5 text-xs" data-testid={testId}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground tabular-nums">{children}</dd>
    </div>
  )
}

function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-1" aria-label={title} data-testid={testId}>
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <dl className="flex flex-col">{children}</dl>
    </section>
  )
}

function useMediaInfo(path: string | null, compressing: string) {
  const copy = useCopy(selectionPanelCopy)

  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{ path: string; info: MediaInfo | null; error: string | null } | null>(null)
  useServerEvent('public', (event) => {
    if (path && Object.hasOwn(event.files, path)) setRevision((value) => value + 1)
  })
  const request = useMemo(() => (path ? { path, revision, compressing } : null), [path, revision, compressing])
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    fetchMediaInfo(request.path, controller.signal)
      .then((info) => setState({ path: request.path, info, error: info ? null : copy.notInProject }))
      .catch((error: Error) => {
        if (!controller.signal.aborted) setState({ path: request.path, info: null, error: errorText(error) })
      })
    return () => controller.abort()
  }, [request, copy.notInProject])
  return state && state.path === path ? state : null
}

function compressedNow(info: MediaInfo, pending: readonly string[], failed: readonly { path: string }[]) {
  if (pending.includes(info.path)) return 'pending'
  if (failed.some((entry) => entry.path === info.path)) return 'failed'
  return info.compressed
}

function FileSection({ path, kind }: { path: string; kind: 'video' | 'audio' | 'image' }) {
  const copy = useCopy(selectionPanelCopy)

  const compression = useCompressionStatus()
  const pending = compression?.pending.includes(path) ?? false
  const failed = compression?.failed.some((entry) => entry.path === path) ?? false
  const loaded = useMediaInfo(path, `${pending}|${failed}`)
  const info = loaded?.info ?? null
  const compressed = info ? compressedNow(info, compression?.pending ?? [], compression?.failed ?? []) : null
  return (
    <Section title={copy.file} testId="reference-file">
      <Row label={copy.path}>
        <span className="font-mono text-xs">{path}</span>
      </Row>
      {loaded?.error ? (
        <Row label={copy.info}>
          <span className="text-destructive-foreground">{loaded.error}</span>
        </Row>
      ) : !info ? (
        <Row label={copy.info}>
          <span className="text-muted-foreground">{copy.loading}</span>
        </Row>
      ) : (
        <>
          {kind === 'image' ? null : (
            <Row label={copy.duration}>{info.duration === null ? copy.readFailed : durationText(info.duration)}</Row>
          )}
          {kind !== 'audio' ? (
            <Row label={copy.resolution}>
              {info.width && info.height ? `${info.width}×${info.height}` : copy.readFailed}
            </Row>
          ) : null}
          <Row label={copy.size}>{sizeText(info.size)}</Row>
          <Row label={copy.compressedVersion} testId="reference-compressed">
            {compressed ? (
              <ToneBadge tone={COMPRESSED_TEXT[compressed].tone}>
                {localized(COMPRESSED_TEXT[compressed].text)}
              </ToneBadge>
            ) : null}
          </Row>
        </>
      )}
    </Section>
  )
}

export interface SelectionPanelProps {
  project: MediaProject
  selected: Selected
  tracks: readonly Track[]
  panels: readonly PanelSpan[]
  fps: number
  pathOf: PathOf
  loopRange: LoopRange | null
  onLoopRange: (range: LoopRange | null) => void
  onSelect: (selected: Selected) => void
  onSeek: (frame: number) => void
  onPausePlayer?: () => void
  clipNoteOpen: boolean
  onClipNote: (item: TimelineItem, open: boolean) => void
}

export function SelectionEmpty({ note = null }: { note?: string | null }) {
  const copy = useCopy(selectionPanelCopy)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto" data-testid="selection-empty">
      {note ? (
        <Alert variant="warning" className="mx-3 mt-3 w-auto px-3 py-2 text-xs" data-testid="file-jump-note">
          <CircleAlert />
          <AlertDescription className="text-foreground text-xs leading-relaxed wrap-anywhere">{note}</AlertDescription>
        </Alert>
      ) : null}
      <Empty className="min-h-0 flex-1 gap-4 px-6 py-10 md:py-10">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MousePointerClick />
          </EmptyMedia>
          <EmptyTitle className={BLOCK_EMPTY_TITLE}>{copy.noClip}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    </div>
  )
}

function itemNoun(selected: Selected) {
  if (selected.item.kind === 'image') return copyOf(selectionPanelCopy).anImage
  return selected.item.kind === 'video' ? copyOf(selectionPanelCopy).aVideo : copyOf(selectionPanelCopy).anAudio
}

function Stepper({ tracks, selected, onSelect }: SelectionPanelProps) {
  const copy = useCopy(selectionPanelCopy)

  const noun = itemNoun(selected)
  const steps = [
    { direction: -1 as const, label: copy.prev(noun), edge: copy.first, icon: <ChevronLeft /> },
    { direction: 1 as const, label: copy.next(noun), edge: copy.last, icon: <ChevronRight /> },
  ]
  return (
    <div className={cn('ml-auto flex shrink-0 items-center gap-0.5', ICON_XS_GHOST_AT_END)}>
      {steps.map((step) => {
        const target = adjacentSelected(tracks, selected, step.direction)
        const name = target?.item.label ?? null
        return (
          <Hint key={step.direction} label={name ? step.label : step.edge}>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={step.label}
              disabled={!target}
              onClick={() => target && onSelect(target)}
              data-testid={step.direction < 0 ? 'selection-previous' : 'selection-next'}
            >
              {step.icon}
            </Button>
          </Hint>
        )
      })}
    </div>
  )
}

export function SelectionPanel(props: SelectionPanelProps) {
  return (
    <div
      key={props.selected.item.key}
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-4 py-3 [container-type:size]"
      data-testid="selection-panel"
      {...menuTarget(CLIP_PANEL_MENU, props.selected.item.key)}
    >
      {props.selected.item.kind === 'image' ? (
        <ImageDetail {...props} item={props.selected.item} />
      ) : (
        <ReferenceDetail {...props} item={props.selected.item} />
      )}
    </div>
  )
}

function LoopButton({
  range,
  loopRange,
  onLoopRange,
  label,
}: {
  range: LoopRange
  loopRange: LoopRange | null
  onLoopRange: (range: LoopRange | null) => void
  label: string
}) {
  const copy = useCopy(selectionPanelCopy)

  const looping = loopRange?.key === range.key
  const loopable = canLoop(range)
  return (
    <Hint label={loopable ? null : copy.tooShort(label, MIN_LOOP_FRAMES)}>
      <Toggle
        size="sm"
        className={TOGGLE_PADDING}
        pressed={looping}
        disabled={!loopable}
        onPressedChange={() => onLoopRange(looping ? null : range)}
        data-testid="loop-selected"
      >
        <Repeat />
        {looping ? copy.stopLoop : copy.loopIt(label)}
      </Toggle>
    </Hint>
  )
}

function kindLabel(item: TimelineItem) {
  if (item.sound) return copyOf(selectionPanelCopy).videoSound
  if (item.kind === 'video')
    return item.muted ? copyOf(selectionPanelCopy).videoMuted : copyOf(selectionPanelCopy).video
  return copyOf(selectionPanelCopy).audio
}

function SoloButton({ onOpen, label = copyOf(selectionPanelCopy).solo }: { onOpen: () => void; label?: string }) {
  useCopy(selectionPanelCopy)

  return (
    <Button variant="ghost" size="sm" onClick={onOpen} data-testid="solo-open">
      <Eye />
      {label}
    </Button>
  )
}

function OriginalButton({ project, path }: { project: MediaProject; path: string }) {
  const copy = useCopy(selectionPanelCopy)

  return (
    <Button
      variant="ghost"
      size="sm"
      render={
        <a
          href={appUrl(`${project.originalStaticPath}/${encodePublicPath(path)}`)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={copy.openNewTab}
        />
      }
      data-testid="open-original"
    >
      <ExternalLink />
      {copy.openOriginal}
    </Button>
  )
}

function BlockedButton({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <Hint label={UNKNOWN_FILE()}>
      <Button variant="ghost" size="sm" disabled>
        {icon}
        {label}
      </Button>
    </Hint>
  )
}

function LocationRow({ location, children }: { location: SourceLocation | null; children?: ReactNode }) {
  const copy = useCopy(selectionPanelCopy)

  return (
    <Row label={copy.codeAt} testId="reference-location">
      {location ? (
        <span className="font-mono text-xs" title={locationText(location)}>
          {shortLocationText(location)}
        </span>
      ) : (
        <span className="text-muted-foreground">{copy.unknown}</span>
      )}
      {children}
    </Row>
  )
}

function OthersSection({
  others,
  roots,
  panels,
  fps,
  onSelect,
}: {
  others: readonly TimelineItem[]
  roots: readonly string[]
  panels: readonly PanelSpan[]
  fps: number
  onSelect: (selected: Selected) => void
}) {
  const copy = useCopy(selectionPanelCopy)

  return (
    <section className="flex flex-col gap-1" aria-label={copy.otherRefs} data-testid="reference-others">
      <h3 className="text-xs font-medium text-muted-foreground">
        {copy.otherRefsOpen}
        {others.length}
        {copy.close}
      </h3>
      {others.length === 0 ? (
        <p className="text-xs text-muted-foreground">{copy.noOtherRefs}</p>
      ) : (
        <ul className="flex flex-col">
          {others.map((other) => {
            const location = codeLocationOf(other.at, roots)
            const where = panelsText(panelsOverlapping(panels, other.from, other.to))
            return (
              <li key={other.key}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-baseline gap-x-2 rounded-sm px-1 py-0.5 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onSelect({ kind: 'reference', item: other })}
                  {...menuTarget(CLIP_PANEL_MENU, other.key)}
                >
                  <span className="tabular-nums">{clockSpan(other.from, other.to, fps)}</span>
                  {where ? <span className="text-muted-foreground">{where}</span> : null}
                  {location ? (
                    <span className="font-mono text-xs text-muted-foreground" title={locationText(location)}>
                      {shortLocationText(location)}
                    </span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function ImageDetail(props: SelectionPanelProps & { item: TimelineItem }) {
  const copy = useCopy(selectionPanelCopy)

  const { project, item, tracks, panels, fps, pathOf, loopRange, onLoopRange, onSelect } = props
  const roots = useMemo(() => [project.repoDir, project.remotionDir], [project.repoDir, project.remotionDir])
  const path = pathOf(item.src)
  const repoPath = path ? repoPathOf(project, path) : null
  const media = useSoloMedia(project, repoPath, 'image', true)
  const location = codeLocationOf(item.at, roots)
  const others = useMemo(
    () =>
      path
        ? tracks.flatMap((track) =>
            track.items.filter(
              (entry) =>
                entry.kind === 'image' &&
                entry.key !== item.key &&
                entry.names.length === 1 &&
                pathOf(entry.src) === path,
            ),
          )
        : [],
    [tracks, item.key, path, pathOf],
  )
  const panelLabelText = panelsText(panelsOverlapping(panels, item.from, item.to))
  const range: LoopRange = { key: item.key, from: item.from, to: item.to, label: item.label }
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <ToneBadge tone="muted">{copy.image}</ToneBadge>
          <Stepper {...props} />
        </div>
        <h2 className="break-all text-sm font-medium" data-testid="reference-name">
          {item.label}
        </h2>
      </header>
      {media ? <SoloPreview title={item.label} media={media} ranges={[]} rangesLabel="" fps={fps} /> : null}
      <div className={BUTTON_ROW}>
        {path ? (
          <OpenViewerButton request={viewerRequestFor(project, item, path)} />
        ) : (
          <BlockedButton icon={<FileSearch />} label={copy.viewInPanel} />
        )}
      </div>
      {path ? <FileSection path={path} kind="image" /> : null}
      {repoPath ? <AssetLocate repoPath={repoPath} /> : null}
      <Section title={copy.usage} testId="reference-usage">
        {path ? null : (
          <Row label={copy.file}>
            <span className="text-muted-foreground">{copy.unknown}</span>
          </Row>
        )}
        {item.names.length > 1 ? <Row label={copy.group}>{item.names.join(listSeparator())}</Row> : null}
        <Row label={copy.timeInVideo}>{spanText(item.from, item.to, fps)}</Row>
        {panelLabelText ? <Row label={copy.panelOf}>{panelLabelText}</Row> : null}
        <LocationRow location={location} />
      </Section>
      <div className={BUTTON_ROW}>
        <LoopButton range={range} loopRange={loopRange} onLoopRange={onLoopRange} label={copy.thisClip} />
        {path ? (
          <OriginalButton project={project} path={path} />
        ) : (
          <BlockedButton icon={<ExternalLink />} label={copy.openOriginal} />
        )}
      </div>
      {path ? <OthersSection others={others} roots={roots} panels={panels} fps={fps} onSelect={onSelect} /> : null}
    </>
  )
}

function AssistantButton({
  blocked,
  open,
  onChange,
}: {
  blocked: string | null
  open: boolean
  onChange: (open: boolean) => void
}) {
  const copy = useCopy(selectionPanelCopy)

  return (
    <div className={BUTTON_ROW}>
      <Hint label={blocked ?? (open ? copy.closeHand : null)}>
        <Toggle
          size="sm"
          className={TOGGLE_PADDING}
          pressed={open && blocked === null}
          disabled={blocked !== null}
          onPressedChange={onChange}
          data-testid="clip-assistant"
        >
          <MessageSquarePlus />
          {copy.hand}
        </Toggle>
      </Hint>
    </div>
  )
}

function ReferenceDetail(props: SelectionPanelProps & { item: TimelineItem }) {
  const copy = useCopy(selectionPanelCopy)

  const { project, item, panels, fps, loopRange, onLoopRange, onSelect } = props
  const { path, repoPath, roots, others, context } = useReferenceContext(props)
  const fileRange = useMemo(() => fileRangeOf(item), [item])
  const [solo, setSolo] = useState(false)
  const openSolo = () => {
    props.onPausePlayer?.()
    setSolo(true)
  }
  const soloKind = item.kind === 'video' || item.sound ? 'video' : 'audio'
  const soloMedia = useSoloMedia(project, repoPath, soloKind, solo)
  const range: LoopRange = { key: item.key, from: item.from, to: item.to, label: item.label }
  const location = context?.at ?? codeLocationOf(item.at, roots)
  const panelLabelText = panelsText(context?.panels ?? panelsOverlapping(panels, item.from, item.to))
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <ToneBadge tone="muted">{kindLabel(item)}</ToneBadge>
          <Stepper {...props} />
        </div>
        <h2 className="break-all text-sm font-medium" data-testid="reference-name">
          {item.label}
        </h2>
      </header>
      {path && solo && soloMedia ? (
        <SoloPreview
          key={repoPath}
          title={item.label}
          media={soloMedia}
          ranges={fileRange ? [fileRange] : []}
          rangesLabel={copy.fileRange}
          fps={fps}
          length={item.fileLength ?? null}
          onClose={() => setSolo(false)}
        />
      ) : path ? (
        <div className={BUTTON_ROW}>
          <SoloButton onOpen={openSolo} />
          <OpenViewerButton request={viewerRequestFor(project, item, path)} />
        </div>
      ) : (
        <div className={BUTTON_ROW}>
          <BlockedButton icon={<Eye />} label={copy.solo} />
          <BlockedButton icon={<FileSearch />} label={copy.viewInPanel} />
        </div>
      )}
      <AssistantButton
        blocked={context ? null : UNKNOWN_FILE()}
        open={props.clipNoteOpen}
        onChange={(open) => props.onClipNote(item, open)}
      />
      {path ? <FileSection path={path} kind={soloKind} /> : null}
      {repoPath ? <AssetLocate repoPath={repoPath} /> : null}
      <Section title={copy.usage} testId="reference-usage">
        {path ? null : (
          <Row label={copy.file}>
            <span className="text-muted-foreground">{copy.unknown}</span>
          </Row>
        )}
        <Row label={copy.fileRange}>
          {fileRange ? usedSpanText(fileRange, fps) : copy.unknown}
          {item.loops ? copy.loops(loopsText(item.loops)) : ''}
        </Row>
        <Row label={copy.timeInVideo}>{spanText(item.from, item.to, fps)}</Row>
        {panelLabelText ? <Row label={copy.panelOf}>{panelLabelText}</Row> : null}
        <LocationRow location={location}>
          {context?.outerAt ? (
            <span className="block text-muted-foreground">
              {copy.outer}{' '}
              <span className="font-mono text-xs" title={locationText(context.outerAt)}>
                {shortLocationText(context.outerAt)}
              </span>
            </span>
          ) : null}
          {context?.occurrence ? (
            <span className="block text-muted-foreground" data-testid="reference-occurrence">
              {occurrenceText(context.occurrence)}
            </span>
          ) : null}
        </LocationRow>
      </Section>
      <div className={BUTTON_ROW}>
        <LoopButton range={range} loopRange={loopRange} onLoopRange={onLoopRange} label={copy.thisClip} />
        {path ? (
          <OriginalButton project={project} path={path} />
        ) : (
          <BlockedButton icon={<ExternalLink />} label={copy.openOriginal} />
        )}
      </div>
      {path ? <OthersSection others={others} roots={roots} panels={panels} fps={fps} onSelect={onSelect} /> : null}
    </>
  )
}
