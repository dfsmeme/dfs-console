import type { CacheTarget } from '@/local-cache/downloader'
import { encodePublicPath, keepPublicVersion } from '@/remotion/static-files'
import { decodePublicPath } from '@/timeline/media'
import type { FrameTimeline } from './timeline-message'

const REL_LIMIT = 1024
const REPORT_LIMIT = 2000

export interface FrameMediaPayload {
  files: [string, Blob][]
  versions: Record<string, number | string>
  original: boolean
}

export interface FrameMediaUse {
  local: string[]
  network: string[]
}

export interface FrameMediaBridge {
  pauseDownloads: (paused: boolean) => void
  payload: () => Promise<FrameMediaPayload>
  used: (use: FrameMediaUse) => void
}

export function isFrameRel(value: unknown): value is string {
  if (typeof value !== 'string' || value === '' || value.length > REL_LIMIT) return false
  return value.split('/').every((segment) => segment !== '' && !segment.startsWith('.') && !/[\\\0]/.test(segment))
}

function rels(value: unknown) {
  return Array.isArray(value) ? value.slice(0, REPORT_LIMIT).filter(isFrameRel) : []
}

export function parseFrameMediaUse(data: Record<string, unknown>): FrameMediaUse {
  return { local: rels(data.local), network: rels(data.network) }
}

export function frameRelOf(src: string | null, page: string, origin: string): string | null {
  if (!src) return null
  let url: URL
  let base: URL
  try {
    base = new URL('.', new URL(page, origin))
    url = new URL(src, base)
  } catch {
    return null
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null
  const rel = decodePublicPath(url.pathname.slice(base.pathname.length))
  return isFrameRel(rel) ? rel : null
}

export function frameTargets(timeline: FrameTimeline, page: string, origin: string): CacheTarget[] {
  const spans = new Map<string, { from: number; to: number }[]>()
  const seconds = new Map<string, number>()
  for (const clip of timeline.clips) {
    const rel = frameRelOf(clip.assetUrl, page, origin)
    if (!rel) continue
    seconds.set(rel, (seconds.get(rel) ?? 0) + Math.max(0, clip.duration))
    const from = Math.max(0, Math.floor(clip.start * timeline.fps))
    const to = Math.max(from + 1, Math.ceil((clip.start + clip.duration) * timeline.fps))
    const list = spans.get(rel) ?? []
    list.push({ from, to })
    spans.set(rel, list)
  }
  return [...spans].map(([rel, list]) => ({ path: encodePublicPath(rel), spans: list, seconds: seconds.get(rel) }))
}

export class FrameVersions {
  readonly #versions = new Map<string, number | string>()

  note(files: Readonly<Record<string, number | string>>, sourceChanged = false) {
    const changed: string[] = []
    for (const [rel, version] of Object.entries(files)) {
      const current = this.#versions.get(rel)
      if (!isFrameRel(rel) || keepPublicVersion(current, version, sourceChanged)) continue
      this.#versions.set(rel, version)
      changed.push(rel)
    }
    return changed
  }

  get(rel: string) {
    return this.#versions.get(rel) ?? null
  }

  all() {
    return Object.fromEntries(this.#versions)
  }
}
