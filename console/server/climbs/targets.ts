import {
  AGENT_LANGUAGE_HEADER,
  type ClimbCaptureRequest,
  ClimbCaptureResponse,
  type ClimbDeclaration,
  ClimbScopeResponse,
  copyOf,
  type Language,
  type LocalizedText,
  localized,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  pluginBase,
} from '@dfs/contracts'
import { climbTargetsCopy } from '../copy/climbs/targets.ts'
import type { PluginHost } from '../plugins/host.ts'

export const CLIMB_SCOPE_TIMEOUT_MS = 30_000
export const CLIMB_CAPTURE_TIMEOUT_MS = 90_000

export interface ClimbTarget {
  plugin: string
  pluginName: LocalizedText
  declaration: ClimbDeclaration
}

export class ClimbTargetError extends Error {}

export interface ClimbTargetSource {
  list(): ClimbTarget[]
  find(target: string): ClimbTarget | null
  scope(projectId: string, target: ClimbTarget, language?: Language): Promise<ClimbScopeResponse>
  capture(
    projectId: string,
    target: ClimbTarget,
    request: ClimbCaptureRequest,
    signal?: AbortSignal,
    language?: Language,
  ): Promise<ClimbCaptureResponse>
}

type Host = Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>

export class PluginClimbTargets implements ClimbTargetSource {
  readonly #host: Host

  constructor(host: Host) {
    this.#host = host
  }

  list(): ClimbTarget[] {
    return [...this.#host.plugins.values()].flatMap((plugin) =>
      plugin.manifest.climb && plugin.manifest.scope === 'project'
        ? [{ plugin: plugin.manifest.id, pluginName: plugin.manifest.name, declaration: plugin.manifest.climb }]
        : [],
    )
  }

  find(target: string) {
    return this.list().find((each) => each.declaration.target === target) ?? null
  }

  async #call(
    projectId: string,
    target: ClimbTarget,
    path: string,
    init: RequestInit,
    timeoutMs: number,
    signal?: AbortSignal,
    language: Language = 'zh',
  ) {
    const status = await this.#host.ensureStarted(projectId, target.plugin).catch(() => undefined)
    const reached = status?.state === 'running' ? this.#host.acquire(projectId, target.plugin) : undefined
    if (!reached)
      throw new ClimbTargetError(
        copyOf(climbTargetsCopy).notStarted(
          localized(target.pluginName),
          status?.reason ? copyOf(climbTargetsCopy).reason(status.reason) : '',
        ),
      )
    let res: Response
    try {
      res = await fetch(`http://127.0.0.1:${reached.port}${pluginBase(projectId, target.plugin)}${path}`, {
        ...init,
        headers: {
          [PLUGIN_TOKEN_HEADER]: reached.token,
          [PLUGIN_PROJECT_HEADER]: projectId,
          [AGENT_LANGUAGE_HEADER]: language,
          'content-type': 'application/json',
        },
        signal: signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]) : AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const timedOut = (error as Error).name === 'TimeoutError'
      throw new ClimbTargetError(
        timedOut
          ? copyOf(climbTargetsCopy).slow(localized(target.pluginName))
          : copyOf(climbTargetsCopy).unreachable(localized(target.pluginName)),
      )
    }
    const body = await res.json().catch(() => null)
    if (!res.ok) {
      const reason = body && typeof body === 'object' && 'error' in body ? String(body.error) : `HTTP ${res.status}`
      throw new ClimbTargetError(copyOf(climbTargetsCopy).refused(localized(target.pluginName), reason))
    }
    return body
  }

  async scope(projectId: string, target: ClimbTarget, language: Language = 'zh') {
    const body = await this.#call(
      projectId,
      target,
      target.declaration.scope,
      { method: 'GET' },
      CLIMB_SCOPE_TIMEOUT_MS,
      undefined,
      language,
    )
    const parsed = ClimbScopeResponse.safeParse(body)
    if (!parsed.success) throw new ClimbTargetError(copyOf(climbTargetsCopy).badScope(localized(target.pluginName)))
    return parsed.data
  }

  async capture(
    projectId: string,
    target: ClimbTarget,
    request: ClimbCaptureRequest,
    signal?: AbortSignal,
    language: Language = 'zh',
  ) {
    const body = await this.#call(
      projectId,
      target,
      target.declaration.capture,
      { method: 'POST', body: JSON.stringify(request) },
      CLIMB_CAPTURE_TIMEOUT_MS,
      signal,
      language,
    )
    const parsed = ClimbCaptureResponse.safeParse(body)
    if (!parsed.success) throw new ClimbTargetError(copyOf(climbTargetsCopy).badCapture(localized(target.pluginName)))
    return parsed.data
  }
}
