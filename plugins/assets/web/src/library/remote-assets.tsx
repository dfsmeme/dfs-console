import { remoteMachineFingerprint, remoteMachineLabel } from '@dfs/contracts'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowLeft, FileQuestion, Monitor, Music, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { KindBadge } from '@/components/kind-badge'
import { fetchRemoteAssets, remotePreviewUrl, remoteThumbUrl, requestRemotePreview } from '@/lib/api'
import { formatBytes, formatDate, formatDuration, formatResolution } from '@/lib/format'
import { composeInHost, useHostVisible, useShownInHost } from '@/lib/host'
import type { AssetKind, RemoteAssetItem, RemoteMachineAssets, RemotePreviewStatus } from '../../../shared/api'
import { prepareCopy } from '../copy/library/offline'
import { remoteAssetsCopy } from '../copy/library/remote-assets'
import { MediaPlayer } from './media-player'
import { NO_REMOTE, notePreview, type RemoteListed, refusedPreview } from './remote-open'

export const ALL_MACHINES = 'all'
export const THIS_MACHINE = 'this'

const REFRESH_MS = 60_000
const SEARCH_WAIT_MS = 250

export interface RemoteWho {
  machine: string
  name: string
  fingerprint: string | null
  label: string
}

export function remoteWho(entry: RemoteMachineAssets, all: readonly RemoteMachineAssets[]): RemoteWho {
  return {
    machine: entry.machine,
    name: entry.name,
    fingerprint: remoteMachineFingerprint(entry, all),
    label: remoteMachineLabel(entry, all),
  }
}

export function assetWho(asset: RemoteAssetItem, all: readonly RemoteMachineAssets[]): RemoteWho {
  const entry = all.find((machine) => machine.machine === asset.machine)
  if (entry) return remoteWho(entry, all)
  return { machine: asset.machine, name: asset.machineName, fingerprint: null, label: asset.machineName }
}

function Fingerprint({ value }: { value: string }) {
  return (
    <span className="shrink-0 font-mono text-muted-foreground text-xs" data-remote-fingerprint>
      {value}
    </span>
  )
}

function MachineName({ who, className }: { who: RemoteWho; className?: string }) {
  return (
    <>
      <span className={cn('min-w-0 truncate', className)} title={who.label}>
        {who.name}
      </span>
      {who.fingerprint ? <Fingerprint value={who.fingerprint} /> : null}
    </>
  )
}

export function useRemoteAssets(
  query: string,
  kind: AssetKind | null,
  enabled: boolean,
  project: string | null,
  revision: number,
): RemoteListed {
  const [listed, setListed] = useState(NO_REMOTE)
  const [tick, setTick] = useState(0)
  const visible = useHostVisible() && enabled
  const shown = useShownInHost()
  const asked = useRef(false)
  useEffect(() => {
    if (shown) return
    asked.current = false
    setListed((current) => ({ ...current, confirmed: false }))
  }, [shown])
  useEffect(() => {
    if (!visible) return
    const timer = setInterval(() => setTick((value) => value + 1), REFRESH_MS)
    return () => clearInterval(timer)
  }, [visible])
  useEffect(() => {
    void tick
    void revision
    if (!visible) return
    const controller = new AbortController()
    const wait = setTimeout(
      () => {
        asked.current = true
        fetchRemoteAssets({ q: query, kind, project }, controller.signal)
          .then((reply) => setListed({ machines: reply.machines, query, kind, confirmed: true }))
          .catch(() => {})
      },
      asked.current ? SEARCH_WAIT_MS : 0,
    )
    return () => {
      clearTimeout(wait)
      controller.abort()
    }
  }, [query, kind, tick, visible, project, revision])
  return enabled ? listed : NO_REMOTE
}

