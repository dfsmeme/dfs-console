import { bothOf, copyOf, type LocalizedText, listSeparator, localized, parens } from '@dfs/contracts'
import type { CompressionStatus, MediaKind } from '../../../shared/api'
import { compressionCopy } from '../copy/editor/compression'
import { publicPathFromSrc } from '../timeline/media'
import { percentText, progressOf } from './status'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const KIND_NAMES: Record<MediaKind, LocalizedText> = {
  video: bothOf(compressionCopy, 'video'),
  audio: bothOf(compressionCopy, 'audio'),
  image: bothOf(compressionCopy, 'image'),
  font: bothOf(compressionCopy, 'font'),
}
const KIND_ORDER: readonly MediaKind[] = ['video', 'audio', 'image', 'font']

export function isRemoteHost(hostname: string) {
  return !LOOPBACK_HOSTS.has(hostname.toLowerCase())
}

export function publicPathsOf(sources: readonly (string | null)[], bases: readonly string[], origin: string) {
  const paths = new Set<string>()
  for (const src of sources) {
    const path = publicPathFromSrc(src, bases, origin)
    if (path) paths.add(path)
  }
  return [...paths].sort()
}

export interface CompressionView {
  label: string
  short: string
  brief: string
  progress: number | null
  tone: 'muted' | 'warning' | 'danger'
  busy: boolean
  title: string
}

export function compressionView(
  status: CompressionStatus,
  options: { remote: boolean; compositionMedia: readonly string[]; playable?: (file: string) => boolean },
): CompressionView {
  const busy = status.scanning || status.running.length > 0 || status.queued > 0
  const failed = status.failed.length
  const pending = new Set(status.pending)
  const media = options.compositionMedia
  const waiting = options.remote ? media.filter((file) => pending.has(file) && !options.playable?.(file)).length : 0
  const kinds = KIND_ORDER.filter((kind) => status.kinds[kind].total > 0)
    .map((kind) => `${localized(KIND_NAMES[kind])}\u00a0${status.kinds[kind].ready}/${status.kinds[kind].total}`)
    .join(' · ')
  const title = [
    copyOf(compressionCopy).compressed(status.ready, status.total, kinds ? parens(kinds) : ''),
    waiting ? copyOf(compressionCopy).remoteWaiting(waiting) : '',
    status.running.length ? copyOf(compressionCopy).running(status.running.join(listSeparator())) : '',
    failed ? copyOf(compressionCopy).failed(status.failed.map((f) => `${f.path}\n${f.error}`).join('\n\n')) : '',
  ]
    .filter(Boolean)
    .join('\n')
  const failedSuffix = failed ? copyOf(compressionCopy).failedCount(failed) : ''
  if (waiting) {
    const short = copyOf(compressionCopy).preparing(media.length - waiting, media.length)
    const progress = progressOf(media.length - waiting, media.length)
    return {
      label: short,
      short,
      brief: copyOf(compressionCopy).prepare(percentText(progress)),
      progress,
      tone: 'warning',
      busy: true,
      title,
    }
  }
  const short = `${status.ready}/${status.total}${failedSuffix}`
  const progress = progressOf(status.ready, status.total)
  const brief = failed
    ? copyOf(compressionCopy).compressFailed(busy ? ` ${percentText(progress)} ·` : '', failed)
    : busy
      ? copyOf(compressionCopy).compressPercent(percentText(progress))
      : copyOf(compressionCopy).compressCount(status.ready, status.total)
  return {
    label: copyOf(compressionCopy).compressShort(short),
    short,
    brief,
    progress,
    tone: failed ? 'danger' : 'muted',
    busy,
    title,
  }
}
