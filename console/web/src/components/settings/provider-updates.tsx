import { ambientLanguage, copyOf, formatList } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@dfs/ui/components/ui/alert-dialog'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Popover, PopoverDescription, PopoverPopup, PopoverTitle, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowUpCircleIcon, CheckIcon, CopyIcon, DownloadIcon, RefreshCwIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { formatRelative } from '@/lib/format'
import { refreshProviders, updateProvider, useProviders } from '@/lib/providers'
import { focusSoon } from '@/lib/refocus'
import type { ProviderStatus } from '../../../../shared/api'
import { providerSettingsCopy } from '../../copy/components/settings/provider-settings'
import { useCopy } from '../../lib/language'
import { lastCheckedAt, providerVersionLabel } from './provider-status'
import { SoftButton } from './soft-button'

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

function CopyCommand({ command }: { command: string }) {
  const copy = useCopy(providerSettingsCopy)

  const [copied, setCopied] = useState(false)
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-lg border bg-muted/40 py-0.5 pr-0.5 pl-2">
      <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground" title={command}>
        {command}
      </code>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className="shrink-0 text-muted-foreground"
        onClick={() => {
          void navigator.clipboard?.writeText(command).then(
            () => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            },
            () => {},
          )
        }}
        aria-label={copy.copyUpdateCommand}
        title={copied ? copy.copied : copy.copyCommand}
      >
        {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
      </Button>
    </div>
  )
}

export function VersionAdvisory({ status }: { status: ProviderStatus }) {
  const copy = useCopy(providerSettingsCopy)

  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const popup = useRef<HTMLDivElement>(null)
  const advisory = status.advisory
  const update = status.update
  const updating = starting || update?.status === 'running'
  const behind = advisory?.status === 'behind'
  const failed = !updating && (update?.status === 'failed' || update?.status === 'unchanged')
  if (!status.enabled || (!behind && !updating && !failed)) return null
  const title = updating ? copy.updating : failed ? copy.updateFailed : copy.newVersion
  const run = async () => {
    setStarting(true)
    setError(null)
    try {
      const result = await updateProvider(status.id)
      if (!result.ok) setError(result.error)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setStarting(false)
    }
  }
  const canRun = Boolean(advisory?.canUpdate && behind)
  const problem = error ?? (failed ? (update?.message ?? null) : null)
  const progress = updating ? (update?.status === 'running' ? update.message : copy.starting) : null
  const latest = providerVersionLabel(advisory?.latestVersion)
  const label = updating || failed ? title : copy.newVersionOf(latest ? ` ${latest}` : '')
  const action = updating ? null : failed ? copy.seeWhy : canRun ? copy.updateNow : copy.howToUpdate
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Badge
            variant={failed ? 'warning' : 'info'}
            className="px-1.5 hover:opacity-90"
            render={<button type="button" data-version-advisory />}
          />
        }
      >
        {updating ? <Spinner aria-hidden="true" /> : <ArrowUpCircleIcon aria-hidden="true" />}
        <span>{label}</span>
        {action ? <span className="font-normal opacity-80 max-sm:hidden">· {action}</span> : null}
      </PopoverTrigger>
      <PopoverPopup ref={popup} initialFocus={popup} side="bottom" align="end" className="w-80" aria-label={title}>
        <div className="grid min-w-0 gap-3">
          <div className="grid gap-1">
            <PopoverTitle className="text-sm leading-tight">{title}</PopoverTitle>
            <PopoverDescription className="text-xs leading-snug">
              {advisory?.message ??
                (advisory?.latestVersion
                  ? copy.latestAndCurrent(
                      providerVersionLabel(advisory.latestVersion),
                      providerVersionLabel(status.version),
                    )
                  : copy.currentVersion(providerVersionLabel(status.version) ?? copy.unknown))}
            </PopoverDescription>
            {advisory ? (
              <p className="break-keep wrap-break-word text-muted-foreground text-xs">
                {copy.installMethod}
                {advisory.method}
              </p>
            ) : null}
          </div>
          {canRun ? (
            <SoftButton
              type="button"
              size="sm"
              variant="outline"
              className="w-full"
              inactive={updating}
              onClick={() => void run()}
            >
              {updating ? <Spinner aria-hidden="true" /> : <DownloadIcon />}
              {updating ? copy.updating : copy.updateNow}
            </SoftButton>
          ) : null}
          {progress || problem ? (
            <p
              aria-live="polite"
              className={cn(
                'text-xs leading-snug [overflow-wrap:anywhere]',
                problem ? 'text-warning-foreground' : 'text-muted-foreground',
              )}
            >
              {progress ?? <ErrorText text={problem ?? ''} />}
            </p>
          ) : null}
          {failed && update?.output ? (
            <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/40 p-2 font-mono text-[10px] text-muted-foreground">
              {update.output}
            </pre>
          ) : null}
          {canRun && advisory?.command ? (
            <div className="flex items-center gap-2 font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
              <span aria-hidden="true" className="h-px flex-1 bg-border" />
              {copy.orRunInTerminal}
              <span aria-hidden="true" className="h-px flex-1 bg-border" />
            </div>
          ) : null}
          {advisory?.command ? <CopyCommand command={advisory.command} /> : null}
        </div>
      </PopoverPopup>
    </Popover>
  )
}

