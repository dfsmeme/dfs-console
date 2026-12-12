import { localized } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { History, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Failure, Loading } from '@/library/materials'
import { TextDiffView } from '@/library/text-diff-view'
import { formatBytes } from '../../../shared/bytes'
import { describeEffectChange, type EffectState, type EffectVersionInfo } from '../../../shared/effects'
import { AUTHOR_NAMES, clock } from '../../../shared/versions'
import { effectHistoryCopy } from '../copy/effects/history'
import { fetchEffectVersion, fetchEffectVersions } from './api'
import { DemoVideo } from './demo-video'

type Shown = { info: EffectVersionInfo; state: EffectState; before: EffectState | null }

function FileList({ title, paths }: { title: string; paths: readonly string[] }) {
  if (!paths.length) return null
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <span className="text-muted-foreground">{title}</span>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {paths.map((path) => (
          <li key={path} className="min-w-0 wrap-anywhere font-mono text-xs">
            {path}
          </li>
        ))}
      </ul>
    </div>
  )
}

function useShown(effectId: string, version: number | null, stamp: number) {
  const [shown, setShown] = useState<{ key: string; value: Shown | null; error: string | null } | null>(null)
  const key = `${effectId}:${version}:${stamp}`
  useEffect(() => {
    if (!version) return
    const controller = new AbortController()
    Promise.all([
      fetchEffectVersion(effectId, version, controller.signal),
      version > 1 ? fetchEffectVersion(effectId, version - 1, controller.signal) : Promise.resolve(null),
    ])
      .then(([current, before]) => {
        if (!current.ok) return setShown({ key, value: null, error: current.error })
        setShown({
          key,
          value: { info: current.version, state: current.state, before: before?.ok ? before.state : null },
          error: null,
        })
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setShown({ key, value: null, error: caught.message })
      })
    return () => controller.abort()
  }, [effectId, version, key])
  return shown?.key === key ? shown : null
}

function Detail({
  effectId,
  shown,
  latest,
  restoreReason,
  onRestore,
}: {
  effectId: string
  shown: Shown
  latest: number
  restoreReason: string | null
  onRestore: (version: number) => void
}) {
  const copy = useCopy(effectHistoryCopy)

  const { info, state, before } = shown
  const files = info.changes.files
  const restore = (
    <Button
      size="sm"
      variant="outline"
      disabled={restoreReason !== null}
      onClick={() => onRestore(info.version)}
      data-restore={info.version}
    >
      <Undo2 />
      {copy.revertHere}
    </Button>
  )
  return (
    <article className="flex min-w-0 flex-col gap-4" data-effect-version={info.version}>
      <header className="flex min-w-0 flex-wrap items-center gap-2">
        <h3 className="font-semibold text-base">{copy.version(info.version)}</h3>
        <span className="text-muted-foreground text-sm">
          {localized(AUTHOR_NAMES[info.by])} · {clock(info.at)}
        </span>
        <div className="min-w-0 flex-1" />
        {info.version === latest ? null : restoreReason ? (
          <Tooltip>
            <TooltipTrigger render={<span className="inline-flex" />}>{restore}</TooltipTrigger>
            <TooltipPopup>{restoreReason}</TooltipPopup>
          </Tooltip>
        ) : (
          restore
        )}
      </header>
      <p className="text-sm" data-version-change>
        {describeEffectChange(info)}
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 @min-[60rem]:grid-cols-[minmax(0,1fr)_16rem] @min-[100rem]:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="flex min-w-0 flex-col gap-2">
            <h4 className="font-medium text-sm">
              {copy.description}
              {before ? copy.vsPrevious : ''}
            </h4>
            {before ? (
              before.description === state.description ? (
                <p className="text-muted-foreground text-sm">{copy.unchanged}</p>
              ) : (
                <TextDiffView before={before.description} after={state.description} />
              )
            ) : (
              <p className="whitespace-pre-wrap text-sm leading-6 wrap-anywhere" data-version-description>
                {state.description || copy.empty}
              </p>
            )}
          </section>
          {files ? (
            <section className="flex min-w-0 flex-col gap-2">
              <h4 className="font-medium text-sm">{copy.code}</h4>
              <FileList title={copy.added} paths={files.added} />
              <FileList title={copy.removed} paths={files.removed} />
              <FileList title={copy.changed} paths={files.changed} />
            </section>
          ) : null}
          <p className="text-muted-foreground text-xs">
            {copy.facts(
              state.duration,
              state.files.length,
              formatBytes(state.files.reduce((sum, file) => sum + file.size, 0)),
            )}
          </p>
        </div>
        {state.demo ? (
          <DemoVideo effectId={effectId} which={{ version: info.version }} stamp={state.demo.hash} />
        ) : (
          <p className="text-muted-foreground text-sm">
            {state.unbuildable ? copy.unbuildable(state.unbuildable) : copy.noDemo}
          </p>
        )}
      </div>
    </article>
  )
}

export function EffectHistory({
  effectId,
  latest,
  selected,
  restoreReason,
  onSelect,
  onRestore,
}: {
  effectId: string
  latest: number
  selected: number | null
  restoreReason: string | null
  onSelect: (version: number) => void
  onRestore: (version: number) => void
}) {
  const copy = useCopy(effectHistoryCopy)

  const [versions, setVersions] = useState<EffectVersionInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void latest
    const controller = new AbortController()
    fetchEffectVersions(effectId, controller.signal)
      .then((result) => {
        setVersions([...result.versions].sort((a, b) => b.version - a.version))
        setError(null)
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setError(caught.message)
      })
    return () => controller.abort()
  }, [effectId, latest])
  const current = selected ?? latest
  const shown = useShown(effectId, current, latest)

  if (!versions) return error ? <Failure title={copy.loadFailed} error={error} /> : <Loading />
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 @min-[48rem]:grid-cols-[16rem_minmax(0,1fr)]">
      <nav aria-label={copy.versions} className="min-w-0" data-effect-versions={versions.length}>
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {versions.map((entry) => {
            const active = entry.version === current
            return (
              <li key={entry.version}>
                <button
                  type="button"
                  className={cn(
                    'flex w-full min-w-0 cursor-pointer flex-col gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-2',
                    active && 'bg-accent',
                  )}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(entry.version)}
                  data-version={entry.version}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={cn('text-sm', active && 'font-medium')}>{copy.version(entry.version)}</span>
                    {entry.version === latest ? (
                      <Badge variant="outline" className="shrink-0">
                        {copy.current}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="line-clamp-2 text-muted-foreground text-xs leading-4">
                    {describeEffectChange(entry)}
                  </span>
                  <span className="text-muted-foreground text-xs leading-4">
                    {localized(AUTHOR_NAMES[entry.by])} · {clock(entry.at)}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </nav>
      {shown?.value ? (
        <Detail
          effectId={effectId}
          shown={shown.value}
          latest={latest}
          restoreReason={restoreReason}
          onRestore={onRestore}
        />
      ) : shown?.error ? (
        <Failure title={copy.versionFailed} error={shown.error} />
      ) : (
        <p className="flex items-center gap-2 text-muted-foreground text-sm">
          <History className="size-4" />
          {copy.loadingVersion(current)}
        </p>
      )}
    </div>
  )
}
