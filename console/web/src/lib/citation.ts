import { CITE, type HostMessage } from '@dfs/contracts'
import { createContext } from 'react'

export function citationRegistry() {
  const entries = new Map<string, () => void>()
  const listeners = new Set<() => void>()
  let sequence = 0
  function changed() {
    for (const listener of listeners) listener()
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    get(tab: string | null) {
      return tab ? (entries.get(tab) ?? null) : null
    },
    register(tab: string, registration: string, post: (message: HostMessage) => void) {
      const cite = () => {
        if (entries.get(tab) === cite) post({ method: CITE, params: { registration, sequence: ++sequence } })
      }
      entries.set(tab, cite)
      changed()
      return () => {
        if (entries.get(tab) !== cite) return
        entries.delete(tab)
        changed()
      }
    },
  }
}
export const CitationRegistryContext = createContext<ReturnType<typeof citationRegistry> | null>(null)
export const SourceOpenedContext = createContext<(() => void) | null>(null)
export const CiteContext = createContext<(() => void) | null>(null)
