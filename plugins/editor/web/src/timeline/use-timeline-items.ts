import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Fiber } from '@/pick/fiber'
import { TimelineItemsSource } from './items-source'
import type { ScanTarget } from './scanner'

export const RESCAN_DEBOUNCE_MS = 300

export function useTimelineItems(
  target: ScanTarget,
  currentFrame: () => number,
  liveRoot: () => Fiber | null,
  active = true,
) {
  const frameRef = useRef(currentFrame)
  frameRef.current = currentFrame
  const rootRef = useRef(liveRoot)
  rootRef.current = liveRoot
  const [source] = useState(
    () =>
      new TimelineItemsSource(
        () => frameRef.current(),
        () => rootRef.current(),
      ),
  )
  const targetRef = useRef(target)
  targetRef.current = target
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scanned = useRef(false)
  const activeRef = useRef(active)
  activeRef.current = active
  const stale = useRef(false)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      source.dispose()
    },
    [source],
  )

  const { component, props, width, height, fps, durationInFrames } = target
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    if (!activeRef.current) {
      stale.current = true
      return
    }
    const delay = scanned.current ? RESCAN_DEBOUNCE_MS : 0
    scanned.current = true
    timer.current = setTimeout(() => {
      timer.current = null
      source.scan({ component, props, width, height, fps, durationInFrames })
    }, delay)
  }, [source, component, props, width, height, fps, durationInFrames])

  const rescan = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    if (!activeRef.current) {
      stale.current = true
      return
    }
    timer.current = setTimeout(() => {
      timer.current = null
      source.scan(targetRef.current)
    }, RESCAN_DEBOUNCE_MS)
  }, [source])

  useEffect(() => {
    const hot = import.meta.hot
    if (!hot) return
    hot.on('vite:afterUpdate', rescan)
    return () => hot.off('vite:afterUpdate', rescan)
  }, [rescan])

  useEffect(() => {
    if (!active || !stale.current) return
    stale.current = false
    rescan()
  }, [active, rescan])

  const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot)
  return { observe: source.observe, snapshot, elementKeysFor: source.elementKeysFor, rescan }
}
