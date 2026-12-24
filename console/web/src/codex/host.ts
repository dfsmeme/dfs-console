import type { PanelPageConfig } from '../../../shared/codex-panel'

export interface HostContext {
  theme?: string
  locale?: string
  'openai/occludingRects'?: { x: number; y: number; width: number; height: number }[] | null
  'openai/modelContext'?: unknown
  'openai/deepLink'?: { url?: string }
}

export function inSidebar(context: HostContext) {
  return context['openai/deepLink']?.url?.startsWith('/') ?? false
}

export interface ContextBlock {
  type: 'text'
  text: string
  _meta: Record<string, unknown>
}

interface ToolReply {
  isError?: boolean
  content?: { type: string; text?: string }[]
  structuredContent?: Record<string, unknown>
}

export class Refused extends Error {}

interface Waiting {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

const APP_INFO = { name: 'dfs-console', version: '2' }
const PROTOCOL = '2026-01-26'

export class HostLink {
  readonly #waiting = new Map<number, Waiting>()
  readonly #contexts = new Set<(context: HostContext) => void>()
  readonly #results = new Set<(result: Record<string, unknown>) => void>()
  readonly #navigations = new Set<(url: string) => void>()
  readonly #attachments = new Set<() => void>()
  #lastId = 0
  #attached = false

  constructor() {
    addEventListener('message', (event) => this.#receive(event))
  }

  rpc<T>(method: string, params: unknown): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.#lastId += 1
      const id = this.#lastId
      this.#waiting.set(id, { resolve: resolve as (value: unknown) => void, reject })
      parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*')
    })
  }

  async tool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const reply = await this.rpc<ToolReply>('tools/call', { name, arguments: args })
    if (reply.isError || !reply.structuredContent) {
      const text = reply.content?.find((block) => block.type === 'text')?.text ?? ''
      throw reply.structuredContent?.refused ? new Refused(text) : new Error(text)
    }
    return reply.structuredContent as T
  }

  async start(): Promise<HostContext> {
    const reply = await this.rpc<{ hostContext?: HostContext }>('ui/initialize', {
      protocolVersion: PROTOCOL,
      appInfo: APP_INFO,
      appCapabilities: { availableDisplayModes: ['fullscreen'] },
    })
    parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized' }, '*')
    const context = reply.hostContext ?? {}
    this.#attach(!!context['openai/modelContext'])
    return context
  }

  async setModelContext(content: ContextBlock[]) {
    if (!content.length && !this.#attached) return
    this.#attach(content.length > 0)
    await this.rpc('ui/update-model-context', { content })
  }

  readonly attached = () => this.#attached

  readonly onAttached = (listener: () => void) => {
    this.#attachments.add(listener)
    return () => {
      this.#attachments.delete(listener)
    }
  }

  onContext(listener: (context: HostContext) => void) {
    this.#contexts.add(listener)
    return () => this.#contexts.delete(listener)
  }

  onResult(listener: (result: Record<string, unknown>) => void) {
    this.#results.add(listener)
    return () => this.#results.delete(listener)
  }

  onNavigate(listener: (url: string) => void) {
    this.#navigations.add(listener)
    return () => this.#navigations.delete(listener)
  }

  #attach(attached: boolean) {
    if (attached === this.#attached) return
    this.#attached = attached
    for (const listen of this.#attachments) listen()
  }

  #receive({ source, data }: MessageEvent) {
    if (source !== parent || data?.jsonrpc !== '2.0') return
    const waiting = this.#waiting.get(data.id)
    if (waiting && data.method === undefined) {
      this.#waiting.delete(data.id)
      if (data.error) waiting.reject(new Error(String(data.error.message ?? '')))
      else waiting.resolve(data.result)
      return
    }
    const { params } = data
    if (data.method === 'ui/notifications/host-context-changed') {
      if (params?.['openai/modelContext'] === null) this.#attach(false)
      for (const listen of this.#contexts) listen(params ?? {})
    }
    if (data.method === 'ui/notifications/tool-result')
      for (const listen of this.#results) listen(params?.structuredContent ?? {})
    if (data.method === 'openai/notifications/navigate' && typeof params?.url === 'string')
      for (const listen of this.#navigations) listen(params.url)
  }
}

export function readConfig(text: string | null | undefined): PanelPageConfig {
  return JSON.parse(text ?? '') as PanelPageConfig
}
