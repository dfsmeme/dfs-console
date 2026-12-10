import { useSyncExternalStore } from 'react'
import { appUrl } from '@/lib/app-url'
import type { MediaProject } from '../../../shared/api'

const changed = new Map<string, number>()
let base = ''
let revision = 0
const listeners = new Set<() => void>()

export function encodePublicPath(name: string) {
  return name.split('/').map(encodeURIComponent).join('/')
}

export function versionedStaticFiles(staticBase: string, versions: ReadonlyMap<string, number>) {
  return [...versions].map(([name, version]) => ({
    name,
    src: `${staticBase}/${encodePublicPath(name)}?v=${version}`,
    sizeInBytes: 0,
    lastModified: version,
  }))
}

function apply() {
  window.remotion_staticBase = base
  window.remotion_staticFiles = versionedStaticFiles(base, changed)
}

export function setStaticBase(project: MediaProject, original: boolean) {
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

export function notePublicChange(files: Readonly<Record<string, number>>) {
  const updated: string[] = []
  for (const [file, version] of Object.entries(files)) {
    const name = file.replace(/^\/+/, '')
    if (changed.get(name) === version) continue
    changed.set(name, version)
    updated.push(name)
  }
  if (updated.length === 0) return updated
  apply()
  revision += 1
  for (const listener of listeners) listener()
  return updated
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
