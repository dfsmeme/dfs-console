import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useEffect, useRef } from 'react'
import { api } from '@/lib/api'
import type { DeviceList } from '@/lib/devices'
import { useConsoleEvents } from '@/lib/events'
import { formatDate, formatRelative } from '@/lib/format'
import type { DeviceSummary, SettingsSnapshot } from '../../../../shared/api'
import { devicesSettingsCopy } from '../../copy/components/settings/devices-settings'
import { useCopy } from '../../lib/language'
import { AddressesSettings } from './addresses-settings'
import { LoadFailure } from './load-failure'
import { PairDeviceDialog } from './pair-device-dialog'
import { ConfirmButton, useAction } from './peer-settings'
import { SettingsSection } from './settings-layout'

function DeviceRow({ device, onRevoked }: { device: DeviceSummary; onRevoked: () => void }) {
  const copy = useCopy(devicesSettingsCopy)
  const action = useAction()
  return (
    <li className="@container px-4 py-2" data-device={device.id}>
      <div className="flex min-h-8 items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col @lg:flex-row @lg:items-center @lg:gap-3">
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="truncate text-foreground text-sm">{device.name}</span>
            {device.current ? (
              <Badge variant="info" className="shrink-0">
                {copy.thisDevice}
              </Badge>
            ) : null}
          </span>
          <span className="flex shrink-0 flex-wrap gap-x-3 text-muted-foreground text-xs tabular-nums">
            <span>{copy.used(formatRelative(device.lastUsedAt))}</span>
            <span>{copy.pairedAt(formatDate(device.pairedAt))}</span>
          </span>
        </div>
        <ConfirmButton
          label={copy.revoke}
          name={device.name}
          confirmLabel={device.current ? copy.confirmRevokeSelf : copy.confirmRevoke}
          quiet
          busy={action.busy !== null}
          onConfirm={() =>
            action.run('revoke', async () => {
              await api(`/api/devices/${device.id}/revoke`, { method: 'POST' })
              if (device.current) location.reload()
              else onRevoked()
            })
          }
          data-device-revoke=""
        />
      </div>
      {action.error ? (
        <p role="alert" className="pb-1 text-destructive-foreground text-xs">
          <ErrorText text={action.error} />
        </p>
      ) : null}
    </li>
  )
}

export function DevicesSettingsPanel({ list, snapshot }: { list: DeviceList; snapshot: SettingsSnapshot | null }) {
  const copy = useCopy(devicesSettingsCopy)
  const { devices, error, refresh } = list
  const rows = useRef<HTMLUListElement>(null)
  const revoked = useRef<{ id: string; index: number } | null>(null)
  useConsoleEvents(() => {}, refresh)

  useEffect(() => {
    const gone = revoked.current
    if (!gone || !devices || devices.some((device) => device.id === gone.id)) return
    revoked.current = null
    const buttons = rows.current?.querySelectorAll<HTMLElement>('[data-device-revoke]')
    buttons?.[Math.min(gone.index, buttons.length - 1)]?.focus()
  }, [devices])

  return (
    <>
      <AddressesSettings snapshot={snapshot} />
      <SettingsSection title={copy.paired} headerAction={<PairDeviceDialog onPaired={refresh} />} data-paired-devices>
        {error ? <LoadFailure error={error} onRetry={refresh} /> : null}
        {devices === null && !error ? (
          <p className="flex items-center gap-2 px-4 py-4 text-muted-foreground text-xs">
            <Spinner aria-hidden="true" className="size-3.5" />
            {copy.loading}
          </p>
        ) : null}
        {devices?.length ? (
          <ul ref={rows} className="divide-y divide-border/70">
            {devices.map((device, index) => (
              <DeviceRow
                key={device.id}
                device={device}
                onRevoked={() => {
                  revoked.current = { id: device.id, index }
                  refresh()
                }}
              />
            ))}
          </ul>
        ) : null}
      </SettingsSection>
    </>
  )
}
