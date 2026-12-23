import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { focusStop, keepFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowLeft, ArrowRight, ChevronRight, ExternalLink, History, Palette, RotateCcw } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import {
  type FileSide,
  fetchCompare,
  fetchHistory,
  fetchVersionText,
  versionCoverUrl,
  versionMaterialUrl,
} from '@/lib/api'
import type {
  CompareResponse,
  MaterialChanges,
  MaterialFile,
  MaterialText,
  ProposalBrief,
  StyleExample,
  VersionDetail,
  VersionEntry,
} from '../../../shared/api'
import type { SectionInfo } from '../../../shared/sections'
import { AUTHOR_NAMES, clock, describeVersion, hasMaterialChanges } from '../../../shared/versions'
import { historyCopy } from '../copy/library/history'
import { SIDE_NAMES } from './file-source'
import { kindName } from './material-tree'
import { ProposalSources } from './proposals'
import { TextDiffView } from './text-diff-view'

function Loading() {
  const copy = useCopy(historyCopy)

  const revealed = useRevealed()
  if (!revealed) return null
  return (
    <p className="flex items-center gap-2 text-muted-foreground text-sm" data-history-loading>
      <Spinner className="size-4" />
      {copy.loading}
    </p>
  )
}

function Failure({ title, error }: { title: string; error: string }) {
  return (
    <div className="text-sm" role="alert">
      <p className="font-medium text-destructive-foreground">{title}</p>
      <p className="text-muted-foreground">
        <ErrorText text={error} />
      </p>
    </div>
  )
}

function nameOf(sections: readonly SectionInfo[]) {
  const names = new Map(sections.map((section) => [section.id, localized(section.name)]))
  return (id: string) => names.get(id) ?? id
}

export function inSectionOrder<T extends Pick<VersionEntry, 'changes'>>(entry: T, sections: readonly SectionInfo[]): T {
  const changed = entry.changes.sections
  if (!changed?.length) return entry
  const order = new Map(sections.map((section, index) => [section.id, index]))
  const rank = (id: string) => order.get(id) ?? sections.length
  const sorted = [...changed].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  return { ...entry, changes: { ...entry.changes, sections: sorted } }
}

export function defaultAgainst(selected: number, versions: readonly VersionEntry[]) {
  const older = versions.find((entry) => entry.version < selected)
  if (older) return older.version
  return versions.find((entry) => entry.version !== selected)?.version ?? null
}

