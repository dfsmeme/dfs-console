import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useState } from 'react'
import { api } from '@/lib/api'
import type { DeviceList } from '@/lib/devices'
import { formatDate, formatRelative } from '@/lib/format'
import { useArmedConfirm } from '@/lib/use-armed-confirm'
import type { DeviceSummary, SettingsSnapshot } from '../../../../shared/api'
import { devicesSettingsCopy } from '../../copy/components/settings/devices-settings'
import { useCopy } from '../../lib/language'
import { AddressesSettings } from './addresses-settings'
import { PairDeviceDialog } from './pair-device-dialog'
import { SettingsSection } from './settings-layout'

function RevokeButton({ device, onRevoked }: { device: DeviceSummary; onRevoked: () => void }) {
  const copy = useCopy(devicesSettingsCopy)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = useArmedConfirm<HTMLButtonElement>(busy)

  const revoke = () => {
    setBusy(true)
    api(`/api/devices/${device.id}/revoke`, { method: 'POST' })
      .then(() => (device.current ? location.reload() : onRevoked()))
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {confirm.armed ? (
        <Button ref={confirm.ref} variant="destructive" disabled={busy} onClick={revoke} className="tabular-nums">
          {busy ? copy.revoking : confirm.label(device.current ? copy.confirmRevokeSelf : copy.confirmRevoke)}
        </Button>
      ) : (
        <Button variant="outline" onClick={confirm.arm}>
          {copy.revoke}
        </Button>
      )}
      {error ? (
        <span className="text-destructive-foreground text-xs">
          <ErrorText text={error} />
        </span>
      ) : null}
    </div>
  )
}

function DeviceRow({ device, onRevoked }: { device: DeviceSummary; onRevoked: () => void }) {
  const copy = useCopy(devicesSettingsCopy)

  return (
    <div className="px-4 py-4" data-device={device.id}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-5 items-center gap-1.5">
            <h3 className="truncate font-medium text-foreground text-sm">{device.name}</h3>
            {device.current ? (
              <Badge variant="info" className="shrink-0">
                {copy.thisDevice}
              </Badge>
            ) : null}
          </div>
          <p className="text-muted-foreground text-xs">
            {copy.pairedOn} {formatDate(device.pairedAt)} {copy.lastUsed} {formatRelative(device.lastUsedAt)}
          </p>
        </div>
        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto sm:justify-end">
          <RevokeButton device={device} onRevoked={onRevoked} />
        </div>
      </div>
    </div>
  )
}

export function DevicesSettingsPanel({ list, snapshot }: { list: DeviceList; snapshot: SettingsSnapshot | null }) {
  const copy = useCopy(devicesSettingsCopy)

  const { devices, error, refresh } = list

  return (
    <>
      <AddressesSettings snapshot={snapshot} />
      <SettingsSection title={copy.paired} headerAction={<PairDeviceDialog onPaired={refresh} />} data-paired-devices>
        {error ? (
          <p className="px-4 py-4 text-destructive-foreground text-xs">
            <ErrorText text={error} />
          </p>
        ) : null}
        {devices === null && !error ? (
          <p className="flex items-center gap-2 px-4 py-4 text-muted-foreground text-xs">
            <Spinner aria-hidden="true" className="size-3.5" />
            {copy.loading}
          </p>
        ) : null}
        {devices?.map((device) => (
          <DeviceRow key={device.id} device={device} onRevoked={refresh} />
        ))}
      </SettingsSection>
    </>
  )
}
