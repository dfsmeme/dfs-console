import { copyOf } from '@dfs/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  PANEL_MEDIA_CHUNK,
  PANEL_TOOLS,
  type PanelChange,
  type PanelData,
  type PanelDataView,
  type PanelImage,
  type PanelMedia,
  type PanelReply,
  type PanelViews,
} from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import type { HostLink } from './host'

export type WorkbenchReply =
  | { state: 'ready'; projects: { id: string; name: string }[]; embedOrigin: string | null }
  | { state: 'stopped'; reason?: 'by-user' | 'background-off' | 'starting' | 'failed'; message?: string }
  | { state: 'outdated' }
  | { state: 'failed'; message: string }

export type Away = Exclude<WorkbenchReply, { state: 'ready' }>

export class WorkbenchAway extends Error {
  readonly workbench: Away

  constructor(workbench: Away) {
    super(workbench.state)
    this.workbench = workbench
  }
}

const IMAGES_KEPT = 240
const IMAGES_AT_ONCE = 4

const REASON_LIMIT = 240

export const reasonOf = (error: unknown) =>
  (error instanceof Error ? error.message.trim() : '') || copyOf(codexPageCopy).unknown

export function awayReason(workbench: Away) {
  if (workbench.state === 'stopped' && workbench.reason && workbench.reason !== 'failed')
    return copyOf(codexPageCopy).asleep[workbench.reason]
  const text = 'message' in workbench ? (workbench.message ?? '').replace(/\s+/g, ' ').trim() : ''
  return text.length > REASON_LIMIT ? `${text.slice(0, REASON_LIMIT)}…` : text
}

export class PanelClient {
  readonly host: HostLink
  readonly #images = new Map<string, Promise<string>>()
  readonly #queue: (() => void)[] = []
  #running = 0

  constructor(host: HostLink) {
    this.host = host
  }

  async call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const reply = await this.host.tool<T & { workbench?: Away }>(name, args)
    if (reply.workbench) throw new WorkbenchAway(reply.workbench)
    return reply
  }

  change(project: string, change: PanelChange) {
    return this.call<PanelReply>(PANEL_TOOLS.change, { project, change })
  }

  image(args: { project: string; source: string; id?: string; at?: number }, fresh = ''): Promise<string> {
    const key = `${JSON.stringify(args)}${fresh}`
    const known = this.#images.get(key)
    if (known) return known
    const loading = this.#turn(() => this.call<PanelImage>(PANEL_TOOLS.image, args)).then(
      ({ mimeType, data }) => `data:${mimeType};base64,${data}`,
    )
    loading.catch(() => this.#images.delete(key))
    this.#images.set(key, loading)
    for (const old of this.#images.keys()) {
      if (this.#images.size <= IMAGES_KEPT) break
      this.#images.delete(old)
    }
    return loading
  }

  async media(
    args: { project: string; source: string; id: string },
    progress: (share: number) => void,
    signal: AbortSignal,
  ): Promise<Blob> {
    const parts: Uint8Array<ArrayBuffer>[] = []
    let offset = 0
    for (;;) {
      const part = await this.call<PanelMedia>(PANEL_TOOLS.media, { ...args, offset })
      signal.throwIfAborted()
      const bytes = bytesOf(part.data)
      parts.push(bytes)
      offset += bytes.length
      progress(Math.min(1, offset / part.size))
      if (offset >= part.size || bytes.length < PANEL_MEDIA_CHUNK) return new Blob(parts, { type: part.mimeType })
    }
  }

  async #turn<T>(run: () => Promise<T>): Promise<T> {
    if (this.#running >= IMAGES_AT_ONCE) await new Promise<void>((resolve) => this.#queue.push(resolve))
    this.#running += 1
    try {
      return await run()
    } finally {
      this.#running -= 1
      this.#queue.shift()?.()
    }
  }
}

export function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64)
  const bytes = new Uint8Array(text.length)
  for (let at = 0; at < text.length; at += 1) bytes[at] = text.charCodeAt(at)
  return bytes
}

export function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

export interface Loaded<V extends PanelDataView> {
  data: PanelViews[V] | null
  error: string | null
  reload: () => Promise<void>
}

export function usePanel<V extends PanelDataView>(
  client: PanelClient,
  project: string,
  view: V,
  options: {
    every: number
    onAway: (away: Away) => void
    onData?: (data: PanelViews[V]) => void
    onThread?: (thread: string | null) => void
  },
): Loaded<V> {
  const { every } = options
  const key = JSON.stringify([project, view])
  const [held, setHeld] = useState<{ key: string; stamp: string; data: PanelViews[V] } | null>(null)
  const [error, setError] = useState<{ key: string; text: string } | null>(null)
  const latest = useRef({ key, held, options })
  const missed = useRef('')
  latest.current = { ...latest.current, key, options }

  const reload = useCallback(async () => {
    const [ofProject, ofView] = JSON.parse(key) as [string, string]
    const { held: known } = latest.current
    const stamp = known?.key === key ? known.stamp : null
    try {
      const reply = await client.call<PanelData<V> & { thread: string | null }>(PANEL_TOOLS.view, {
        project: ofProject,
        view: ofView,
        stamp,
      })
      if (latest.current.key !== key) return
      latest.current.options.onThread?.(reply.thread)
      missed.current = ''
      setError(null)
      if (!reply.data) return
      const next = { key, stamp: reply.stamp, data: reply.data }
      latest.current.held = next
      setHeld(next)
      latest.current.options.onData?.(reply.data)
    } catch (problem) {
      if (latest.current.key !== key) return
      if (problem instanceof WorkbenchAway) latest.current.options.onAway(problem.workbench)
      else if (known?.key !== key || missed.current === key) setError({ key, text: reasonOf(problem) })
      missed.current = key
    }
  }, [client, key])

  useEffect(() => {
    let timer = 0
    let stopped = false
    const run = async () => {
      clearTimeout(timer)
      if (document.visibilityState !== 'hidden') await reload()
      if (!stopped) timer = window.setTimeout(run, every)
    }
    const shown = () => {
      if (document.visibilityState === 'visible') void run()
    }
    void run()
    document.addEventListener('visibilitychange', shown)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', shown)
    }
  }, [reload, every])

  return {
    data: held?.key === key ? held.data : null,
    error: error?.key === key ? error.text : null,
    reload,
  }
}
