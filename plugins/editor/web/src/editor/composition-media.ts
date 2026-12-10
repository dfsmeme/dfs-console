import { useEffect, useSyncExternalStore } from 'react'
import { appUrl } from '@/lib/app-url'
import type { ProjectInfo } from '../../../shared/api'
import type { ObservedElement } from '../timeline/observed'
import { publicPathsOf } from './compression'

let current: readonly string[] = []
const listeners = new Set<() => void>()

function same(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

export function setCompositionMedia(paths: readonly string[]) {
  if (same(current, paths)) return
  current = paths
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useCompositionMedia() {
  return useSyncExternalStore(subscribe, () => current)
}

export function useReportCompositionMedia(project: ProjectInfo, elements: readonly ObservedElement[]) {
  useEffect(() => {
    const bases = [appUrl(project.staticPath), appUrl(project.originalStaticPath)]
    const sources = elements.map((observed) => observed.element.src)
    setCompositionMedia(publicPathsOf(sources, bases, window.location.origin))
  }, [project, elements])
  useEffect(() => () => setCompositionMedia([]), [])
}
