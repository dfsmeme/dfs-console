import { copyOf, listSeparator } from '@dfs/contracts'
import { formatBytes, formatPercent } from '@/lib/format'
import type { ImportEstimate, ImportJob, ImportSkip, ImportSkipKind } from '../../../shared/api'
import { importResultCopy } from '../copy/library/import-result'

export type ImportSectionTone = 'problem' | 'imported' | 'duplicate' | 'not-media'

export interface ImportResultSection {
  key: string
  tone: ImportSectionTone
  title: string
  items: { key: string; text: string }[]
}

export interface ImportSummary {
  tone: 'success' | 'warning' | 'error' | 'info'
  title: string
  lines: string[]
}

const RUNNING_STATES: ImportJob['state'][] = ['scanning', 'importing', 'waiting']

export function isImportRunning(job: ImportJob | null) {
  return job !== null && RUNNING_STATES.includes(job.state)
}

export function hasUnseenImportResult(job: ImportJob | null): job is ImportJob {
  return job !== null && !isImportRunning(job) && !job.seen
}

export function opensOnImportJob(job: ImportJob | null) {
  return isImportRunning(job) || hasUnseenImportResult(job)
}

function skipsOf(job: ImportJob, kind: ImportSkipKind) {
  return job.skipped.filter((skip) => skip.kind === kind)
}

function extensionOf(path: string) {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : copyOf(importResultCopy).noExtension
}

export function extensionCounts(skips: ImportSkip[]) {
  const counts = new Map<string, number>()
  for (const skip of skips) counts.set(extensionOf(skip.path), (counts.get(extensionOf(skip.path)) ?? 0) + 1)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([ext, count]) => copyOf(importResultCopy).extCount(ext, count))
    .join(listSeparator())
}

export function importSummary(job: ImportJob): ImportSummary {
  const imported = job.imported.length
  const duplicates = skipsOf(job, 'duplicate')
  const notMedia = skipsOf(job, 'not-media')
  const problems = skipsOf(job, 'problem')
  const lines: string[] = []
  if (job.state !== 'done')
    lines.push(imported ? copyOf(importResultCopy).newCount(imported) : copyOf(importResultCopy).noneNew)
  if (duplicates.length) {
    const linked = job.projectId && job.linked.length ? copyOf(importResultCopy).linked : ''
    lines.push(copyOf(importResultCopy).duplicates(duplicates.length, linked))
  }
  if (notMedia.length) lines.push(copyOf(importResultCopy).notMedia(notMedia.length, extensionCounts(notMedia)))
  if (problems.length) lines.push(copyOf(importResultCopy).failedCount(problems.length))
  const left = job.found - job.processed
  if (job.state !== 'done' && left > 0) lines.push(copyOf(importResultCopy).left(left))
  if (job.state === 'failed')
    return {
      tone: 'error',
      title: copyOf(importResultCopy).failedWith(job.error ?? copyOf(importResultCopy).unknownReason),
      lines,
    }
  if (job.state === 'cancelled') return { tone: 'info', title: copyOf(importResultCopy).stopped, lines }
  return {
    tone: problems.length ? 'warning' : 'success',
    title: imported ? copyOf(importResultCopy).doneNew(imported) : copyOf(importResultCopy).doneNone,
    lines,
  }
}

function groupByReason(skips: ImportSkip[]) {
  const groups = new Map<string, string[]>()
  for (const skip of skips) groups.set(skip.reason, [...(groups.get(skip.reason) ?? []), skip.path])
  return [...groups.entries()]
}

function pathItems(skips: ImportSkip[]) {
  return skips.map((skip) => ({ key: skip.path, text: skip.path }))
}

export function importResultSections(job: ImportJob): ImportResultSection[] {
  const sections: ImportResultSection[] = []
  for (const [reason, paths] of groupByReason(skipsOf(job, 'problem'))) {
    sections.push({
      key: `problem:${reason}`,
      tone: 'problem',
      title: copyOf(importResultCopy).failedGroup(paths.length, reason),
      items: paths.map((path) => ({ key: path, text: path })),
    })
  }
  if (job.imported.length) {
    sections.push({
      key: 'imported',
      tone: 'imported',
      title: copyOf(importResultCopy).importedGroup(job.imported.length),
      items: job.imported.map((item) => ({ key: item.id, text: item.name })),
    })
  }
  const duplicates = skipsOf(job, 'duplicate')
  if (duplicates.length) {
    sections.push({
      key: 'duplicate',
      tone: 'duplicate',
      title: copyOf(importResultCopy).duplicateGroup(duplicates.length),
      items: pathItems(duplicates),
    })
  }
  const notMedia = skipsOf(job, 'not-media')
  if (notMedia.length) {
    sections.push({
      key: 'not-media',
      tone: 'not-media',
      title: copyOf(importResultCopy).notMediaGroup(notMedia.length),
      items: pathItems(notMedia),
    })
  }
  return sections
}

export const COUNT_LIMIT = 5000

export function directoryMediaText(media: number, more: boolean) {
  if (!more) return media ? copyOf(importResultCopy).mediaCount(media) : copyOf(importResultCopy).noMediaFiles
  return media ? copyOf(importResultCopy).atLeast(media) : copyOf(importResultCopy).noneInFirst(COUNT_LIMIT)
}

export function largeImportText(estimate: Pick<ImportEstimate, 'files' | 'bytes' | 'more'>) {
  const size = formatBytes(estimate.bytes)
  return {
    title: copyOf(importResultCopy).largeTitle,
    size: estimate.more
      ? copyOf(importResultCopy).atLeastSize(estimate.files, size)
      : copyOf(importResultCopy).aboutSize(estimate.files, size),
    note: copyOf(importResultCopy).copyNote,
    confirm: estimate.more
      ? copyOf(importResultCopy).importAll
      : copyOf(importResultCopy).importAllCount(estimate.files),
  }
}

export interface ImportProgress {
  fraction: number
  headline: string
  percent: string | null
  detail: string | null
}

export function importProgress(job: ImportJob): ImportProgress {
  if (job.state === 'scanning')
    return { fraction: 0, headline: copyOf(importResultCopy).finding, percent: null, detail: null }
  const fraction = job.bytesTotal ? job.bytesDone / job.bytesTotal : job.found ? job.processed / job.found : 0
  return {
    fraction,
    headline: job.state === 'waiting' ? copyOf(importResultCopy).movingWait : copyOf(importResultCopy).importing,
    percent: formatPercent(fraction),
    detail: copyOf(importResultCopy).progress(
      formatBytes(job.bytesDone),
      formatBytes(job.bytesTotal),
      job.processed,
      job.found,
    ),
  }
}
