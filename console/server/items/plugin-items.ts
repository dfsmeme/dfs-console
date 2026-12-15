import {
  type CitationSource,
  ItemCited,
  ItemsFound,
  type ItemsRequest,
  ItemsResolved,
  isPlace,
  type PluginManifest,
  pluginBase,
} from '@dfs/contracts'
import type { z } from 'zod'
import { askRunningPlugin } from '../plugins/ask.ts'
import { isGlobal, type PluginHost } from '../plugins/host.ts'

export const ITEMS_TIMEOUT_MS = 10_000
export const ITEMS_START_WAIT_MS = 1500

export type ItemsHost = Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire' | 'status'>
export type ItemsPlugin = ItemsHost['plugins'][number]

export type Answer<T> = { state: 'ok'; value: T } | { state: 'starting' } | { state: 'failed' }

const RESPONSES = { find: ItemsFound, resolve: ItemsResolved, cite: ItemCited }

type ResponseOf<R extends ItemsRequest> = z.infer<(typeof RESPONSES)[R['action']]>

function rankOf({ workspace }: PluginManifest) {
  return (workspace?.content ? 0 : 1000) + (workspace?.content && !workspace.order ? -1 : (workspace?.order ?? 999))
}

export class PluginItems {
  readonly #host: ItemsHost
  readonly #options: { timeoutMs: number; startWaitMs: number }

  constructor(host: ItemsHost, options: Partial<{ timeoutMs: number; startWaitMs: number }> = {}) {
    this.#host = host
    this.#options = { timeoutMs: ITEMS_TIMEOUT_MS, startWaitMs: ITEMS_START_WAIT_MS, ...options }
  }

  plugins(): ItemsPlugin[] {
    return this.#host.plugins
      .filter((plugin) => plugin.manifest.items)
      .sort((a, b) => rankOf(a.manifest) - rankOf(b.manifest))
  }

  places(source: CitationSource) {
    return this.#host.plugins.some((plugin) => isPlace(plugin.manifest, source))
  }

  base(plugin: ItemsPlugin, projectId: string) {
    return pluginBase(isGlobal(plugin) ? null : projectId, plugin.manifest.id)
  }

  async #ready(instance: string | null, id: string): Promise<'running' | 'starting' | 'failed'> {
    const before = this.#host.status(instance, id)?.state
    if (before === 'running') return 'running'
    if (before === 'failed') return 'failed'
    let timer: NodeJS.Timeout | undefined
    const waited = new Promise<'starting'>((resolve) => {
      timer = setTimeout(() => resolve('starting'), this.#options.startWaitMs)
    })
    const started = this.#host.ensureStarted(instance, id).then(
      (status) => (status?.state === 'running' ? ('running' as const) : ('failed' as const)),
      () => 'failed' as const,
    )
    const state = await Promise.race([started, waited])
    clearTimeout(timer)
    return state
  }

  async ask<R extends ItemsRequest>(plugin: ItemsPlugin, request: R): Promise<Answer<ResponseOf<R>>> {
    const { manifest } = plugin
    const instance = isGlobal(plugin) ? null : request.projectId
    const state = await this.#ready(instance, manifest.id)
    if (state !== 'running') return { state }
    if (!manifest.items) return { state: 'failed' }
    const value = await askRunningPlugin(this.#host, plugin, request.projectId, {
      path: manifest.items.path,
      body: request,
      answer: RESPONSES[request.action],
      timeoutMs: this.#options.timeoutMs,
    })
    return value === null ? { state: 'failed' } : { state: 'ok', value: value as ResponseOf<R> }
  }
}
