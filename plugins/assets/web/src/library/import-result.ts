import { copyOf, listSeparator } from '@dfs/contracts'
import { formatBytes, formatPercent } from '@/lib/format'
import type { ImportJob, ImportSkip, ImportSkipKind } from '../../../shared/api'
import { importResultCopy } from '../copy/library/import-result'
import { sourcesCopy } from '../copy/library/sources'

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
  if (job.archive) {
    const words = copyOf(sourcesCopy)
    const common = copyOf(importResultCopy)
    const saved = words.saved(job.archive.saved)
    const lines = job.state === 'done' ? [] : [saved]
    if (job.state !== 'done' && job.found > job.processed) lines.push(common.left(job.found - job.processed))
    if (job.state === 'failed' || skipsOf(job, 'problem').length) lines.push(words.retry)
    else if (skipsOf(job, 'review').length) lines.push(words.review)
    if (job.state === 'failed') return { tone: 'error', title: words.failed(job.error ?? common.unknownReason), lines }
    if (job.state === 'cancelled') return { tone: 'info', title: common.stopped, lines }
    return { tone: job.skipped.length ? 'warning' : 'success', title: saved, lines }
  }
  const imported = job.imported.length
  const duplicates = skipsOf(job, 'duplicate')
  const notMedia = skipsOf(job, 'not-media')
  const problems = skipsOf(job, 'problem')
  const ignored = skipsOf(job, 'ignored')
  const lines: string[] = []
  if (job.state !== 'done')
    lines.push(imported ? copyOf(importResultCopy).newCount(imported) : copyOf(importResultCopy).noneNew)
  if (duplicates.length) {
    const linked = job.projectId && job.linked.length ? copyOf(importResultCopy).linked : ''
    lines.push(copyOf(importResultCopy).duplicates(duplicates.length, linked))
  }
  if (notMedia.length) lines.push(copyOf(importResultCopy).notMedia(notMedia.length, extensionCounts(notMedia)))
  if (ignored.length) lines.push(copyOf(importResultCopy).ignored(ignored.length))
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
    title:
      job.operation === 'link'
        ? copyOf(sourcesCopy).indexed(imported)
        : job.operation === 'scan'
          ? copyOf(sourcesCopy).checked
          : imported
            ? copyOf(importResultCopy).doneNew(imported)
            : copyOf(importResultCopy).doneNone,
    lines,
  }
}

function groupByReason(skips: ImportSkip[]) {
  const groups = new Map<string, string[]>()
  for (const skip of skips) {
    const paths = groups.get(skip.reason)
    if (paths) paths.push(skip.path)
    else groups.set(skip.reason, [skip.path])
  }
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
      title: job.archive
        ? copyOf(sourcesCopy).failed(reason)
        : copyOf(importResultCopy).failedGroup(paths.length, reason),
      items: paths.map((path) => ({ key: path, text: path })),
    })
  }
  if (job.archive) {
    for (const [reason, paths] of groupByReason(skipsOf(job, 'review'))) {
      sections.push({
        key: `review:${reason}`,
        tone: 'problem',
        title: reason,
        items: paths.map((path) => ({ key: path, text: path })),
      })
    }
    if (job.archive.matched.length) {
      sections.push({
        key: 'matched',
        tone: 'imported',
        title: copyOf(sourcesCopy).matched,
        items: job.archive.matched.map((path) => ({ key: path, text: path })),
      })
    }
    return sections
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
  for (const [reason, paths] of groupByReason(skipsOf(job, 'ignored'))) {
    sections.push({
      key: `ignored:${reason}`,
      tone: 'not-media',
      title: `${copyOf(importResultCopy).ignored(paths.length)} · ${reason}`,
      items: paths.map((path) => ({ key: path, text: path })),
    })
  }
  return sections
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
  const reading = job.operation === 'link' || job.operation === 'scan'
  const words = copyOf(sourcesCopy)
  const fraction = job.bytesTotal ? job.bytesDone / job.bytesTotal : job.found ? job.processed / job.found : 0
  return {
    fraction,
    headline: reading
      ? words.indexing
      : job.operation === 'archive'
        ? words.saving
        : job.state === 'waiting'
          ? copyOf(importResultCopy).movingWait
          : copyOf(importResultCopy).importing,
    percent: formatPercent(fraction),
    detail: (reading ? words.reading : copyOf(importResultCopy).progress)(
      formatBytes(job.bytesDone),
      formatBytes(job.bytesTotal),
      job.processed,
      job.found,
    ),
  }
}
