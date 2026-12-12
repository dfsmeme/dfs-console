import { ASSET_KIND_LABELS, ASSETS_PLUGIN_ID, copyOf, localized, parens } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { FrameTitle } from '@dfs/ui/components/ui/frame'
import { Progress } from '@dfs/ui/components/ui/progress'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowUpRight, Copy, ExternalLink, LibraryBig, Repeat } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { Hint } from '@/components/hint'
import { SectionBody, SectionFrame, SectionHeader } from '@/components/section-frame'
import { ToneBadge } from '@/components/tone'
import { clockSpan, durationText } from '@/editor/timecode'
import { copyPath } from '@/lib/clipboard'
import { embedded, openViewInHost } from '@/lib/host'
import { useAssetEntry } from '@/solo/sources'
import { panelsOverlapping, panelsText } from '@/timeline/panels'
import { codeLocationOf, locationText, shortLocationText } from '@/timeline/references'
import type { MediaInfo, MediaProject } from '../../../shared/api'
import { viewerInfoCopy } from '../copy/viewer/viewer-info'
import {
  channelOfUse,
  FILE_GONE,
  type FileUse,
  type InfoState,
  loopRangeOf,
  usedRangeText,
  VIEWER_KIND_LABELS,
  type ViewerFile,
  type ViewerKind,
} from './viewer'
import type { ViewerSource } from './viewer-media'
import type { LoopChoice } from './viewer-player'
import type { ViewerScan } from './viewer-scan'

const UNREADABLE = (): string => copyOf(viewerInfoCopy).readFailed

