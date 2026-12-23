import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { QrCode } from 'lucide-react'
import { useState } from 'react'
import { ADDRESS_LABELS, addressQrDataUrl, STATE_LABELS } from '@/lib/pairing'
import { useReachability } from '@/lib/reachability'
import type { ConsoleAddress, ConsoleAddressState, SettingsSnapshot } from '../../../../shared/api'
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
          </div>
        )
      })}
    </SettingsSection>
  )
}
