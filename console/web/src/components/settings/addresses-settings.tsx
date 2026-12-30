import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { QrCode } from 'lucide-react'
import { useState } from 'react'
import { api } from '@/lib/api'
import { ADDRESS_LABELS, addressQrDataUrl, STATE_LABELS } from '@/lib/pairing'
import { useReachability } from '@/lib/reachability'
import type { ConsoleAddress, ConsoleAddressState, Reachability, SettingsSnapshot } from '../../../../shared/api'
import { CONSOLE_SETTINGS } from '../../../../shared/api'
import { addressesSettingsCopy } from '../../copy/components/settings/addresses-settings'
import { useCopy } from '../../lib/language'
import { CopyButton } from './copy-button'
import { LoadFailure } from './load-failure'
import { SettingFieldRow } from './setting-field'
import { SettingsSection } from './settings-layout'

const STATE_BADGES: Record<ConsoleAddressState, 'success' | 'secondary' | 'info' | 'warning'> = {
  ok: 'success',
  off: 'secondary',
  busy: 'info',
  problem: 'warning',
}

const GROUPS: { id: string; setting?: string; kinds: ConsoleAddress['kind'][] }[] = [
  { id: 'tailscale', setting: CONSOLE_SETTINGS.tailnet, kinds: ['tailnet'] },
  { id: 'lan', setting: CONSOLE_SETTINGS.lanDirect, kinds: ['lan', 'tailnet-direct'] },
  { id: 'local', kinds: ['local'] },
]

function AddressLine({ entry, problem }: { entry: ConsoleAddress; problem: string | null }) {
  const copy = useCopy(addressesSettingsCopy)
  const [showQr, setShowQr] = useState(false)
  const { kind, state, url } = entry
  const label = localized(ADDRESS_LABELS[kind])
  const canShowQr = url !== null && state === 'ok' && kind !== 'local'
  return (
    <li data-address={kind} data-address-state={state}>
      <div className="flex min-h-8 items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 @max-lg:py-1">
          <span className="shrink-0 text-muted-foreground text-xs @lg:w-24">{label}</span>
          <Badge variant={STATE_BADGES[state]} className="@lg:order-last" data-address-badge>
            {localized(STATE_LABELS[state])}
          </Badge>
          {url ? <span className="break-all font-mono text-foreground text-xs @max-lg:w-full">{url}</span> : null}
        </div>
        {canShowQr ? (
          <IconAction
            label={copy.qr(label)}
            hint={copy.showQr}
            aria-expanded={showQr}
            onClick={() => setShowQr((shown) => !shown)}
            data-address-qr-toggle
          >
            <QrCode aria-hidden="true" />
          </IconAction>
        ) : null}
        {url ? <CopyButton text={url} label={copy.copyAddress(label)} compact /> : null}
      </div>
      {problem ? (
        <p
          className={`max-w-2xl wrap-anywhere pb-1.5 text-xs ${state === 'problem' ? 'text-warning-foreground' : 'text-muted-foreground'}`}
          data-address-problem
        >
          <ErrorText text={problem} />
        </p>
      ) : null}
      {showQr && canShowQr ? (
        <img
          className="my-2 size-44 rounded-lg border bg-white p-2"
          src={addressQrDataUrl(url)}
          alt={copy.qr(label)}
          data-address-qr
        />
      ) : null}
    </li>
  )
}

function AddressLines({ entries, switched }: { entries: ConsoleAddress[]; switched: boolean }) {
  const problems = entries.map((entry) => (switched && entry.state === 'off' ? null : entry.problem))
  return (
    <ul className={switched ? '@container -mt-2 px-4 pb-2' : '@container px-4 py-2'}>
      {entries.map((entry, index) => (
        <AddressLine
          key={`${entry.kind}:${entry.url ?? ''}`}
          entry={entry}
          problem={problems[index] === problems[index + 1] ? null : (problems[index] ?? null)}
        />
      ))}
    </ul>
  )
}

