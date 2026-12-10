import type { StoryboardPanelBrief } from '@dfs/contracts'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { appUrl } from '@/lib/app-url'
import { useHostVisible } from '@/lib/host'
import { PANELS_POLL_MS, type PanelsResponse } from '../../../shared/panels'
import { type CodeSpan, matchPanels, type PanelSpan } from './panels'

let panels: StoryboardPanelBrief[] | null = null
let text = 'null'
let stopped = false
let timer: ReturnType<typeof setTimeout> | null = null
let polling = 0
let busy = false
const listeners = new Set<() => void>()

function publish(next: StoryboardPanelBrief[] | null) {
  const nextText = JSON.stringify(next)
  if (nextText === text) return
  text = nextText
  panels = next
  for (const listener of listeners) listener()
}

async function poll() {
  timer = null
  busy = true
  try {
    const res = await fetch(appUrl('api/panels'), { cache: 'no-store' })
    const body = (await res.json()) as PanelsResponse
    if (body.ok) publish(body.panels)
    else {
      publish(null)
      stopped = !body.retry
    }
  } catch {
    publish(null)
  }
  busy = false
  if (polling > 0 && !stopped && timer === null) timer = setTimeout(poll, PANELS_POLL_MS)
}

function startPolling() {
  polling += 1
  if (polling === 1 && !stopped && timer === null && !busy) void poll()
  return () => {
    polling -= 1
    if (polling > 0 || timer === null) return
    clearTimeout(timer)
    timer = null
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useStoryboardPanels() {
  const visible = useHostVisible()
  useEffect(() => (visible ? startPolling() : undefined), [visible])
  return useSyncExternalStore(subscribe, () => panels)
}

export function usePanelSpans(code: readonly CodeSpan[]): PanelSpan[] {
  const briefs = useStoryboardPanels()
  return useMemo(() => matchPanels(code, briefs), [code, briefs])
}
