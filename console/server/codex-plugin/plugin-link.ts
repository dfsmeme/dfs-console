import {
  AGENT_LANGUAGE_HEADER,
  ambientLanguage,
  copyOf,
  localized,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  pluginBase,
} from '@dfs/contracts'
import { z } from 'zod'
import { codexPanelCopy } from '../copy/codex-panel.ts'
import { isGlobal, type PluginHost } from '../plugins/host.ts'

const READ_TIMEOUT_MS = 60_000
const say = () => copyOf(codexPanelCopy)

export interface PanelSource {
  host: Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>
  projects: () => { id: string }[]
}

export class PluginLink {
  readonly #source: PanelSource

  constructor(source: PanelSource) {
    this.#source = source
  }

  requireProject(project: string) {
    if (!this.#source.projects().some(({ id }) => id === project)) throw new Error(say().noProject)
  }

  async target(project: string | null, pluginId: string) {
    const plugin = this.#source.host.plugins.find((candidate) => candidate.manifest.id === pluginId)
    if (!plugin) throw new Error(say().noPlugin(pluginId))
    const instance = isGlobal(plugin) ? null : project
    if (!isGlobal(plugin) && instance === null) throw new Error(say().noProject)
    const name = localized(plugin.manifest.name)
    const status = await this.#source.host.ensureStarted(instance, pluginId)
    const target = status?.state === 'running' ? this.#source.host.acquire(instance, pluginId) : undefined
    if (!target) throw new Error(say().notRunning(name))
    return {
      name,
      origin: `127.0.0.1:${target.port}`,
      base: pluginBase(instance, pluginId),
      headers: {
        [PLUGIN_TOKEN_HEADER]: target.token,
        ...(project === null ? {} : { [PLUGIN_PROJECT_HEADER]: project }),
        [AGENT_LANGUAGE_HEADER]: ambientLanguage(),
      },
    }
  }

  async fetch(project: string | null, pluginId: string, path: string, init: RequestInit = {}, signal?: AbortSignal) {
    const { name, origin, base, headers } = await this.target(project, pluginId)
    const timeout = AbortSignal.timeout(READ_TIMEOUT_MS)
    const response = await fetch(`http://${origin}${base}${path}`, {
      ...init,
      redirect: 'manual',
      headers: { ...Object.fromEntries(new Headers(init.headers)), ...headers },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    return { response, name }
  }

  async json<T extends z.ZodType>(
    schema: T,
    project: string | null,
    pluginId: string,
    path: string,
    options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
  ): Promise<z.output<T>> {
    const { response, name } = await this.fetch(
      project,
      pluginId,
      path,
      options.body === undefined
        ? { method: options.method }
        : {
            method: options.method,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(options.body),
          },
      options.signal,
    )
    const text = await response.text()
    if (!response.ok) {
      const reason = z.object({ error: z.string() }).safeParse(jsonOf(text))
      throw new Error(say().failed(name, reason.success ? reason.data.error : response.status))
    }
    const parsed = schema.safeParse(jsonOf(text))
    if (!parsed.success) throw new Error(say().failed(name, z.prettifyError(parsed.error).slice(0, 200)))
    return parsed.data
  }
}

export function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
