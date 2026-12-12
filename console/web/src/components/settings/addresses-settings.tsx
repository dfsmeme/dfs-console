import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import { QrCode } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { ADDRESS_LABELS, AUDIENCE_LABELS, addressQrDataUrl, STATE_LABELS } from '@/lib/pairing'
import { useReachability } from '@/lib/reachability'
import type { ConsoleAddress, ConsoleAddressState, SettingInfo, SettingsSnapshot } from '../../../../shared/api'
import { CONSOLE_SETTINGS } from '../../../../shared/api'
import { addressesSettingsCopy } from '../../copy/components/settings/addresses-settings'
import { useCopy } from '../../lib/language'
import { CopyButton } from './copy-button'
import { SettingFieldRow } from './setting-field'
import { SettingsRow, SettingsSection } from './settings-layout'

const STATE_BADGES: Record<ConsoleAddressState, 'success' | 'secondary' | 'info' | 'warning'> = {
  ok: 'success',
  off: 'secondary',
  busy: 'info',
  problem: 'warning',
}

const SWITCH_IN_GROUP = new Set<ConsoleAddress['kind']>(['tailnet', 'lan'])

function AddressRow({ entry }: { entry: ConsoleAddress }) {
  const copy = useCopy(addressesSettingsCopy)

  const [showQr, setShowQr] = useState(false)
  const label = localized(ADDRESS_LABELS[entry.kind])
  const canShowQr = entry.url !== null && entry.state === 'ok' && entry.kind !== 'local'
  const problem = entry.state === 'off' && SWITCH_IN_GROUP.has(entry.kind) ? null : entry.problem
  return (
    <SettingsRow
      data-address={entry.kind}
      data-address-state={entry.state}
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className={cn('break-all', entry.url && 'font-mono text-xs sm:text-sm')}>{entry.url ?? label}</span>
          <Badge variant={STATE_BADGES[entry.state]} data-address-badge>
            {localized(STATE_LABELS[entry.state])}
          </Badge>
        </span>
      }
      description={localized(AUDIENCE_LABELS[entry.audience])}
      status={
        problem ? (
          <p className={entry.state === 'problem' ? 'text-warning-foreground' : undefined} data-address-problem>
            <ErrorText text={problem} />
          </p>
        ) : null
      }
      control={
        entry.url ? (
          <>
            {canShowQr ? (
              <Button
                variant="outline"
                size="sm"
                aria-pressed={showQr}
                aria-label={copy.qr(label)}
                onClick={() => setShowQr((shown) => !shown)}
                data-address-qr-toggle
              >
                <QrCode aria-hidden="true" />
                {copy.showQr}
              </Button>
            ) : null}
            <CopyButton text={entry.url} label={copy.copyAddress(label)} />
          </>
        ) : null
      }
    >
      {showQr && canShowQr && entry.url ? (
        <img
          className="mt-3 size-44 rounded-lg border bg-white p-2"
          src={addressQrDataUrl(entry.url)}
          alt={copy.qr(label)}
          data-address-qr
        />
      ) : null}
    </SettingsRow>
  )
}

function Group({
  title,
  headerAction,
  setting,
  entries,
  ...props
}: {
  title: string
  headerAction?: ReactNode
  setting?: SettingInfo
  entries: ConsoleAddress[]
  [data: `data-${string}`]: string
}) {
  if (!setting && !entries.length) return null
  return (
    <SettingsSection title={title} headerAction={headerAction} {...props}>
      {setting ? <SettingFieldRow setting={setting} /> : null}
      {entries.map((entry) => (
        <AddressRow key={`${entry.kind}:${entry.url ?? ''}`} entry={entry} />
      ))}
    </SettingsSection>
  )
}

export function AddressesSettings({ snapshot }: { snapshot: SettingsSnapshot | null }) {
  const copy = useCopy(addressesSettingsCopy)

  const { found, error } = useReachability()
  const find = (key: string) => snapshot?.settings.find((setting) => setting.key === key)
  if (!found) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground text-xs" data-addresses-loading>
        {error ? (
          <span className="text-destructive-foreground">
            <ErrorText text={error} />
          </span>
        ) : (
          <>
            <Spinner aria-hidden="true" className="size-3.5" />
            {copy.loading}
          </>
        )}
      </p>
    )
  }
  const of = (...kinds: ConsoleAddress['kind'][]) => found.addresses.filter((entry) => kinds.includes(entry.kind))
  return (
    <>
      <Group title={copy.local} entries={of('local')} data-address-group="local" />
      <Group
        title={copy.tailscale}
        headerAction={
          found.tailnet ? (
            <span className="truncate text-muted-foreground text-xs" data-tailnet-identity>
              {copy.identity(found.tailnet.tailnet, found.tailnet.machine)}
            </span>
          ) : null
        }
        setting={find(CONSOLE_SETTINGS.tailnet)}
        entries={of('tailnet', 'tailnet-direct')}
        data-address-group="tailscale"
      />
      <Group title={copy.lan} setting={find(CONSOLE_SETTINGS.lanDirect)} entries={of('lan')} data-address-group="lan" />
    </>
  )
}
