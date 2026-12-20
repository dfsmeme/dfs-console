import {
  ASSETS_PLUGIN_ID,
  copyOf,
  type LocalizedText,
  localized,
  PLUGIN_TOKEN_HEADER,
  PROJECT_DELETE_HEADER,
  ProjectDeleteReport,
  type ProjectDeleteRequest,
  type ProjectId,
  pluginBase,
} from '@dfs/contracts'
import { projectDeleteCopy } from '../copy/plugins/project-delete.ts'
import { isGlobal, type PluginHost, type PluginTarget } from './host.ts'

export const PROJECT_DELETE_TIMEOUT_MS = 60_000

export interface PluginDeleteReport {
  plugin: string
  name: LocalizedText
  global: boolean
  report: ProjectDeleteReport | null
  error: string | null
}

export interface DeleteTarget {
  id: ProjectId
  dir: string
  opens: boolean
  prepareOnly?: boolean
}

export interface PluginDeleteSource {
  ask(
    project: DeleteTarget,
    action: ProjectDeleteRequest['action'],
    only?: ReadonlySet<string>,
  ): Promise<PluginDeleteReport[]>
}

type DeleteHost = Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire' | 'stop' | 'launchDeleteOnly'>
type Plugin = DeleteHost['plugins'][number]
type Reached = { target: PluginTarget; release: () => Promise<void> } | { error: string }

const keep = async () => {}

export class PluginProjectDelete implements PluginDeleteSource {
  readonly #host: DeleteHost
  readonly #timeoutMs: number

  constructor(host: DeleteHost, timeoutMs = PROJECT_DELETE_TIMEOUT_MS) {
    this.#host = host
    this.#timeoutMs = timeoutMs
  }

  async #running(instance: string | null, plugin: Plugin) {
    const status = await this.#host.ensureStarted(instance, plugin.manifest.id).catch(() => undefined)
    const target = status?.state === 'running' ? this.#host.acquire(instance, plugin.manifest.id) : undefined
    return { target, reason: status?.reason ?? null }
  }

  async #reach(plugin: Plugin, project: DeleteTarget): Promise<Reached> {
    const { manifest } = plugin
    if (isGlobal(plugin)) {
      const { target, reason } = await this.#running(null, plugin)
      return target
        ? { target, release: keep }
        : {
            error: copyOf(projectDeleteCopy).notStarted(
              localized(manifest.name),
              reason ? copyOf(projectDeleteCopy).reason(reason) : '',
            ),
          }
    }
    if (project.opens) {
      const { target } = await this.#running(project.id, plugin)
      if (target) return { target, release: keep }
    }
    await this.#host.stop(project.id, manifest.id)
    const launched = await this.#host.launchDeleteOnly(project.id, manifest.id, project.dir)
    if (!launched.ok)
      return { error: copyOf(projectDeleteCopy).notStartedReason(localized(manifest.name), launched.reason) }
    return { target: launched.target, release: launched.stop }
  }

  async #ask(
    plugin: Plugin,
    project: DeleteTarget,
    action: ProjectDeleteRequest['action'],
  ): Promise<PluginDeleteReport> {
    const { manifest } = plugin
    const global = isGlobal(plugin)
    const base = { plugin: manifest.id, name: manifest.name, global }
    const reached = await this.#reach(plugin, project)
    if ('error' in reached) return { ...base, report: null, error: reached.error }
    const request: ProjectDeleteRequest = { projectId: project.id, action }
    if (manifest.id === ASSETS_PLUGIN_ID) {
      request.projectDir = project.dir
      if (project.prepareOnly) request.prepareOnly = true
    }
    try {
      const res = await fetch(
        `http://127.0.0.1:${reached.target.port}${pluginBase(global ? null : project.id, manifest.id)}${manifest.projectDelete}`,
        {
          method: 'POST',
          headers: {
            [PLUGIN_TOKEN_HEADER]: reached.target.token,
            [PROJECT_DELETE_HEADER]: '1',
            'content-type': 'application/json',
          },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(this.#timeoutMs),
        },
      )
      if (!res.ok) {
        await res.body?.cancel().catch(() => {})
        return {
          ...base,
          report: null,
          error: copyOf(projectDeleteCopy).returned(localized(manifest.name), res.status),
        }
      }
      const parsed = ProjectDeleteReport.safeParse(await res.json().catch(() => null))
      if (!parsed.success)
        return { ...base, report: null, error: copyOf(projectDeleteCopy).badFormat(localized(manifest.name)) }
      return { ...base, report: parsed.data, error: null }
    } catch (error) {
      const timedOut = (error as Error).name === 'TimeoutError'
      return {
        ...base,
        report: null,
        error: timedOut
          ? copyOf(projectDeleteCopy).slow(localized(manifest.name))
          : copyOf(projectDeleteCopy).unreachable(localized(manifest.name)),
      }
    } finally {
      await reached.release()
    }
  }

  async ask(project: DeleteTarget, action: ProjectDeleteRequest['action'], only?: ReadonlySet<string>) {
    const plugins = this.#host.plugins.filter(
      (plugin) => plugin.manifest.projectDelete !== undefined && (!only || only.has(plugin.manifest.id)),
    )
    const assets = plugins.find((plugin) => plugin.manifest.id === ASSETS_PLUGIN_ID)
    if (action === 'apply' && assets) {
      const result = await this.#ask(assets, project, action)
      if (!result.report || result.report.blocked) return [result]
      const rest = await Promise.all(
        plugins.filter((plugin) => plugin !== assets).map((plugin) => this.#ask(plugin, project, action)),
      )
      return [result, ...rest]
    }
    return Promise.all(plugins.map((plugin) => this.#ask(plugin, project, action)))
  }
}
