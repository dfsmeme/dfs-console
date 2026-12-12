import { comma, copyOf } from '@dfs/contracts'
import type { Tone } from '@/components/tone'
import { formatBytes } from '@/local-cache/format'
import type { LocalCacheState } from '@/local-cache/local-cache'
import type { ProjectAssetEntry, ProjectAssetProblem, ProjectAssetsState, TypecheckStatus } from '../../../shared/api'
import { statusCopy } from '../copy/editor/status'
import type { CompressionView } from './compression'

export type StatusId = 'assets' | 'typecheck' | 'compression' | 'local-cache'

export interface StatusEntry {
  id: StatusId
  name: string
  tone: Tone
  label: string
  chip: string
  brief: string
  progress: number | null
  busy: boolean
  inactive: boolean
  detail: string
}

export type StatusLevel = 'full' | 'brief' | 'icon'

export function progressOf(done: number, total: number) {
  return total > 0 ? Math.min(1, Math.max(0, done / total)) : 0
}

export function percentText(progress: number) {
  const percent = Math.floor(progress * 100)
  return `${progress < 1 ? Math.min(99, percent) : 100}%`
}

export function progressText(entries: readonly StatusEntry[]) {
  const progress = entries.find((entry) => entry.busy && entry.progress !== null)?.progress
  return progress === null || progress === undefined ? null : percentText(progress)
}

function formatTime(at: number) {
  return new Date(at).toLocaleTimeString('zh-CN', { hour12: false })
}