function HttpsPort({
  info,
  state,
  reload,
}: {
  info: NonNullable<Reachability['https']>
  state?: ConsoleAddressState
  reload: () => void
}) {
  const copy = useCopy(addressesSettingsCopy)
  const [draft, setDraft] = useState(String(info.port))
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<{ error?: string; suggestion?: number } | null>(null)
  const suggestion = failure ? failure.suggestion : info.suggestion
  const disabled = saving || info.locked || state === 'busy'
  const changed = draft !== String(info.port)
  const valid = /^[1-9]\d{0,4}$/.test(draft) && Number(draft) <= 65535
  async function apply(port: number) {
    if (disabled) return
    setSaving(true)
    setFailure(null)
    try {
      const result = await api<{ error?: string; suggestion?: number }>('/api/reachability/https', {
        method: 'PUT',
        body: { port, expected: info.port },
      })
      if (result.error) setFailure(result)
      else setDraft(String(port))
    } catch (error) {
      setFailure({ error: (error as Error).message })
    } finally {
      setSaving(false)
      reload()
    }
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-4 pb-3 text-xs"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid && (changed || state === 'problem')) void apply(Number(draft))
      }}
    >
      <label htmlFor="https-port" className="text-muted-foreground @lg:w-24">
        {copy.port}
      </label>
      <Input
        id="https-port"
        className="w-22"
        size="sm"
        inputMode="numeric"
        autoComplete="off"
        value={draft}
        disabled={disabled}
        aria-invalid={!valid}
        onChange={(event) => {
          setDraft(event.target.value)
          setFailure(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setDraft(String(info.port))
            setFailure(null)
          }
        }}
      />
      <Button
        size="sm"
        variant="outline"
        type="submit"
        disabled={disabled || !valid || (!changed && state !== 'problem')}
      >
        {!changed && state === 'problem' ? copy.retry : copy.apply}
      </Button>
      {info.port !== 443 ? (
        <Button size="sm" type="button" variant="ghost" disabled={disabled} onClick={() => void apply(443)}>
          {copy.reset}
        </Button>
      ) : null}
      {suggestion ? (
        <Button size="sm" type="button" disabled={disabled} onClick={() => void apply(suggestion)}>
          {copy.use(suggestion)}
        </Button>
      ) : null}
      {!valid ? (
        <p role="alert" className="w-full text-destructive">
          {copy.invalid}
        </p>
      ) : failure?.error ? (
        <p role="alert" className="w-full wrap-anywhere text-destructive">
          {failure.error} {copy.current(info.port)}
        </p>
      ) : null}
      {info.warning ? (
        <p role="status" className="w-full text-warning-foreground">
          {info.warning}
        </p>
      ) : null}
    </form>
  )
}

export function AddressesSettings({ snapshot }: { snapshot: SettingsSnapshot | null }) {
  const copy = useCopy(addressesSettingsCopy)
  const { found, error, reload } = useReachability()
  return (
    <SettingsSection
      title={copy.title}
      headerAction={
        found?.tailnet ? (
          <span className="truncate text-muted-foreground text-xs" data-tailnet-identity>
            {copy.identity(found.tailnet.tailnet, found.tailnet.machine)}
          </span>
        ) : null
      }
    >
      {error ? <LoadFailure error={error} onRetry={reload} /> : null}
      {!found && !error ? (
        <p className="flex items-center gap-2 px-4 py-4 text-muted-foreground text-xs" data-addresses-loading>
          <Spinner aria-hidden="true" className="size-3.5" />
          {copy.loading}
        </p>
      ) : null}
      {GROUPS.map(({ id, setting: key, kinds }) => {
        const setting = snapshot?.settings.find((item) => item.key === key)
        const entries = found?.addresses.filter((entry) => kinds.includes(entry.kind)) ?? []
        if (!setting && !entries.length) return null
        return (
          <div key={id} data-address-group={id}>
            {setting ? <SettingFieldRow setting={setting} /> : null}
            {entries.length ? <AddressLines entries={entries} switched={setting !== undefined} /> : null}
            {id === 'tailscale' && found?.https ? (
              <HttpsPort key={found.https.port} info={found.https} state={entries[0]?.state} reload={reload} />
            ) : null}
          </div>
        )
      })}
    </SettingsSection>
  )
}
