import { useCallback, useEffect, useState } from 'react'
import type { DeviceSummary } from '../../../shared/api'
import { api } from './api'

export interface DeviceList {
  devices: DeviceSummary[] | null
  error: string | null
  refresh: () => void
}

export function useDevices(): DeviceList {
  const [devices, setDevices] = useState<DeviceSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refresh = useCallback(() => {
    api<DeviceSummary[]>('/api/devices')
      .then((list) => {
        setDevices(list)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(refresh, [refresh])
  return { devices, error, refresh }
}