function VersionList({
  versions,
  latest,
  selected,
  sections,
  sectionName,
  onSelect,
}: {
  versions: readonly VersionEntry[]
  latest: number
  selected: number
  sections: readonly SectionInfo[]
  sectionName: (id: string) => string
  onSelect: (version: number) => void
}) {
  const copy = useCopy(historyCopy)

  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {versions.map((entry) => {
        const current = entry.version === selected
        return (
          <li key={entry.version}>
            <button
              type="button"
              className={cn(
                'flex w-full min-w-0 cursor-pointer flex-col gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-2',
                current && 'bg-accent',
              )}
              aria-current={current ? 'true' : undefined}
              onClick={() => onSelect(entry.version)}
              data-version={entry.version}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className={cn('text-sm', current && 'font-medium')}>{copy.version(entry.version)}</span>
                {entry.version === latest ? (
                  <Badge variant="outline" className="shrink-0">
                    {copy.current}
                  </Badge>
                ) : null}
              </span>
              <span className="line-clamp-2 text-muted-foreground text-xs leading-4">
                {describeVersion(inSectionOrder(entry, sections), sectionName)}
              </span>
              <span className="text-muted-foreground text-xs leading-4">
                {localized(AUTHOR_NAMES[entry.by])} · {clock(entry.at)}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Block({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-2" data-compare-block={testId}>
      <h3 className="font-medium text-sm">{title}</h3>
      {children}
    </section>
  )
}

function Same({ text }: { text: string }) {
  return <p className="text-muted-foreground text-sm">{text}</p>
}

function Change({ label, before, after }: { label: string; before: ReactNode; after: ReactNode }) {
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 wrap-anywhere">{before}</span>
      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 wrap-anywhere">{after}</span>
    </li>
  )
}

function CoverThumb({ styleId, version, present }: { styleId: string; version: number; present: boolean }) {
  const copy = useCopy(historyCopy)

  if (!present)
    return (
      <span className="flex aspect-video w-24 items-center justify-center rounded-md border bg-muted text-muted-foreground">
        <Palette className="size-4" />
      </span>
    )
  return (
    <img
      src={versionCoverUrl(styleId, version)}
      alt={copy.coverOf(version)}
      className="aspect-video w-24 rounded-md border bg-muted object-contain"
      loading="lazy"
    />
  )
}

function Basics({ styleId, from, to }: { styleId: string; from: VersionDetail; to: VersionDetail }) {
  const copy = useCopy(historyCopy)

  const rows: ReactNode[] = []
  if (from.name !== to.name) rows.push(<Change key="name" label={copy.name} before={from.name} after={to.name} />)
  if (from.brand !== to.brand)
    rows.push(
      <Change
        key="brand"
        label={copy.brand}
        before={from.brand ? copy.yes : copy.no}
        after={to.brand ? copy.yes : copy.no}
      />,
    )
  const coverChanged = from.cover !== to.cover || to.changes.cover !== undefined
  if (coverChanged && (from.cover || to.cover))
    rows.push(
      <Change
        key="cover"
        label={copy.cover}
        before={<CoverThumb styleId={styleId} version={from.version} present={from.cover} />}
        after={<CoverThumb styleId={styleId} version={to.version} present={to.cover} />}
      />,
    )
  if (!rows.length) return null
  return <ul className="m-0 flex list-none flex-col gap-2 p-0">{rows}</ul>
}

function UsageChanges({
  from,
  to,
  sections,
}: {
  from: VersionDetail
  to: VersionDetail
  sections: readonly SectionInfo[]
}) {
  const copy = useCopy(historyCopy)

  const known = new Set(sections.map((section) => section.id))
  const extra = [...new Set([...Object.keys(from.sections), ...Object.keys(to.sections)])]
    .filter((id) => !known.has(id))
    .map((id) => ({ id, name: id }))
  const changed = [...sections, ...extra].filter(
    (section) => (from.sections[section.id] ?? '') !== (to.sections[section.id] ?? ''),
  )
  if (!changed.length) return <Same text={copy.sameUsage} />
  return changed.map((section) => (
    <div key={section.id} className="flex min-w-0 flex-col gap-1.5" data-usage-diff={section.id}>
      <h4 className="text-muted-foreground text-xs">{localized(section.name)}</h4>
      <TextDiffView before={from.sections[section.id] ?? ''} after={to.sections[section.id] ?? ''} />
    </div>
  ))
}

function exampleTitle(example: StyleExample) {
  return example.name.slice(example.name.lastIndexOf('/') + 1)
}

function ExampleChanges({
  from,
  to,
  sectionName,
}: {
  from: VersionDetail
  to: VersionDetail
  sectionName: (id: string) => string
}) {
  const copy = useCopy(historyCopy)

  const old = new Map(from.examples.map((example) => [example.id, example]))
  const next = new Map(to.examples.map((example) => [example.id, example]))
  const where = (section: string | null) => (section ? copy.quoted(sectionName(section)) : copy.unattached)
  const rows: ReactNode[] = []
  for (const example of to.examples) {
    const was = old.get(example.id)
    if (!was) {
      rows.push(
        <li key={`+${example.id}`} className="text-sm" data-example-change="added">
          <span className="text-success-foreground">{copy.added}</span> {exampleTitle(example)}
        </li>,
      )
      continue
    }
    if (was.file !== example.file)
      rows.push(
        <li key={`f${example.id}`} className="text-sm" data-example-change="file">
          <span className="text-muted-foreground">{copy.fileChanged}</span> {exampleTitle(example)}
        </li>,
      )
    if (was.caption !== example.caption)
      rows.push(
        <Change
          key={`c${example.id}`}
          label={copy.captionOf(exampleTitle(example))}
          before={was.caption || copy.empty}
          after={example.caption || copy.empty}
        />,
      )
    if (was.section !== example.section)
      rows.push(
        <Change
          key={`s${example.id}`}
          label={copy.sectionOf(exampleTitle(example))}
          before={where(was.section)}
          after={where(example.section)}
        />,
      )
  }
  for (const example of from.examples)
    if (!next.has(example.id))
      rows.push(
        <li key={`-${example.id}`} className="text-sm" data-example-change="removed">
          <span className="text-destructive-foreground">{copy.removed}</span> {exampleTitle(example)}
        </li>,
      )
  if (!rows.length) return <Same text={copy.sameExamples} />
  return <ul className="m-0 flex list-none flex-col gap-1.5 p-0">{rows}</ul>
}

function isText(file: MaterialFile) {
  return file.kind === 'markdown' || file.kind === 'text'
}

function useTexts(styleId: string, from: number, to: number, path: string, side: FileSide) {
  const [texts, setTexts] = useState<[MaterialText, MaterialText] | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchVersionText(styleId, from, path, controller.signal, side),
      fetchVersionText(styleId, to, path, controller.signal, side),
    ])
      .then(setTexts)
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') {
          const failed: MaterialText = { ok: false, error: caught.message }
          setTexts([failed, failed])
        }
      })
    return () => controller.abort()
  }, [styleId, from, to, path, side])
  return texts
}