function updateAllLabel(names: readonly string[]) {
  return copyOf(providerSettingsCopy).updateNames(
    ambientLanguage() === 'zh' ? names.join(' \u548c ') : formatList(names),
  )
}

export function UpdateAllButton({ providers }: { providers: ProviderStatus[] }) {
  const copy = useCopy(providerSettingsCopy)

  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const candidates = providers.filter(
    (status) =>
      status.enabled &&
      status.advisory?.status === 'behind' &&
      status.advisory.canUpdate &&
      status.update?.status !== 'running',
  )
  const busy = pending || (!candidates.length && providers.some((status) => status.update?.status === 'running'))
  const shown = busy || candidates.length > 0
  useEffect(() => {
    if (shown) return () => focusSoon(() => document.querySelector<HTMLElement>('[data-recheck]'))
  }, [shown])
  if (!shown) return null
  const label = updateAllLabel(candidates.map((status) => status.name))
  const run = () => {
    setOpen(false)
    setPending(true)
    void Promise.allSettled(candidates.map((status) => updateProvider(status.id))).finally(() => setPending(false))
  }
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<SoftButton variant="outline" size="sm" inactive={busy} data-update-all />}>
        {busy ? <Spinner aria-hidden="true" /> : <DownloadIcon />}
        {busy ? copy.updatingAll : label}
      </AlertDialogTrigger>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">
            {label}
            {copy.questionMark}
          </AlertDialogTitle>
          <AlertDialogDescription>{copy.updateAllNote}</AlertDialogDescription>
          <ul className="m-0 mt-2 grid list-none gap-3 p-0 text-left">
            {candidates.map((status) => (
              <li key={status.id} className="grid min-w-0 gap-1.5">
                <span className="flex items-center gap-1.5 text-sm">
                  <ProviderIcon provider={status.id} className="size-4" />
                  <span className="font-medium text-foreground">{status.name}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {providerVersionLabel(status.version) ?? copy.unknownVersion} →{' '}
                    {providerVersionLabel(status.advisory?.latestVersion) ?? copy.latest}
                  </span>
                </span>
                {status.advisory?.command ? <CopyCommand command={status.advisory.command} /> : null}
              </li>
            ))}
          </ul>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <Button onClick={run} data-update-all-confirm>
            <DownloadIcon />
            {copy.startUpdate}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

export function ProviderRefreshActions({ onRefresh = refreshProviders }: { onRefresh?: () => void }) {
  const copy = useCopy(providerSettingsCopy)
  const { response, refreshing } = useProviders()
  const now = useNow()
  const checked = lastCheckedAt((response?.providers ?? []).filter((provider) => provider.enabled))
  return (
    <>
      <span
        aria-live="polite"
        className="min-w-0 truncate font-normal text-muted-foreground text-xs"
        data-checked-at={checked ?? ''}
      >
        {refreshing ? copy.checking : checked ? copy.checkedAt(formatRelative(checked, now)) : null}
      </span>
      <SoftButton variant="outline" size="sm" inactive={refreshing} onClick={() => onRefresh()} data-recheck>
        <RefreshCwIcon className={cn(refreshing && 'motion-safe:animate-spin')} aria-hidden="true" />
        {copy.recheck}
      </SoftButton>
    </>
  )
}
