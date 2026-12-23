import { comma, parens } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Popover, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { Separator } from '@dfs/ui/components/ui/separator'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { CircleCheck, CircleSlash, Info, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { TONE_TEXT, ToneBadge } from '@/components/tone'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import { useLocalCacheState } from '@/local-cache/local-cache'
import { publicVersion } from '@/remotion/static-files'
import type { CompressionStatus, ProjectAssetsState, TypecheckStatus } from '../../../shared/api'
import { statusIndicatorCopy } from '../copy/editor/status-indicator'
import { useCompositionMedia } from './composition-media'
import { compressionView, isRemoteHost } from './compression'
import {
  assetsEntry,
  chipEntries,
  compressionEntry,
  localCacheEntry,
  needsAttention,
  overallStatus,
  problemTone,
  progressText,
  type StatusEntry,
  type StatusLevel,
  typecheckEntry,
} from './status'
import { TypecheckDetails } from './typecheck'

const remote = isRemoteHost(window.location.hostname)

const DOT_COLOR = {
  danger: 'bg-destructive',
  warning: 'bg-warning',
  info: 'bg-info',
} as const

function CompactIcon({ entries }: { entries: readonly StatusEntry[] }) {
  const tone = problemTone(entries)
  if (tone === 'danger' || tone === 'warning') {
    return (
      <span className="relative flex" data-testid="status-compact" data-tone={tone}>
        <TriangleAlert className={TONE_TEXT[tone]} />
        <span
          className={cn('absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2 ring-background', DOT_COLOR[tone])}
        />
      </span>
    )
  }
  const noticed = entries.some((entry) => entry.tone === 'info')
  return (
    <span className="relative flex" data-testid="status-compact" data-tone={noticed ? 'info' : undefined}>
      {overallStatus(entries) === 'busy' ? (
        <Spinner className="text-muted-foreground" />
      ) : (
        <CircleCheck className="text-success-foreground" />
      )}
      {noticed ? (
        <span
          className={cn('absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2 ring-background', DOT_COLOR.info)}
        />
      ) : null}
    </span>
  )
}

const MEASURED_LEVELS = ['full', 'brief', 'icon'] as const

function EntryIcon({ entry }: { entry: StatusEntry }) {
  if (entry.busy) return <Spinner />
  if (needsAttention(entry)) return <TriangleAlert />
  if (entry.tone === 'info') return <Info />
  if (entry.inactive) return <CircleSlash />
  return <CircleCheck />
}

export function StatusIndicator({
  level,
  assets = null,
  typecheck,
  compression,
  faulty = false,
}: {
  level: StatusLevel
  assets?: ProjectAssetsState | null
  typecheck: TypecheckStatus | null
  compression: CompressionStatus | null
  faulty?: boolean
}) {
  const copy = useCopy(statusIndicatorCopy)

  const compositionMedia = useCompositionMedia()
  const localCache = useLocalCacheState()
  const popup = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const entries: StatusEntry[] = []
  const pulled = assetsEntry(assets)
  if (pulled) entries.push(pulled)
  if (typecheck) entries.push(typecheckEntry(typecheck))
  if (compression && compression.total > 0) {
    entries.push(
      compressionEntry(
        compressionView(compression, {
          remote,
          compositionMedia,
          playable: (file) => typeof publicVersion(file) === 'string',
        }),
      ),
    )
  }
  const cache = localCacheEntry(localCache)
  if (cache) entries.push(cache)
  if (entries.length === 0) return null
  const chips = chipEntries(entries)
  const overall = overallStatus(entries)
  if (faulty && overall === 'ok') return null
  const summary =
    overall === 'ok' ? copy.ok : overall === 'busy' ? copy.busy : chips.map((entry) => entry.chip).join(comma())
  const percent = progressText(entries)
  const content = (shown: StatusLevel, live: boolean) =>
    shown === 'icon' ? (
      <>
        <CompactIcon entries={entries} />
        {percent && problemTone(entries) === null ? (
          <span
            className="text-muted-foreground text-xs tabular-nums"
            data-testid={live ? 'status-percent' : undefined}
          >
            {percent}
          </span>
        ) : null}
      </>
    ) : chips.length === 0 ? (
      overall === 'busy' ? (
        <Spinner className="text-muted-foreground" />
      ) : (
        <CircleCheck className="text-success-foreground" />
      )
    ) : (
      chips.map((entry) => (
        <ToneBadge
          key={entry.id}
          tone={entry.tone}
          className="min-w-0 shrink justify-start"
          data-testid={live ? `status-chip-${entry.id}` : undefined}
        >
          <EntryIcon entry={entry} />
          <span className="truncate">{shown === 'full' ? entry.chip : entry.brief}</span>
        </ToneBadge>
      ))
    )
  const compactAt = (shown: StatusLevel) => shown === 'icon' || chips.length === 0
  const triggerClass = (shown: StatusLevel) =>
    cn('shrink-0 gap-1 px-1', compactAt(shown) && !percent && 'w-8 justify-center px-0 sm:w-7')
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={<Button variant="ghost" size="sm" className={triggerClass(level)} />}
          aria-label={copy.status(summary, percent ? parens(percent) : '')}
          title={summary}
          data-testid="status-indicator"
          data-status={overall}
          data-level={level}
        >
          {content(level, true)}
        </PopoverTrigger>
        <PopoverPopup
          ref={popup}
          initialFocus={popup}
          align="start"
          className="w-80 max-w-[calc(100vw-1rem)]"
          data-testid="status-popover"
        >
          <ul className={cn('flex flex-col gap-3', WRAP_AT_PUNCTUATION)}>
            {entries.map((entry, index) => (
              <li key={entry.id} className="flex flex-col gap-1.5" data-testid={`status-${entry.id}`}>
                {index > 0 ? <Separator className="mb-1.5" /> : null}
                <div className="flex items-center gap-2 text-xs">
                  <span className={cn('flex shrink-0 [&_svg]:size-3.5', TONE_TEXT[entry.tone])}>
                    <EntryIcon entry={entry} />
                  </span>
                  <span className="font-medium text-foreground">{entry.name}</span>
                  <span className={cn('ml-auto tabular-nums', TONE_TEXT[entry.tone])}>{entry.label}</span>
                </div>
                {entry.detail ? (
                  <p className="max-h-40 overflow-auto text-xs text-muted-foreground leading-relaxed whitespace-pre-line break-words">
                    {entry.detail}
                  </p>
                ) : null}
                {entry.id === 'typecheck' && typecheck ? <TypecheckDetails status={typecheck} /> : null}
              </li>
            ))}
          </ul>
        </PopoverPopup>
      </Popover>
      <div
        aria-hidden
        inert
        className="pointer-events-none invisible absolute top-0 left-0 flex w-max flex-col items-start"
      >
        {MEASURED_LEVELS.map((shown) => (
          <Button
            key={shown}
            variant="ghost"
            size="sm"
            className={triggerClass(shown)}
            tabIndex={-1}
            data-fit={`status-${shown}`}
          >
            {content(shown, false)}
          </Button>
        ))}
      </div>
    </>
  )
}
