import { useCallback, useEffect, useState } from 'react'
import type { NoticeState } from '../../../shared/api'
import { MAIN_BUILD } from '../../../shared/edition'
import { api } from './api'

export const NOTICE_VERSION = MAIN_BUILD ? 2 : 1

import type { NoticeCopy } from '../copy/lib/notice'

export { NOTICE_COPY, type NoticeCopy } from '../copy/lib/notice'

export type NoticePoint = keyof NoticeCopy['points']

const POINT_ORDER: NoticePoint[] = ['models', 'terms', 'personal', 'privacy', 'remotion']

export function noticePoints(copy: NoticeCopy) {
  return POINT_ORDER.flatMap((point) => {
    const text = copy.points[point]
    return text ? [{ point, text }] : []
  })
}

export function needsNotice(state: NoticeState | null) {
  return state !== null && (state.accepted ?? 0) < NOTICE_VERSION
}

export function useNotice() {
  const [state, setState] = useState<NoticeState | null>(null)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api<NoticeState>('/api/notice')
      .then(setState)
      .catch(() => setState({ accepted: NOTICE_VERSION }))
  }, [])

  const accept = useCallback(() => {
    setSaving(true)
    setFailed(false)
    api<NoticeState>('/api/notice', { method: 'POST', body: { version: NOTICE_VERSION } })
      .then(setState)
      .catch(() => setFailed(true))
      .finally(() => setSaving(false))
  }, [])

  return { state, pending: needsNotice(state), saving, failed, accept }
}
