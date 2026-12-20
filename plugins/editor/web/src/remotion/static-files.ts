import { useSyncExternalStore } from 'react'
import { appUrl } from '@/lib/app-url'
import type { MediaProject } from '../../../shared/api'

const changed = new Map<string, number | string>()
let base = ''
let names: string[] = []
let revision = 0
let lastSourceRevision = 0
const listeners = new Set<() => void>()

export function encodePublicPath(name: string) {
  return name.split('/').map(encodeURIComponent).join('/')
}

export function versionedStaticFiles(
  staticBase: string,
  versions: ReadonlyMap<string, number | string>,
  files: string[] = [],
) {
  return [...new Set([...files, ...versions.keys()])].map((name) => {
    const version = versions.get(name)
    return {
      name,
      src: `${staticBase}/${encodePublicPath(name)}${version !== undefined ? `?v=${version}` : ''}`,
      sizeInBytes: 0,
      lastModified: typeof version === 'number' ? version : 0,
    }
  })
}

function apply() {
  window.remotion_staticBase = base
  window.remotion_staticFiles = versionedStaticFiles(base, changed, names)
}

export function setStaticBase(project: MediaProject, original: boolean) {
  names = project.publicFiles ?? []
  base = appUrl(original ? project.originalStaticPath : project.staticPath)
  apply()
}

export function publicVersion(name: string) {
  return changed.get(name) ?? null
}

export function publicFileUrl(name: string) {
  const version = changed.get(name)
  return `${base}/${encodePublicPath(name)}${version === undefined ? '' : `?v=${version}`}`
}

export function keepPublicVersion(
  current: number | string | undefined,
  version: number | string,
  sourceChanged: boolean,
) {
  return current === version || (!sourceChanged && typeof current === 'string' && typeof version === 'number')
}

export function notePublicChange(files: Readonly<Record<string, number | string>>, sourceChanged = false) {
  const updated: string[] = []
  for (const [file, version] of Object.entries(files)) {
    const name = file.replace(/^\/+/, '')
    const current = changed.get(name)
    if (keepPublicVersion(current, version, sourceChanged)) continue
    changed.set(name, version)
    updated.push(name)
  }
  if (updated.length === 0) return updated
  apply()
  revision += 1
  if (sourceChanged) lastSourceRevision = revision
  for (const listener of listeners) listener()
  return updated
}

export function keepPlayingVideo(
  since: number,
  videos: Iterable<Pick<HTMLVideoElement, 'currentSrc' | 'readyState' | 'error'>>,
) {
  if (lastSourceRevision > since) return false
  for (const video of videos) {
    if (!video.error && video.readyState >= 2 && /[?&]v=(asset|editor)-/.test(video.currentSrc)) return true
  }
  return false
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function usePublicRevision() {
  return useSyncExternalStore(subscribe, () => revision)
}