export function MachineFilter({
  machines,
  value,
  stacked,
  onChange,
}: {
  machines: readonly RemoteMachineAssets[]
  value: string
  stacked: boolean
  onChange: (next: string) => void
}) {
  const copy = useCopy(remoteAssetsCopy)
  if (!machines.length) return null
  const selected = machines.find((entry) => entry.machine === value)
  return (
    <div
      className={cn('flex min-w-0 items-center gap-2', stacked ? 'basis-full' : 'max-w-56 shrink-0')}
      data-machine-filter
    >
      <Monitor className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <Select
        value={value}
        onValueChange={(next) => {
          if (next) onChange(next)
        }}
      >
        <SelectTrigger size="sm" className="min-w-0 max-w-md" aria-label={copy.byMachine}>
          <SelectValue className="flex items-center gap-2">
            {selected ? (
              <MachineName who={remoteWho(selected, machines)} />
            ) : value === THIS_MACHINE ? (
              copy.thisMachine
            ) : (
              copy.allMachines
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false} className="w-(--anchor-width)">
          <SelectItem value={ALL_MACHINES}>{copy.allMachines}</SelectItem>
          <SelectItem value={THIS_MACHINE}>{copy.thisMachine}</SelectItem>
          {machines.map((machine) => {
            const who = remoteWho(machine, machines)
            return (
              <SelectItem
                key={machine.machine}
                value={machine.machine}
                aria-label={who.label}
                data-machine-option={machine.machine}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <MachineName who={who} />
                </span>
              </SelectItem>
            )
          })}
        </SelectPopup>
      </Select>
    </div>
  )
}

function RemoteThumb({ asset }: { asset: RemoteAssetItem }) {
  const [failed, setFailed] = useState(false)
  if (failed || !asset.thumbnail)
    return (
      <div className="flex aspect-video items-center justify-center rounded-md bg-muted text-muted-foreground">
        {asset.kind === 'audio' ? (
          <Music className="size-5 text-kind-audio" aria-hidden />
        ) : (
          <FileQuestion className="size-5" aria-hidden />
        )}
      </div>
    )
  return (
    <img
      src={remoteThumbUrl(asset.machine, asset.id)}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className="aspect-video w-full rounded-md bg-muted object-cover"
    />
  )
}

function useHandOff(asset: RemoteAssetItem, who: RemoteWho) {
  const copy = useCopy(remoteAssetsCopy)
  return () =>
    composeInHost({
      title: copy.handOffTitle(asset.name, who.label),
      text: copy.handOffText(asset.name, who.label, asset.ref, asset.hash),
    }).catch((caught: Error) =>
      toastManager.add({ type: 'error', title: copy.handOffFailed, description: caught.message }),
    )
}

function RemoteCard({
  asset,
  who,
  online,
  canHandOff,
  selected,
  onOpen,
}: {
  asset: RemoteAssetItem
  who: RemoteWho
  online: boolean
  canHandOff: boolean
  selected: boolean
  onOpen: (asset: RemoteAssetItem) => void
}) {
  const copy = useCopy(remoteAssetsCopy)
  const handOff = useHandOff(asset, who)
  const offline = useCopy(prepareCopy)
  return (
    <li
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-2',
        !online && 'opacity-70',
        selected && 'ring-2 ring-ring',
      )}
      data-remote-asset={asset.ref}
      data-selected={selected || undefined}
    >
      <button
        type="button"
        className="flex min-w-0 flex-col gap-2 rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={who.fingerprint ? copy.openOn(asset.name, who.label) : copy.open(asset.name)}
        aria-pressed={selected}
        onClick={() => onOpen(asset)}
        data-remote-open
      >
        <RemoteThumb asset={asset} />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate font-medium text-sm" title={asset.name}>
            {asset.name}
          </span>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
            <KindBadge kind={asset.kind} />
            {!online || asset.missing ? (
              <span>
                {asset.localId
                  ? offline.ready
                  : asset.missing
                    ? offline.missing
                    : asset.previewCached
                      ? offline.preview
                      : asset.thumbCached
                        ? offline.thumbnail
                        : offline.info}
              </span>
            ) : null}
            <Badge variant="secondary" className="min-w-0 max-w-full font-normal" data-remote-machine title={who.label}>
              <span className="min-w-0 truncate">{copy.onMachine(who.name)}</span>
            </Badge>
            {who.fingerprint ? <Fingerprint value={who.fingerprint} /> : null}
            {asset.duration !== null ? <span className="tabular-nums">{formatDuration(asset.duration)}</span> : null}
          </div>
        </div>
      </button>
      {canHandOff && online ? (
        <Button size="xs" variant="outline" onClick={handOff} data-remote-hand-off>
          {copy.handOff}
        </Button>
      ) : null}
    </li>
  )
}

const PREVIEW_POLL_MS = 3000

function isPlayable(asset: RemoteAssetItem) {
  return asset.mimeType.startsWith('video/') || asset.mimeType.startsWith('audio/')
}

