import { useEffect, useRef, useState } from 'react'
import {
  ASK_TIMEOUT_MS,
  acceptsBusy,
  acceptsScan,
  answerFor,
  BUSY_TIMEOUT_MS,
  isScanMessage,
  ownerKey,
  REASK_AFTER_UPDATE_MS,
  type ScanMessage,
  type ScanOffer,
  type SharedScan,
  type SharedState,
  scanChannelName,
} from './shared-scan'

const PAGE =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`

function openChannel(projectId: string) {
  return typeof BroadcastChannel === 'function' ? new BroadcastChannel(scanChannelName(projectId)) : null
}

export interface ProvidedScan {
  scan: SharedScan | null
  done: object | null
  scanning: boolean
  active: boolean
}

export function useScanProvider(projectId: string, owner: string | null, provided: ProvidedScan) {
  const providedRef = useRef(provided)
  providedRef.current = provided
  const stale = useRef(false)
  const channelRef = useRef<BroadcastChannel | null>(null)
  const key = ownerKey(owner)

  useEffect(() => {
    const channel = openChannel(projectId)
    if (!channel) return
    channelRef.current = channel
    const offer = (): ScanOffer | null => {
      const current = providedRef.current
      if (!current.scan) return null
      const fresh = current.done !== null && !current.scanning && !stale.current
      return { owner: key, scan: current.scan, fresh, active: current.active }
    }
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (!isScanMessage(event.data)) return
      const reply = answerFor(event.data, offer())
      if (reply) channel.postMessage(reply)
    }
    const hot = import.meta.hot
    const markStale = () => {
      stale.current = true
    }
    hot?.on('vite:beforeUpdate', markStale)
    return () => {
      hot?.off('vite:beforeUpdate', markStale)
      channel.close()
      channelRef.current = null
    }
  }, [projectId, key])

  const { done, scanning } = provided
  useEffect(() => {
    const { scan } = providedRef.current
    if (!done || scanning || !scan) return
    stale.current = false
    channelRef.current?.postMessage({ type: 'scan', owner: key, scan } satisfies ScanMessage)
  }, [done, scanning, key])
}

const NONE: SharedState = { status: 'none', scan: null }

export function useSharedScan(
  projectId: string,
  owner: string | null,
  composition: string | null,
  enabled: boolean,
  round = 0,
): SharedState {
  const [state, setState] = useState<SharedState & { round: number }>(() => ({ status: 'asking', scan: null, round }))
  const key = ownerKey(owner)

  useEffect(() => {
    const channel = enabled ? openChannel(projectId) : null
    if (!channel) {
      setState({ ...NONE, round })
      return
    }
    let current: SharedState = { status: 'asking', scan: null }
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = (next: SharedState) => {
      current = next
      setState({ ...next, round })
    }
    const ask = () => {
      clearTimeout(timer)
      update({ status: 'asking', scan: current.scan })
      channel.postMessage({ type: 'ask', owner: key, composition, page: PAGE } satisfies ScanMessage)
      timer = setTimeout(() => {
        if (current.status === 'asking') update(NONE)
      }, ASK_TIMEOUT_MS)
    }
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const message = event.data
      if (!isScanMessage(message)) return
      if (message.type === 'ask' && current.status === 'shared') {
        const reply = answerFor(message, { owner: key, scan: current.scan, fresh: true, active: false })
        if (reply) channel.postMessage(reply)
        return
      }
      if (acceptsScan(current, message, key, composition) && message.type === 'scan') {
        clearTimeout(timer)
        update({ status: 'shared', scan: message.scan })
      } else if (acceptsBusy(current, message, key, PAGE)) {
        clearTimeout(timer)
        update({ status: 'waiting', scan: current.scan })
        timer = setTimeout(ask, BUSY_TIMEOUT_MS)
      }
    }
    const hot = import.meta.hot
    const reask = () => {
      if (current.status === 'none') return
      clearTimeout(timer)
      update({ status: 'waiting', scan: current.scan })
      timer = setTimeout(ask, REASK_AFTER_UPDATE_MS)
    }
    hot?.on('vite:beforeUpdate', reask)
    ask()
    return () => {
      clearTimeout(timer)
      hot?.off('vite:beforeUpdate', reask)
      channel.close()
    }
  }, [projectId, key, composition, enabled, round])

  if (!enabled) return NONE
  if (state.round !== round) return { status: 'asking', scan: state.scan }
  const { round: _, ...shared } = state
  return shared
}
