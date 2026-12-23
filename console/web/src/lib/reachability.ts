import { useCallback, useEffect, useState } from 'react'
import type { ConsoleAddress, Reachability } from '../../../shared/api'
import { api } from './api'
import { useConsoleEvents } from './events'

export interface PeerAddress {
  kind: ConsoleAddress['kind']
  urls: string[]
  state: ConsoleAddress['state'] | 'unusable' | null
  problem: string | null
}

function peerState({ kind, state, peerProblem }: ConsoleAddress): PeerAddress['state'] {
  if (kind === 'local') return null
  return kind === 'lan' || (state === 'ok' && peerProblem !== null) ? 'unusable' : state
}

export function peerAddresses(addresses: readonly ConsoleAddress[]) {
  const others = addresses.filter((entry) => entry.kind !== 'local' && entry.kind !== 'lan')
  const usable = others.filter((entry) => entry.url !== null && entry.peerProblem === null)
  const lan = addresses.filter((entry) => entry.kind === 'lan' && entry.url !== null)
  const row = (entry: ConsoleAddress): PeerAddress => ({
    kind: entry.kind,
    urls: entry.url ? [entry.url] : [],
    state: peerState(entry),
    problem: entry.peerProblem,
  })
  const rows = [...usable, ...others.filter((entry) => !usable.includes(entry))].map(row)
  if (lan[0]) rows.push({ ...row(lan[0]), urls: lan.flatMap((entry) => entry.url ?? []) })
  if (!usable.length) rows.push(...addresses.filter((entry) => entry.kind === 'local').map(row))
  return { addresses: rows, reachable: usable.length > 0 }
}

export function useReachability() {
  const [found, setFound] = useState<Reachability | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(() => {
    api<Reachability>('/api/reachability')
      .then((next) => {
        setFound(next)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(reload, [reload])
  useConsoleEvents((event) => {
    if (event.type === 'reachability') {
      setFound(event.reachability)
      setError(null)
    }
  }, reload)
  return { found, error, reload }
}