function useRemotePreview(asset: RemoteAssetItem) {
  const [status, setStatus] = useState<RemotePreviewStatus | null>(null)
  const playable = isPlayable(asset)
  useEffect(() => {
    const refused = refusedPreview(asset.ref)
    setStatus(refused)
    if (!playable || refused) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = () =>
      requestRemotePreview(asset.machine, asset.id, asset.duration)
        .then((next) => {
          if (stopped) return
          notePreview(asset.ref, next)
          setStatus(next)
          if (next.state === 'making') timer = setTimeout(ask, PREVIEW_POLL_MS)
        })
        .catch((caught: Error) => {
          if (!stopped) setStatus({ state: 'failed', reason: caught.message })
        })
    ask()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [asset.ref, asset.machine, asset.id, asset.duration, playable])
  return playable ? status : null
}

function PreviewNotice({ children, busy = false }: { children: string; busy?: boolean }) {
  return (
    <p className="flex items-center gap-2 text-muted-foreground text-xs" data-remote-preview-note>
      {busy ? <Spinner className="size-3.5" /> : null}
      {children}
    </p>
  )
}

function RemotePreview({ asset, who, online }: { asset: RemoteAssetItem; who: RemoteWho; online: boolean }) {
  const copy = useCopy(remoteAssetsCopy)
  const status = useRemotePreview(asset)
  const still = (
    <div className="overflow-hidden rounded-xl border bg-muted" data-remote-preview="still">
      <RemoteThumb asset={asset} />
    </div>
  )
  if (!isPlayable(asset)) return still
  if (status?.state === 'ready') {
    return (
      <div className="flex flex-col gap-2">
        <MediaPlayer
          key={asset.ref}
          kind={status.media}
          src={remotePreviewUrl(asset.machine, asset.id)}
          title={asset.name}
          source="preview"
          poster={status.media === 'video' && asset.thumbnail ? remoteThumbUrl(asset.machine, asset.id) : undefined}
          aspect={asset.width && asset.height ? asset.width / asset.height : null}
          knownDuration={status.seconds}
          peaks={null}
          originalWidth={asset.width}
        />
        <PreviewNotice>
          {status.cut && status.seconds !== null
            ? copy.previewCut(formatDuration(status.seconds) ?? '')
            : copy.previewNote}
        </PreviewNotice>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2" data-remote-preview-state={status?.state ?? 'loading'}>
      {still}
      {status?.state === 'failed' ? (
        <PreviewNotice>{online ? status.reason : copy.offlineNoPreview}</PreviewNotice>
      ) : (
        <PreviewNotice busy>{copy.making(who.label)}</PreviewNotice>
      )}
    </div>
  )
}

export function RemoteAssetSide({
  asset,
  who,
  online,
  compact,
  canHandOff,
  onClose,
}: {
  asset: RemoteAssetItem
  who: RemoteWho
  online: boolean
  compact: boolean
  canHandOff: boolean
  onClose: () => void
}) {
  const copy = useCopy(remoteAssetsCopy)
  const handOff = useHandOff(asset, who)
  const facts: [string, string][] = [
    [copy.duration, formatDuration(asset.duration) ?? ''],
    [copy.resolution, formatResolution(asset.width, asset.height) ?? ''],
    [copy.size, formatBytes(asset.size)],
    [copy.added, formatDate(asset.uploadedAt)],
  ]
  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4" data-detail-bar>
        <IconAction label={compact ? copy.backToList : copy.close} className="-ms-1.5" onClick={onClose}>
          {compact ? <ArrowLeft /> : <X />}
        </IconAction>
        <h2 className="min-w-0 flex-1 truncate font-medium text-sm leading-5" title={asset.name}>
          {asset.name}
        </h2>
        <KindBadge kind={asset.kind} />
      </div>
      <div
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4"
        data-remote-detail={asset.ref}
        data-remote-detail-machine={who.machine}
      >
        <RemotePreview asset={asset} who={who} online={online} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <div className="contents">
            <dt className="text-muted-foreground">{copy.machine}</dt>
            <dd className="flex min-w-0 flex-wrap items-center gap-x-2" data-remote-detail-who>
              <MachineName who={who} />
            </dd>
          </div>
          {facts
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 truncate tabular-nums">{value}</dd>
              </div>
            ))}
        </dl>
        {canHandOff && online ? (
          <Button variant="outline" onClick={handOff} className="self-start" data-remote-hand-off>
            {copy.handOff}
          </Button>
        ) : null}
      </div>
    </>
  )
}

export function RemoteAssetGroups({
  machines,
  only,
  canHandOff,
  selected,
  onOpen,
}: {
  machines: readonly RemoteMachineAssets[]
  only: string | null
  canHandOff: boolean
  selected: string | null
  onOpen: (asset: RemoteAssetItem) => void
}) {
  const copy = useCopy(remoteAssetsCopy)
  const shown = machines.filter((machine) => only === null || machine.machine === only)
  if (!shown.length) return null
  return (
    <div className="flex flex-col gap-4 px-4 pt-3 pb-4" data-remote-assets>
      {shown.map((machine) => {
        const who = remoteWho(machine, machines)
        return (
          <section
            key={machine.machine}
            className="flex flex-col gap-2 border-t pt-3 first:border-0 first:pt-0"
            aria-label={who.label}
            data-remote-group={machine.machine}
          >
            <header className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="flex min-w-0 max-w-full items-center gap-2">
                <Monitor className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <MachineName who={who} className="font-medium" />
              </span>
              <span className="flex items-center gap-2">
                <Badge
                  variant={machine.online ? 'success' : 'warning'}
                  className="font-normal"
                  data-remote-status={machine.online ? 'online' : 'offline'}
                >
                  {machine.online ? copy.online : copy.offline}
                </Badge>
                <span className="text-muted-foreground text-xs tabular-nums">{copy.count(machine.total)}</span>
              </span>
              {!machine.online ? (
                <span className="text-muted-foreground text-xs">
                  {machine.seenAt ? copy.lastSeen(formatDate(machine.seenAt)) : copy.neverSeen}
                </span>
              ) : null}
            </header>
            {machine.assets.length ? (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-3">
                {machine.assets.map((asset) => (
                  <RemoteCard
                    key={asset.ref}
                    asset={asset}
                    who={who}
                    online={machine.online}
                    canHandOff={canHandOff}
                    selected={selected === asset.ref}
                    onOpen={onOpen}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-xs">{copy.noneHere}</p>
            )}
          </section>
        )
      })}
    </div>
  )
}