type Span = { styleId: string; from: number; to: number; side: FileSide }

function FileDiff({ styleId, from, to, side, path }: Span & { path: string }) {
  const copy = useCopy(historyCopy)

  const texts = useTexts(styleId, from, to, path, side)
  if (!texts) return <Loading />
  const [before, after] = texts
  if (!before.ok) return <Failure title={copy.loadFailed} error={before.error} />
  if (!after.ok) return <Failure title={copy.loadFailed} error={after.error} />
  return (
    <>
      <TextDiffView before={before.text} after={after.text} mono />
      {before.truncated || after.truncated ? <p className="text-muted-foreground text-xs">{copy.firstTwoMb}</p> : null}
    </>
  )
}

function OpenFile({ href }: { href: string }) {
  const copy = useCopy(historyCopy)

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost"
            className="shrink-0"
            aria-label={copy.openFile}
            render={<a href={href} target="_blank" rel="noreferrer" />}
          />
        }
      >
        <ExternalLink />
      </TooltipTrigger>
      <TooltipPopup>{copy.openFile}</TooltipPopup>
    </Tooltip>
  )
}

function ChangedFile({ styleId, from, to, side, file }: Span & { file: MaterialFile }) {
  const [open, setOpen] = useState(false)
  const text = isText(file)
  return (
    <li className="flex min-w-0 flex-col gap-1.5" data-material-change="changed">
      <div className="flex min-w-0 items-center gap-1">
        {text ? (
          <button
            type="button"
            className="flex min-w-0 cursor-pointer items-center gap-1 text-left text-sm hover:underline"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            data-material-diff-toggle={file.path}
          >
            <ChevronRight
              className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
            />
            <span className="min-w-0 wrap-anywhere">{file.path}</span>
          </button>
        ) : (
          <span className="min-w-0 ps-4.5 text-sm wrap-anywhere">{file.path}</span>
        )}
        <span className="shrink-0 text-muted-foreground text-xs">{kindName(file)}</span>
        <OpenFile href={versionMaterialUrl(styleId, to, file.path, side)} />
      </div>
      {open ? <FileDiff styleId={styleId} from={from} to={to} side={side} path={file.path} /> : null}
    </li>
  )
}

function FileRows({
  title,
  files,
  href,
  tone,
  kind,
}: {
  title: string
  files: readonly MaterialFile[]
  href: (file: MaterialFile) => string
  tone: string
  kind: string
}) {
  const copy = useCopy(historyCopy)

  if (!files.length) return null
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h4 className={cn('text-xs', tone)}>{copy.count(title, files.length)}</h4>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {files.map((file) => (
          <li key={file.path} className="flex min-w-0 items-center gap-1" data-material-change={kind}>
            <span className="min-w-0 ps-4.5 text-sm wrap-anywhere">{file.path}</span>
            <span className="shrink-0 text-muted-foreground text-xs">{kindName(file)}</span>
            <OpenFile href={href(file)} />
          </li>
        ))}
      </ul>
    </div>
  )
}

