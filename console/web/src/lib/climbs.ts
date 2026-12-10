import { bothOf, CLIMB_SEVERITY_NAMES, climbRoundName, copyOf, localized } from '@dfs/contracts'
import { useCallback, useEffect, useState } from 'react'
import { CONSOLE_MCP_NAME, type PluginWindowStatus } from '../../../shared/api'
import {
  CLIMB_STATUS_NAMES,
  CLIMB_STOP_REASON_NAMES,
  CLIMB_WINDOW,
  type ClimbCounts,
  type ClimbResponse,
  type ClimbRoundView,
  type ClimbScopeView,
  type ClimbView,
  type UpdateClimbBody,
} from '../../../shared/climbs'
import { climbsCopy } from '../copy/lib/climbs'
import { api } from './api'
import { useConsoleEvents } from './events'

export const CLIMB_WINDOW_SUFFIX = CLIMB_WINDOW.slice(CONSOLE_MCP_NAME.length + 1)
export const CLIMB_WINDOW_KEY = 'climb'
export const CLIMB_WINDOW_NAME = bothOf(climbsCopy, 'climbWindow')
export const CLIMB_WINDOW_ICON = 'mountain'

export const CLIMB_WINDOW_STATUS: PluginWindowStatus = {
  id: CLIMB_WINDOW,
  name: CLIMB_WINDOW_NAME,
  icon: CLIMB_WINDOW_ICON,
  viewUrl: '',
  key: CLIMB_WINDOW_KEY,
  newTab: false,
  files: null,
}

export type ClimbState = { kind: 'loading' } | { kind: 'failed'; error: string } | { kind: 'ready'; climb: ClimbView }

function climbPath(id: string, rest = '') {
  return `/api/climbs/${encodeURIComponent(id)}${rest}`
}

export function useClimb(id: string) {
  const [state, setState] = useState<ClimbState>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const reload = useCallback(() => setAttempt((count) => count + 1), [])
  useEffect(() => {
    let live = true
    void attempt
    api<ClimbView>(climbPath(id))
      .then((climb) => {
        if (live) setState({ kind: 'ready', climb })
      })
      .catch((error: Error) => {
        if (live) setState((current) => (current.kind === 'ready' ? current : { kind: 'failed', error: error.message }))
      })
    return () => {
      live = false
    }
  }, [id, attempt])
  useConsoleEvents((event) => {
    if (event.type === 'climb' && event.climbId === id) reload()
  }, reload)
  const apply = useCallback((climb: ClimbView) => setState({ kind: 'ready', climb }), [])
  return { state, reload, apply }
}

export async function climbAction(id: string, action: string, body?: unknown): Promise<ClimbView> {
  const response = await api<ClimbResponse>(climbPath(id, action ? `/${action}` : ''), {
    method: 'POST',
    body: body ?? {},
  })
  if (!response.ok) throw new Error(response.error)
  return response.climb
}

export function updateClimb(id: string, body: UpdateClimbBody) {
  return climbAction(id, '', body)
}

export function useClimbScope(id: string, enabled: boolean) {
  const [scope, setScope] = useState<ClimbScopeView | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    api<ClimbScopeView>(climbPath(id, '/scope'))
      .then((value) => {
        if (live) setScope(value)
      })
      .catch((reason: Error) => {
        if (live) setError(reason.message)
      })
    return () => {
      live = false
    }
  }, [id, enabled])
  return { scope, error }
}

export function countsLabel(counts: ClimbCounts) {
  return (['critical', 'major', 'minor'] as const)
    .map((severity) => `${copyOf(CLIMB_SEVERITY_NAMES)[severity]} ${counts[severity]}`)
    .join(' · ')
}

export function roundName(round: Pick<ClimbRoundView, 'n'>) {
  return climbRoundName(round.n)
}

export function statusLabel(climb: Pick<ClimbView, 'status' | 'stopReason'>) {
  if (climb.status === 'stopped' && climb.stopReason)
    return copyOf(climbsCopy).stopped(
      copyOf(CLIMB_STATUS_NAMES).stopped,
      localized(CLIMB_STOP_REASON_NAMES[climb.stopReason]),
    )
  return copyOf(CLIMB_STATUS_NAMES)[climb.status]
}

export function activeRound(climb: Pick<ClimbView, 'status' | 'rounds'>) {
  if (climb.status !== 'running') return null
  return climb.rounds.findLast((round) => round.status !== 'done' && round.status !== 'failed') ?? null
}

export function trendMax(rounds: readonly ClimbRoundView[]) {
  return Math.max(
    1,
    ...rounds.map((round) => (round.counts ? round.counts.critical + round.counts.major + round.counts.minor : 0)),
  )
}

export function scopeNames(climb: Pick<ClimbView, 'settings' | 'scopeLabels'>) {
  return climb.settings.scope.map((id) => climb.scopeLabels[id] ?? id)
}
