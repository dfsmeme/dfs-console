import { useSyncExternalStore } from 'react'
import type { DeviceSummary } from '../../../shared/api'
import { api } from './api'

export interface DeviceList {
  devices: DeviceSummary[] | null
  error: string | null
  refresh: () => void
}

let state: Omit<DeviceList, 'refresh'> = { devices: null, error: null }
let latest = 0
let loading = false
const listeners = new Set<() => void>()

function settle(request: number, next: typeof state) {
  if (request !== latest) return
  loading = false
  state = next
  for (const listener of listeners) listener()
}

export function refreshDevices() {
  const request = ++latest
  loading = true
  api<DeviceSummary[]>('/api/devices')
    .then((devices) => settle(request, { devices, error: null }))
    .catch((e: Error) => settle(request, { ...state, error: e.message }))
}

export function subscribeDevices(listener: () => void) {
  listeners.add(listener)
  if (!loading) refreshDevices()
  return () => {
    listeners.delete(listener)
  }
}

export const deviceState = () => state

export function useDevices(): DeviceList {
  return { ...useSyncExternalStore(subscribeDevices, deviceState), refresh: refreshDevices }
}
