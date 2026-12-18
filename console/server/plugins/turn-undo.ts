import {
  AGENT_LANGUAGE_HEADER,
  copyOf,
  type Language,
  type LocalizedText,
  localized,
  PLUGIN_TOKEN_HEADER,
  pluginBase,
  TurnUndoReport,
  type TurnUndoRequest,
} from '@dfs/contracts'
import { turnUndoCopy } from '../copy/plugins/turn-undo.ts'
import { isGlobal, type PluginHost } from './host.ts'

export const TURN_UNDO_TIMEOUT_MS = 15_000

export interface PluginTurnReport {
  plugin: string
  name: LocalizedText
  report: TurnUndoReport | null
  error: string | null
}

export interface PluginTurnSource {
  describe(projectId: string, threadId: string, turnId: string): Promise<PluginTurnReport[]>
  check(projectId: string, threadId: string, turnId: string, plugins: readonly string[]): Promise<PluginTurnReport[]>
  apply(
    projectId: string,
    threadId: string,
    turnId: string,
    plugins: readonly string[],
    recheck?: () => void,
  ): Promise<PluginTurnReport[]>
}

type UndoHost = Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>

export class PluginTurnUndo implements PluginTurnSource {
  readonly #host: UndoHost
  readonly #timeoutMs: number
  languageOf: (threadId: string) => Language = () => 'zh'

  constructor(host: UndoHost, timeoutMs = TURN_UNDO_TIMEOUT_MS) {
    this.#host = host
    this.#timeoutMs = timeoutMs
  }

  #plugins() {
    return this.#host.plugins.filter((plugin) => plugin.manifest.turnUndo !== undefined)
  }

  async #ask(
    projectId: string,
    plugin: UndoHost['plugins'][number],
    request: TurnUndoRequest,
    start: boolean,
    recheck?: () => void,
  ): Promise<PluginTurnReport | null> {
    const { manifest } = plugin
    const instance = isGlobal(plugin) ? null : projectId
    const base = { plugin: manifest.id, name: manifest.name }
    if (start) {
      const status = await this.#host.ensureStarted(instance, manifest.id).catch(() => undefined)
      if (status?.state !== 'running')
        return { ...base, report: null, error: copyOf(turnUndoCopy).notRunning(localized(manifest.name)) }
    }
    recheck?.()
    const target = this.#host.acquire(instance, manifest.id)
    if (!target)
      return start ? { ...base, report: null, error: copyOf(turnUndoCopy).notRunning(localized(manifest.name)) } : null
    try {
      const res = await fetch(
        `http://127.0.0.1:${target.port}${pluginBase(instance, manifest.id)}${manifest.turnUndo}`,
        {
          method: 'POST',
          headers: {
            [PLUGIN_TOKEN_HEADER]: target.token,
            [AGENT_LANGUAGE_HEADER]: this.languageOf(request.threadId),
            'content-type': 'application/json',
          },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(this.#timeoutMs),
        },
      )
      if (!res.ok) {
        await res.body?.cancel().catch(() => {})
        return { ...base, report: null, error: copyOf(turnUndoCopy).returned(localized(manifest.name), res.status) }
      }
      const parsed = TurnUndoReport.safeParse(await res.json().catch(() => null))
      if (!parsed.success)
        return { ...base, report: null, error: copyOf(turnUndoCopy).badFormat(localized(manifest.name)) }
      return { ...base, report: parsed.data, error: null }
    } catch (error) {
      const timedOut = (error as Error).name === 'TimeoutError'
      return {
        ...base,
        report: null,
        error: timedOut
          ? copyOf(turnUndoCopy).slow(localized(manifest.name))
          : copyOf(turnUndoCopy).unreachable(localized(manifest.name)),
      }
    }
  }

  async #each(
    projectId: string,
    request: TurnUndoRequest,
    started: readonly string[] | null,
  ): Promise<PluginTurnReport[]> {
    const answers = await Promise.all(
      this.#plugins().map((plugin) =>
        this.#ask(projectId, plugin, request, started?.includes(plugin.manifest.id) ?? false),
      ),
    )
    return answers.filter((answer): answer is PluginTurnReport => answer !== null)
  }

  describe(projectId: string, threadId: string, turnId: string) {
    return this.#each(projectId, { threadId, turnId, action: 'check', confirmed: false }, null)
  }

  check(projectId: string, threadId: string, turnId: string, plugins: readonly string[]) {
    return this.#each(projectId, { threadId, turnId, action: 'check', confirmed: false }, plugins)
  }

  async apply(projectId: string, threadId: string, turnId: string, plugins: readonly string[], recheck?: () => void) {
    const chosen = this.#plugins().filter((plugin) => plugins.includes(plugin.manifest.id))
    const answers = await Promise.all(
      chosen.map((plugin) =>
        this.#ask(projectId, plugin, { threadId, turnId, action: 'apply', confirmed: true }, true, recheck),
      ),
    )
    return answers.filter((answer): answer is PluginTurnReport => answer !== null)
  }
}