function sizeText(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

function timeText(ms: number) {
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return UNREADABLE()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function Row({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-2 py-0.5 text-xs" data-testid={testId}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground tabular-nums">{children}</dd>
    </div>
  )
}

function Unreadable() {
  return <span className="text-muted-foreground">{UNREADABLE()}</span>
}

function Block({
  title,
  aside,
  children,
  testId,
}: {
  title: ReactNode
  aside?: ReactNode
  children: ReactNode
  testId?: string
}) {
  return (
    <SectionFrame data-testid={testId}>
      <SectionHeader className="gap-2">
        <FrameTitle className="min-w-0 flex-1 truncate text-xs">{title}</FrameTitle>
        {aside}
      </SectionHeader>
      <SectionBody className="flex flex-col gap-2">{children}</SectionBody>
    </SectionFrame>
  )
}

function infoLines(kind: ViewerKind, info: MediaInfo) {
  const resolution = info.width && info.height ? `${info.width}×${info.height}` : null
  const codecs = [info.videoCodec, info.audioCodec].filter(Boolean).join(' + ')
  return (
    <>
      {kind !== 'image' ? (
        <Row label={copyOf(viewerInfoCopy).duration}>
          {info.duration === null ? <Unreadable /> : durationText(info.duration)}
        </Row>
      ) : null}
      {kind !== 'audio' ? <Row label={copyOf(viewerInfoCopy).resolution}>{resolution ?? <Unreadable />}</Row> : null}
      {kind === 'video' ? (
        <Row label={copyOf(viewerInfoCopy).fps}>{info.fps === null ? <Unreadable /> : `${info.fps} fps`}</Row>
      ) : null}
      <Row label={copyOf(viewerInfoCopy).codec}>{codecs || <Unreadable />}</Row>
      {kind === 'video' ? (
        <Row label={copyOf(viewerInfoCopy).audio}>
          {info.hasAudio ? copyOf(viewerInfoCopy).yes : copyOf(viewerInfoCopy).no}
        </Row>
      ) : null}
      <Row label={copyOf(viewerInfoCopy).size}>{sizeText(info.size)}</Row>
    </>
  )
}

export function FileInfoSection({
  file,
  kind,
  info,
  source,
}: {
  file: ViewerFile
  kind: ViewerKind
  info: InfoState
  source: ViewerSource
}) {
  const tx = useCopy(viewerInfoCopy)

  return (
    <Block title={tx.fileInfo} testId="viewer-file-info">
      <dl className="flex flex-col">
        <Row label={tx.pathInProject} testId="viewer-path">
          <span className="break-all font-mono text-[11px]">{file.repoPath}</span>
        </Row>
        <Row label={tx.kind}>{localized(VIEWER_KIND_LABELS[kind])}</Row>
        {info.kind === 'ready' ? (
          infoLines(kind, info.info)
        ) : info.kind === 'loading' ? (
          <Row label={tx.info}>
            <span className="text-muted-foreground">{tx.loading}</span>
          </Row>
        ) : info.kind === 'failed' ? (
          <Row label={tx.info}>
            <span className="text-destructive-foreground">
              {tx.readFailedColon}
              {info.error}
            </span>
          </Row>
        ) : info.kind === 'outside' ? (
          <Row label={tx.info}>
            <span className="text-muted-foreground">{tx.notMedia}</span>
          </Row>
        ) : (
          <Row label={tx.file} testId="viewer-file-gone">
            <ToneBadge tone="danger">{FILE_GONE()}</ToneBadge>
          </Row>
        )}
        {info.kind === 'missing' ? null : (
          <Row label={tx.compressed} testId="viewer-compressed">
            {source.compressed ? (
              <ToneBadge tone={source.compressed.tone}>{source.compressed.text}</ToneBadge>
            ) : (
              <Unreadable />
            )}
          </Row>
        )}
      </dl>
      <div className="flex flex-wrap gap-1.5">
        <Button variant="outline" size="sm" onClick={() => void copyPath(file.repoPath)} data-testid="viewer-copy-path">
          <Copy />
          {tx.copyPath}
        </Button>
        {source.gone ? (
          <Hint label={FILE_GONE()}>
            <Button variant="outline" size="sm" disabled data-testid="viewer-open-original">
              <ExternalLink />
              {tx.openOriginal}
            </Button>
          </Hint>
        ) : source.originalUrl ? (
          <Button
            variant="outline"
            size="sm"
            render={<a href={source.originalUrl} target="_blank" rel="noopener noreferrer" />}
            data-testid="viewer-open-original"
          >
            <ExternalLink />
            {tx.openOriginal}
          </Button>
        ) : null}
      </div>
    </Block>
  )
}

function OpenError({ error }: { error: string | null }) {
  return error ? <p className="text-xs text-destructive-foreground">{error}</p> : null
}

function useOpener() {
  const [error, setError] = useState<string | null>(null)
  const open = (request: Parameters<typeof openViewInHost>[0]) => {
    setError(null)
    openViewInHost(request).catch((caught: Error) => setError(caught.message))
  }
  return { error, open }
}

function NotEmbedded() {
  const tx = useCopy(viewerInfoCopy)

  return <p className="text-[11px] text-muted-foreground">{tx.jumpNeedConsole}</p>
}

export function LibrarySection({ file }: { file: ViewerFile }) {
  const tx = useCopy(viewerInfoCopy)

  const entry = useAssetEntry(file.repoPath)
  const opener = useOpener()
  if (!entry) {
    return (
      <Block title={tx.source} testId="viewer-source">
        <p className="text-xs text-muted-foreground" data-testid="viewer-source-file">
          {tx.projectFile}
        </p>
      </Block>
    )
  }
  const asset = entry.asset
  return (
    <Block title={tx.sourceAssets} testId="viewer-source">
      <dl className="flex flex-col" data-testid="viewer-source-asset">
        <Row label={tx.asset}>{asset ? asset.name : tx.notInLibrary}</Row>
        {asset ? <Row label={tx.kind}>{copyOf(ASSET_KIND_LABELS)[asset.kind]}</Row> : null}
        <Row label={tx.assetId}>
          <span className="font-mono text-[11px]">{entry.id}</span>
        </Row>
        {asset ? (
          <Row label={tx.projectUpload}>
            {asset.projectId ? (asset.projectName ?? asset.projectId) : tx.otherUpload}
          </Row>
        ) : null}
        {asset ? <Row label={tx.uploadedAt}>{timeText(asset.uploadedAt)}</Row> : null}
        {entry.state !== 'present' ? <Row label={tx.pullState}>{entry.error ?? tx.notPulled}</Row> : null}
      </dl>
      {embedded ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => opener.open({ plugin: ASSETS_PLUGIN_ID, params: { asset: entry.id } })}
          data-testid="viewer-open-library"
        >
          <LibraryBig />
          {tx.openInAssets}
        </Button>
      ) : (
        <NotEmbedded />
      )}
      <OpenError error={opener.error} />
    </Block>
  )
}

function UseLocation({ use, project }: { use: FileUse; project: MediaProject }) {
  const tx = useCopy(viewerInfoCopy)

  const roots = useMemo(() => [project.repoDir, project.remotionDir], [project.repoDir, project.remotionDir])
  const location = codeLocationOf(use.item.at, roots)
  return location ? (
    <span className="font-mono text-[11px]" title={locationText(location)}>
      {shortLocationText(location)}
    </span>
  ) : (
    <span className="text-muted-foreground">{tx.codeUnknown}</span>
  )
}

