import { PLUGIN_OWNER_QUERY, PLUGIN_PROJECT_QUERY, type ViewParams } from '@dfs/contracts'
import { useSyncExternalStore } from 'react'
import { SECTIONS, type Section } from '../../../shared/api'

export interface View {
  section: Section
  topic: string | null
}

const SECTION = 'section'
const TOPIC = 'topic'
const NO_TOPIC = 'all'
const KEPT = [PLUGIN_PROJECT_QUERY, PLUGIN_OWNER_QUERY, 'theme']

export function readView(search: string): View {
  const params = new URLSearchParams(search)
  const topic = params.get(TOPIC) || params.get(PLUGIN_PROJECT_QUERY)
  return {
    section: SECTIONS.find((section) => section === params.get(SECTION)) ?? (params.has(TOPIC) ? 'topics' : 'leads'),
    topic: topic === NO_TOPIC ? null : topic,
  }
}

export function viewParams(view: View): ViewParams {
  return { [SECTION]: view.section, [TOPIC]: view.topic ?? NO_TOPIC }
}

export function writeView(view: View, search: string) {
  const current = new URLSearchParams(search)
  const params = new URLSearchParams()
  for (const key of KEPT) {
    const value = current.get(key)
    if (value) params.set(key, value)
  }
  for (const [key, value] of Object.entries(viewParams(view))) params.set(key, value)
  return `?${params}`
}

export function viewFromHost(params: ViewParams, current: View): View {
  const next = readView(new URLSearchParams(params).toString())
  return {
    section: params[SECTION] || params[TOPIC] ? next.section : current.section,
    topic: params[TOPIC] || params[PLUGIN_PROJECT_QUERY] ? next.topic : current.topic,
  }
}

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}

export function go(view: View, replace = false) {
  const url = `${window.location.pathname}${writeView(view, window.location.search)}`
  if (url === `${window.location.pathname}${window.location.search}`) return
  if (replace) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
  for (const listener of listeners) listener()
}

export function useView() {
  return readView(useSyncExternalStore(subscribe, () => window.location.search))
}