export function typecheckRunText(status: TypecheckStatus) {
  const last = status.last
  return [
    'tsc --noEmit',
    last ? copyOf(statusCopy).lastRun(formatTime(last.finishedAt), (last.durationMs / 1000).toFixed(1)) : '',
    status.running ? copyOf(statusCopy).rechecking : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function typecheckEntry(status: TypecheckStatus): StatusEntry {
  const base = { id: 'typecheck' as const, name: copyOf(statusCopy).typecheck, inactive: false, progress: null }
  if (!status.available) {
    return {
      ...base,
      tone: 'muted',
      label: copyOf(statusCopy).unavailable,
      chip: copyOf(statusCopy).typecheckUnavailable,
      brief: copyOf(statusCopy).typecheckUnavailable,
      busy: false,
      inactive: true,
      detail: status.unavailableReason ?? '',
    }
  }
  const detail = typecheckRunText(status)
  const outcome = status.last?.outcome
  if (!outcome)
    return {
      ...base,
      tone: 'muted',
      label: copyOf(statusCopy).checking,
      chip: copyOf(statusCopy).checkingTypes,
      brief: copyOf(statusCopy).checkTypes,
      busy: true,
      detail,
    }
  const busy = status.running
  switch (outcome.kind) {
    case 'passed':
      return {
        ...base,
        tone: 'success',
        label: copyOf(statusCopy).passed,
        chip: copyOf(statusCopy).typecheckPassed,
        brief: copyOf(statusCopy).typesPassed,
        busy,
        detail,
      }
    case 'errors':
      return {
        ...base,
        tone: 'danger',
        label: copyOf(statusCopy).errors(outcome.total),
        chip: copyOf(statusCopy).typeErrors(outcome.total),
        brief: copyOf(statusCopy).typeErrors(outcome.total),
        busy,
        detail,
      }
    case 'crashed':
      return {
        ...base,
        tone: 'warning',
        label: copyOf(statusCopy).incomplete,
        chip: copyOf(statusCopy).typecheckIncomplete,
        brief: copyOf(statusCopy).typesIncomplete,
        busy,
        detail,
      }
  }
}

export function compressionEntry(view: CompressionView): StatusEntry {
  return {
    id: 'compression',
    name: copyOf(statusCopy).compressed,
    tone: view.tone === 'muted' && !view.busy ? 'success' : view.tone,
    label: view.short,
    chip: view.label,
    brief: view.brief,
    progress: view.progress,
    busy: view.busy,
    inactive: false,
    detail: view.title,
  }
}

function decoded(path: string) {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

export function localCacheEntry(state: LocalCacheState): StatusEntry | null {
  const base = { id: 'local-cache' as const, name: copyOf(statusCopy).localCache, inactive: false }
  if (state.kind === 'starting') return null
  if (state.kind === 'off') {
    return {
      ...base,
      tone: 'muted',
      label: copyOf(statusCopy).off,
      chip: copyOf(statusCopy).cacheOff,
      brief: copyOf(statusCopy).cacheOffShort,
      progress: null,
      busy: false,
      inactive: true,
      detail: state.reason,
    }
  }
  const { snapshot } = state
  if (snapshot.total === 0 && snapshot.onDemand === 0 && !snapshot.problem) return null
  const progress = progressOf(snapshot.stored, snapshot.total)
  const detail = [
    copyOf(statusCopy).cached(snapshot.stored, snapshot.total),
    copyOf(statusCopy).browserCache(formatBytes(snapshot.bytes), formatBytes(snapshot.maxBytes)),
    snapshot.onDemand ? copyOf(statusCopy).onDemand(snapshot.onDemand) : '',
    snapshot.downloading ? copyOf(statusCopy).caching(decoded(snapshot.downloading)) : '',
    snapshot.persistence === 'transient' ? copyOf(statusCopy).notPersistent : '',
    snapshot.problem ?? '',
  ]
    .filter(Boolean)
    .join('\n')
  return {
    ...base,
    tone: snapshot.problem
      ? 'warning'
      : snapshot.stored === snapshot.total && snapshot.downloading === null
        ? 'success'
        : 'muted',
    label: `${snapshot.stored}/${snapshot.total}`,
    chip: copyOf(statusCopy).local(snapshot.stored, snapshot.total),
    brief: copyOf(statusCopy).localPercent(percentText(progress)),
    progress,
    busy: snapshot.downloading !== null,
    detail,
  }
}

export function assetEntryText(entry: ProjectAssetEntry, state: Pick<ProjectAssetsState, 'library' | 'libraryError'>) {
  const name = entry.asset ? copyOf(statusCopy).quoted(entry.asset.name) : entry.id
  switch (entry.state) {
    case 'present':
      return copyOf(statusCopy).pathName(entry.path, name)
    case 'pulling':
      return copyOf(statusCopy).pulling(
        entry.path,
        name,
        entry.total ? ` ${formatBytes(entry.bytes)} / ${formatBytes(entry.total)}` : '',
      )
    case 'queued':
      return copyOf(statusCopy).waiting(entry.path, name)
    case 'failed':
      return copyOf(statusCopy).pullFailed(entry.path, entry.error ?? null)
    case 'mismatch':
      return entry.error ?? copyOf(statusCopy).mismatch(entry.path, name)
    case 'unknown':
      return copyOf(statusCopy).missing(entry.path, entry.id, entry.error ? `${comma()}${entry.error}` : '')
    case 'waiting':
      if (state.library === 'ok') return copyOf(statusCopy).pulling2(entry.path, name)
      return copyOf(statusCopy).notPulled(entry.path, state.library === 'standalone', state.libraryError ?? null)
  }
}

function pendingEntry(entry: ProjectAssetEntry, state: Pick<ProjectAssetsState, 'library'>) {
  return entry.state === 'pulling' || entry.state === 'queued' || (entry.state === 'waiting' && state.library === 'ok')
}

function brokenEntry(entry: ProjectAssetEntry, state: Pick<ProjectAssetsState, 'library'>) {
  return (
    ['failed', 'mismatch', 'unknown'].includes(entry.state) || (entry.state === 'waiting' && state.library !== 'ok')
  )
}

export function assetProblemText(problem: ProjectAssetProblem) {
  return copyOf(statusCopy).lineProblem(problem.index + 1, problem.path ? ` ${problem.path}` : '', problem.reason)
}

export function assetsEntry(state: ProjectAssetsState | null): StatusEntry | null {
  if (state?.available === 'broken') {
    return {
      id: 'assets',
      name: copyOf(statusCopy).manifest,
      tone: 'warning',
      label: copyOf(statusCopy).readFailed,
      chip: copyOf(statusCopy).manifestFailed,
      brief: copyOf(statusCopy).manifestFailedShort,
      progress: null,
      busy: false,
      inactive: false,
      detail: state.reason ?? copyOf(statusCopy).manifestFileFailed(state.file ?? ''),
    }
  }
  if (state?.available !== 'ok') return null
  const { entries } = state
  const problems = state.problems ?? []
  if (entries.length === 0 && problems.length === 0) return null
  const present = entries.filter((entry) => entry.state === 'present').length
  const busy = entries.some((entry) => pendingEntry(entry, state))
  const broken = entries.some((entry) => brokenEntry(entry, state))
  const label = `${present}/${entries.length}`
  const onlyProblems = !busy && !broken && problems.length > 0
  return {
    id: 'assets',
    name: copyOf(statusCopy).manifest,
    tone: broken || problems.length ? 'warning' : present === entries.length ? 'success' : 'muted',
    label: onlyProblems ? copyOf(statusCopy).unrecognized(label, problems.length) : label,
    chip: busy
      ? copyOf(statusCopy).pullingAssets(label)
      : onlyProblems
        ? copyOf(statusCopy).manifestUnrecognized(problems.length)
        : copyOf(statusCopy).assets(label),
    brief: busy
      ? copyOf(statusCopy).pullAssets(percentText(progressOf(present, entries.length)))
      : onlyProblems
        ? copyOf(statusCopy).manifestUnrecognizedShort(problems.length)
        : copyOf(statusCopy).assets(label),
    progress: progressOf(present, entries.length),
    busy,
    inactive: false,
    detail: [...entries.map((entry) => assetEntryText(entry, state)), ...problems.map(assetProblemText)].join('\n'),
  }
}

export function needsAttention(entry: StatusEntry) {
  return entry.tone === 'danger' || entry.tone === 'warning'
}

export function chipEntries(entries: readonly StatusEntry[]) {
  return entries.filter(
    (entry) => needsAttention(entry) || entry.tone === 'info' || (entry.busy && entry.id !== 'typecheck'),
  )
}

export type OverallStatus = 'ok' | 'busy' | 'problem'

export function problemTone(entries: readonly StatusEntry[]): Tone | null {
  if (entries.some((entry) => entry.tone === 'danger')) return 'danger'
  if (entries.some((entry) => entry.tone === 'warning')) return 'warning'
  return null
}

export function overallStatus(entries: readonly StatusEntry[]): OverallStatus {
  if (entries.some(needsAttention)) return 'problem'
  if (entries.some((entry) => entry.busy)) return 'busy'
  return 'ok'
}