function UseRow({
  use,
  kind,
  project,
  scan,
  highlighted,
  loop,
  onLoop,
  onJump,
  missing,
}: {
  use: FileUse
  kind: ViewerKind
  project: MediaProject
  scan: ViewerScan
  highlighted: boolean
  loop: LoopChoice | null
  onLoop: (loop: LoopChoice | null) => void
  onJump: (use: FileUse) => void
  missing: boolean
}) {
  const tx = useCopy(viewerInfoCopy)

  const where = panelsText(panelsOverlapping(scan.panels, use.from, use.to))
  const range = missing ? null : loopRangeOf(use)
  const looping = loop?.key === use.key
  const label = tx.inVideo(clockSpan(use.from, use.to, scan.fps))
  const ranges = usedRangeText(use, kind, scan.fps)
  return (
    <li
      className={cn(
        'flex flex-col gap-1 rounded-md border px-2.5 py-2 text-xs',
        highlighted ? 'border-primary/60 bg-primary/6' : 'border-border',
      )}
      data-testid="viewer-use"
      data-use={use.key}
      data-highlighted={highlighted || undefined}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        {kind === 'video' ? <ToneBadge data-testid="viewer-use-channel">{channelOfUse(use)}</ToneBadge> : null}
        <span className="font-medium tabular-nums">{clockSpan(use.from, use.to, scan.fps)}</span>
        <span className="text-muted-foreground">{parens(durationText((use.to - use.from) / scan.fps))}</span>
        {where ? (
          <span className="text-muted-foreground">
            {tx.panel}
            {where}
          </span>
        ) : null}
        {highlighted ? <ToneBadge tone="info">{tx.openPosition}</ToneBadge> : null}
        {missing ? <ToneBadge tone="danger">{tx.fileMissing}</ToneBadge> : null}
      </div>
      {ranges ? (
        <p>
          <span className="text-muted-foreground">{tx.fileRange} </span>
          <span className="tabular-nums">{ranges}</span>
        </p>
      ) : null}
      {use.group ? (
        <p className="text-muted-foreground">
          {tx.groupPrefix}
          {use.group}
          {tx.groupSuffix}
        </p>
      ) : (
        <p className="min-w-0 break-words">
          <span className="text-muted-foreground">{tx.codeAt} </span>
          <UseLocation use={use} project={project} />
        </p>
      )}
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        {use.selectable ? (
          <Button variant="outline" size="xs" onClick={() => onJump(use)} data-testid="viewer-use-jump">
            <ArrowUpRight />
            {tx.selectInEditor}
          </Button>
        ) : null}
        {range ? (
          <Toggle
            variant="outline"
            size="sm"
            className="h-7 gap-1 px-2 text-xs sm:h-6"
            pressed={looping}
            onPressedChange={(pressed) => onLoop(pressed ? { key: use.key, range, label } : null)}
            data-testid="viewer-use-loop"
          >
            <Repeat />
            {looping ? tx.stopLoop : tx.loop}
          </Toggle>
        ) : null}
      </div>
    </li>
  )
}

export function UsesSection({
  project,
  kind,
  scan,
  uses,
  highlighted,
  loop,
  onLoop,
  onJump,
  jumpError,
  rootProblem,
  missing = false,
  lostFocus = null,
}: {
  project: MediaProject
  kind: ViewerKind
  scan: ViewerScan
  uses: readonly FileUse[]
  highlighted: ReadonlySet<string>
  loop: LoopChoice | null
  onLoop: (loop: LoopChoice | null) => void
  onJump: (use: FileUse) => void
  jumpError: string | null
  rootProblem: string | null
  missing?: boolean
  lostFocus?: string | null
}) {
  const tx = useCopy(viewerInfoCopy)

  const scanning = scan.state === 'scanning' || scan.state === 'waiting'
  const composition = scan.compositionId ? tx.composition(scan.compositionId) : tx.video
  return (
    <Block
      title={tx.usedAt(scan.state === 'ready' ? parens(String(uses.length)) : '')}
      aside={
        scanning && !rootProblem ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            {tx.scanning} {Math.round(scan.progress * 100)}%
            <Progress value={scan.progress * 100} className="w-12" />
          </span>
        ) : null
      }
      testId="viewer-uses"
    >
      {rootProblem || scan.state === 'failed' ? (
        <p className="text-xs text-destructive-foreground" data-testid="viewer-uses-failed">
          {tx.usesFailed}
          {rootProblem ?? scan.message}
        </p>
      ) : null}
      {lostFocus ? (
        <p className="text-warning-foreground text-xs" data-testid="viewer-focus-lost">
          {lostFocus}
        </p>
      ) : null}
      {missing && uses.length ? (
        <p className="text-xs text-destructive-foreground" data-testid="viewer-uses-missing">
          {tx.goneAt}
        </p>
      ) : null}
      {uses.length ? (
        <ol className="flex flex-col gap-1.5">
          {uses.map((use) => (
            <UseRow
              key={use.key}
              use={use}
              kind={kind}
              project={project}
              scan={scan}
              highlighted={highlighted.has(use.key)}
              loop={loop}
              onLoop={onLoop}
              onJump={onJump}
              missing={missing}
            />
          ))}
        </ol>
      ) : scan.state === 'ready' ? (
        <p className="text-xs text-muted-foreground" data-testid="viewer-uses-none">
          {composition} {tx.unused}
        </p>
      ) : null}
      {jumpError ? <p className="text-xs text-destructive-foreground">{jumpError}</p> : null}
      {!embedded ? <NotEmbedded /> : null}
    </Block>
  )
}
