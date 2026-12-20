import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  RemoteAuditEntry,
  RemoteConnectResponse,
  RemoteGrantView,
  RemoteInviteResponse,
  RemoteScope,
  RemoteView,
} from '../../../shared/api'
import { ApiError, api } from './api'
import { subscribeConsoleEvents } from './events'

export function transientRemoteError(reason: unknown) {
  return reason instanceof ApiError && (reason.status === 0 || reason.status >= 500)
}

export function checkWhenVisible(check: () => void, delay: number) {
  const cancel = () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', run)
  }
  const run = () => {
    if (document.hidden) return
    cancel()
    check()
  }
  const timer = setTimeout(run, delay)
  document.addEventListener('visibilitychange', run)
  return cancel
}

export function useRemote({ retry = false } = {}) {
  const [view, setView] = useState<RemoteView | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [recovering, setRecovering] = useState(false)
  const latest = useRef(0)
  const reload = useCallback(() => {
    const request = ++latest.current
    api<RemoteView>('/api/remote')
      .then((next) => {
        if (request !== latest.current) return
        setRecovering(false)
        setView(next)
        setError(null)
      })
      .catch((e: Error) => {
        if (request === latest.current) setError(e)
      })
  }, [])
  useEffect(() => {
    reload()
    return subscribeConsoleEvents({
      onEvent: (event) => {
        if (event.type === 'remote') reload()
      },
      onDrop: () => {
        latest.current++
        setRecovering(true)
      },
      onReconnect: () => {
        setRecovering(true)
        reload()
      },
    })
  }, [reload])
  useEffect(() => {
    if (!retry || !transientRemoteError(error)) return
    const failed = latest.current
    return checkWhenVisible(() => {
      if (failed === latest.current) reload()
    }, 2500)
  }, [retry, error, reload])
  return { view, error: error?.message ?? null, reload, recovering }
}

export const createInvite = () => api<RemoteInviteResponse>('/api/remote/invites', { method: 'POST' })

export const connectToConsole = (address: string, code: string) =>
  api<RemoteConnectResponse>('/api/remote/connect', { method: 'POST', body: { address, code } })

export const confirmGrantee = (id: string) =>
  api<{ ok: true }>(`/api/remote/grantees/${encodeURIComponent(id)}/confirm`, { method: 'POST' })

export async function forgetGrantee(id: string) {
  return api<{ ok: true; offline: boolean }>(`/api/remote/grantees/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export const saveGrant = (peerId: string, grant: { projectIds: string[]; scopes: RemoteScope[]; expiresAt: number }) =>
  api<RemoteGrantView>(`/api/remote/grants/${encodeURIComponent(peerId)}`, { method: 'PUT', body: grant })

export const revokeGrant = (peerId: string, projectId: string, stopRenders = false) =>
  api<{ ok: true }>(`/api/remote/grants/${encodeURIComponent(peerId)}/revoke`, {
    method: 'POST',
    body: { projectId, stopRenders },
  })

export const auditLog = (before?: number) =>
  api<RemoteAuditEntry[]>(`/api/remote/audit${before ? `?before=${before}` : ''}`)

export const auditExportPath = '/api/remote/audit?format=csv'

export const DAY_MS = 86_400_000
