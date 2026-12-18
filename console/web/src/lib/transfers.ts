import { useCallback, useEffect, useState } from 'react'
import type { AssetTransferView } from '../../../shared/api'
import { api } from './api'
import { useConsoleEvents } from './events'

export function useTransfers(threadId: string | null) {
  const [list, setList] = useState<AssetTransferView[]>([])
  const [attempt, setAttempt] = useState(0)
  const reload = useCallback(() => setAttempt((count) => count + 1), [])
  useEffect(() => {
    setList([])
    if (!threadId) return
    let live = true
    void attempt
    api<AssetTransferView[]>(`/api/threads/${encodeURIComponent(threadId)}/transfers`)
      .then((next) => {
        if (live) setList(next)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [threadId, attempt])
  useConsoleEvents((event) => {
    if (event.type === 'transfers' && event.threadId === threadId) setList(event.transfers)
  }, reload)
  return list
}

export function stopTransfer(id: string) {
  return api<{ ok: boolean }>(`/api/transfers/${encodeURIComponent(id)}/stop`, { method: 'POST', body: {} })
}