export function MaterialChangeList({
  styleId,
  from,
  to,
  side = 'materials',
  changes,
}: {
  styleId: string
  from: number
  to: number
  side?: FileSide
  changes: MaterialChanges
}) {
  const copy = useCopy(historyCopy)

  const { added, removed, changed } = changes
  if (!added.length && !removed.length && !changed.length)
    return <Same text={copy.sameSide(localized(SIDE_NAMES[side]))} />
  return (
    <div className="flex min-w-0 flex-col gap-3" data-material-changes>
      <FileRows
        title={copy.added}
        files={added}
        href={(file) => versionMaterialUrl(styleId, to, file.path, side)}
        tone="text-success-foreground"
        kind="added"
      />
      <FileRows
        title={copy.removed}
        files={removed}
        href={(file) => versionMaterialUrl(styleId, from, file.path, side)}
        tone="text-destructive-foreground"
        kind="removed"
      />
      {changed.length ? (
        <div className="flex min-w-0 flex-col gap-1">
          <h4 className="text-muted-foreground text-xs">{copy.count(copy.changed, changed.length)}</h4>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {changed.map((file) => (
              <ChangedFile key={file.path} styleId={styleId} from={from} to={to} side={side} file={file} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function Compare({
  styleId,
  from,
  to,
  sections,
}: {
  styleId: string
  from: number
  to: number
  sections: readonly SectionInfo[]
}) {
  const copy = useCopy(historyCopy)

  const [result, setResult] = useState<{ key: string; body: CompareResponse } | null>(null)
  const key = `${from}:${to}`
  useEffect(() => {
    const controller = new AbortController()
    fetchCompare(styleId, from, to, controller.signal)
      .then((body) => setResult({ key: `${from}:${to}`, body }))
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError')
          setResult({ key: `${from}:${to}`, body: { ok: false, error: caught.message } })
      })
    return () => controller.abort()
  }, [styleId, from, to])
  if (result?.key !== key) return <Loading />
  const body = result.body
  if (!body.ok) return <Failure title={copy.compareFailed} error={body.error} />
  const sectionName = nameOf(sections)
  const basics = <Basics styleId={styleId} from={body.from} to={body.to} />
  return (
    <div className="flex min-w-0 flex-col gap-5" data-compare={key}>
      {basics}
      <Block title={copy.usage} testId="usage">
        <UsageChanges from={body.from} to={body.to} sections={sections} />
      </Block>
      <Block title={copy.examples} testId="examples">
        <ExampleChanges from={body.from} to={body.to} sectionName={sectionName} />
      </Block>
      <Block title={copy.materials} testId="materials">
        <MaterialChangeList styleId={styleId} from={from} to={to} changes={body.materials} />
      </Block>
      {hasMaterialChanges(body.originals) ? (
        <Block title={copy.originals} testId="originals">
          <MaterialChangeList styleId={styleId} from={from} to={to} side="originals" changes={body.originals} />
        </Block>
      ) : null}
    </div>
  )
}

export function HistoryTab({
  styleId,
  latest,
  sections,
  selected,
  against,
  restoreReason,
  canRestore,
  onShow,
  onRestore,
}: {
  styleId: string
  latest: number
  sections: readonly SectionInfo[]
  selected: number | null
  against: number | null
  restoreReason: string | null
  canRestore: boolean
  onShow: (version: number | null, against: number | null) => void
  onRestore: (version: number) => void
}) {
  const copy = useCopy(historyCopy)

  const [versions, setVersions] = useState<VersionEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void latest
    const controller = new AbortController()
    fetchHistory(styleId, controller.signal)
      .then((result) => {
        if (result.ok) {
          setVersions(result.versions)
          setError(null)
        } else setError(result.error)
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setError(caught.message)
      })
    return () => controller.abort()
  }, [styleId, latest])

  if (!versions) return error ? <Failure title={copy.historyFailed} error={error} /> : <Loading />
  const sectionName = nameOf(sections)
  const chosen = versions.find((entry) => entry.version === selected) ?? null
  const shown = chosen ?? versions[0]
  if (!shown) return <Same text={copy.noHistory} />
  const otherVersion = versions.find((entry) => entry.version === against && entry.version !== shown.version)
  const other = otherVersion?.version ?? defaultAgainst(shown.version, versions)
  const isLatest = shown.version === latest

  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 outline-none @min-[48rem]:grid-cols-[16rem_minmax(0,1fr)]"
      ref={keepFocus}
      tabIndex={-1}
      data-history={versions.length}
    >
      <nav
        aria-label={copy.versions}
        className={cn(
          'min-w-0 @min-[48rem]:sticky @min-[48rem]:top-0 @min-[48rem]:max-h-[calc(100svh-7rem)] @min-[48rem]:overflow-y-auto',
          chosen && '@max-[48rem]:hidden',
        )}
      >
        <VersionList
          versions={versions}
          latest={latest}
          selected={shown.version}
          sections={sections}
          sectionName={sectionName}
          onSelect={(version) => onShow(version, null)}
        />
      </nav>
      <article
        className={cn('flex min-w-0 flex-col gap-4', !chosen && '@max-[48rem]:hidden')}
        data-version-view={shown.version}
      >
        <header className="flex min-w-0 items-start gap-1.5">
          <Button
            size="icon-sm"
            variant="ghost"
            className="-ms-1.5 shrink-0 @min-[48rem]:hidden"
            aria-label={copy.backToVersions}
            onClick={() => onShow(null, null)}
            data-history-back
          >
            <ArrowLeft />
          </Button>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2
              className="rounded-sm font-medium text-sm leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...focusStop}
            >
              {copy.version(shown.version)}
            </h2>
            <p className="text-muted-foreground text-xs">
              {localized(AUTHOR_NAMES[shown.by])} · {clock(shown.at)} ·{' '}
              {describeVersion(inSectionOrder(shown, sections), sectionName)}
            </p>
            {shown.proposal ? <AdoptedFrom proposal={shown.proposal} /> : null}
          </div>
          {canRestore && !isLatest ? (
            <RestoreButton reason={restoreReason} onClick={() => onRestore(shown.version)} />
          ) : null}
        </header>
        {other === null ? (
          <Same text={copy.onlyOne} />
        ) : (
          <>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Select value={String(other)} onValueChange={(value) => onShow(shown.version, Number(value))}>
                <SelectTrigger className="w-auto min-w-36" aria-label={copy.compareWith} data-against>
                  <History />
                  <SelectValue>{copy.compareVersion(other)}</SelectValue>
                </SelectTrigger>
                <SelectPopup alignItemWithTrigger={false}>
                  {versions
                    .filter((entry) => entry.version !== shown.version)
                    .map((entry) => (
                      <SelectItem key={entry.version} value={String(entry.version)}>
                        {copy.version(entry.version)}
                        {entry.version === latest ? copy.currentParen : ''}
                      </SelectItem>
                    ))}
                </SelectPopup>
              </Select>
              <span className="text-muted-foreground text-xs" data-compare-direction>
                {copy.versionRange(Math.min(other, shown.version), Math.max(other, shown.version))}
              </span>
            </div>
            <Compare
              styleId={styleId}
              from={Math.min(other, shown.version)}
              to={Math.max(other, shown.version)}
              sections={sections}
            />
          </>
        )}
      </article>
    </div>
  )
}

function AdoptedFrom({ proposal }: { proposal: ProposalBrief }) {
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="mt-1.5 flex min-w-0 flex-col gap-1" data-version-proposal={proposal.id}>
      <p className="text-sm wrap-anywhere">{proposal.reason}</p>
      <ProposalSources proposal={proposal} origin onError={setError} />
      {error ? (
        <p className="text-destructive-foreground text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function RestoreButton({ reason, onClick }: { reason: string | null; onClick: () => void }) {
  const copy = useCopy(historyCopy)

  const button = (
    <Button size="sm" variant="outline" disabled={reason !== null} onClick={onClick} data-restore>
      <RotateCcw />
      {copy.revertHere}
    </Button>
  )
  if (!reason) return button
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex shrink-0" />}>{button}</TooltipTrigger>
      <TooltipPopup>{reason}</TooltipPopup>
    </Tooltip>
  )
}
