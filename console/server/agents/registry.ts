import { copyOf, localized, withDetail } from '@dfs/contracts'
import type {
  ConsoleEvent,
  ProviderId,
  ProviderStatus,
  ProviderUpdateState,
  ProviderVersionAdvisory,
  UpdateProviderResponse,
} from '../../shared/api.ts'
import { registryCopy } from '../copy/agents/registry.ts'
import { readVersion } from './env.ts'
import {
  INSTALL_METHOD_NAMES,
  installPaths,
  LatestVersions,
  resolveUpdatePlan,
  type UpdateChannel,
  type UpdatePlan,
  versionAdvisory,
} from './maintenance.ts'
import type { AgentProvider } from './types.ts'
import { commandOutput, failureMessage, runUpdateCommand } from './updates.ts'

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  pi: 'Pi',
}

export function disabledProblem(provider: ProviderId) {
  return copyOf(registryCopy).disabled(PROVIDER_NAMES[provider])
}

type UpdateTarget = Pick<ProviderStatus, 'executable' | 'version'>

export interface ProviderRegistryOptions {
  providers: AgentProvider[]
  enabled?: (provider: ProviderId) => boolean
  channel?: (provider: ProviderId) => UpdateChannel
  bump?: (provider: ProviderId) => void
  publish?: (event: ConsoleEvent) => void
  latest?: LatestVersions
  updateTimeoutMs?: number
  now?: () => number
}

export class ProviderRegistry {
  readonly #providers: Map<ProviderId, AgentProvider>
  readonly #enabled: (provider: ProviderId) => boolean
  readonly #channel: (provider: ProviderId) => UpdateChannel
  readonly #bump: (provider: ProviderId) => void
  readonly #publish: (event: ConsoleEvent) => void
  readonly #latest: LatestVersions
  readonly #updateTimeoutMs: number | undefined
  readonly #now: () => number
  readonly #updates = new Map<ProviderId, ProviderUpdateState>()
  readonly #updated = new Map<ProviderId, UpdateTarget>()
  #generation = 0
  readonly #disabledAt = new Map<ProviderId, number>()
  readonly #known = new Map<ProviderId, ProviderStatus>()
  readonly #running = new Set<ProviderId>()

  constructor(options: ProviderRegistryOptions) {
    this.#providers = new Map(options.providers.map((provider) => [provider.id, provider]))
    this.#enabled = options.enabled ?? (() => true)
    this.#channel = options.channel ?? (() => 'latest')
    this.#bump = options.bump ?? (() => {})
    this.#publish = options.publish ?? (() => {})
    this.#latest = options.latest ?? new LatestVersions()
    this.#updateTimeoutMs = options.updateTimeoutMs
    this.#now = options.now ?? Date.now
  }

  enabled(provider: ProviderId) {
    return this.#enabled(provider)
  }

  guard(provider: ProviderId) {
    const generation = this.#disabledAt.get(provider)
    return () => {
      if (!this.#enabled(provider) || generation !== this.#disabledAt.get(provider))
        throw new Error(disabledProblem(provider))
    }
  }

  async list(options: { refresh?: boolean } = {}) {
    for (;;) {
      const generation = this.#generation
      const statuses = await Promise.all(
        [...this.#providers.values()].map((provider) => this.#status(provider, generation, options.refresh)),
      )
      if (generation === this.#generation) return statuses
    }
  }

  async #status(provider: AgentProvider, generation: number, refresh = false): Promise<ProviderStatus> {
    let update = this.#updates.get(provider.id) ?? null
    if (!this.#enabled(provider.id)) {
      const known = this.#known.get(provider.id)
      return {
        id: provider.id,
        name: PROVIDER_NAMES[provider.id],
        installed: known?.installed ?? false,
        executable: known?.executable ?? null,
        version: known?.version ?? null,
        loggedIn: false,
        account: null,
        models: known?.models ?? [],
        defaultModel: known?.defaultModel ?? null,
        checkedAt: known?.checkedAt ?? this.#now(),
        advisory: null,
        enabled: false,
        ...(provider.localCodex ? { codexLocal: { selected: !!provider.localSelected, status: null } } : {}),
        ...(provider.codexTestLogin ? { codexTestLogin: true } : {}),
        problem: disabledProblem(provider.id),
        update,
      }
    }
    let status: ProviderStatus
    try {
      status = await provider.status({ refresh })
    } catch (error) {
      return {
        id: provider.id,
        name: PROVIDER_NAMES[provider.id],
        enabled: true,
        installed: false,
        executable: null,
        version: null,
        loggedIn: false,
        account: null,
        models: [],
        defaultModel: null,
        checkedAt: this.#now(),
        advisory: null,
        ...(provider.localCodex ? { codexLocal: { selected: !!provider.localSelected, status: null } } : {}),
        problem: (error as Error).message,
        update: update?.status === 'running' ? update : null,
      }
    }
    if (generation !== this.#generation) return status
    if (this.#outdated(provider.id, status)) update = null
    const advisory = await this.#advise(provider, status, refresh).catch(() => null)
    const full: ProviderStatus = { ...status, enabled: true, advisory, update }
    if (generation === this.#generation) this.#known.set(provider.id, full)
    return full
  }

  #outdated(id: ProviderId, { executable, version }: UpdateTarget) {
    const target = this.#updated.get(id)
    if (!target || (executable === target.executable && (!version || version === target.version))) return false
    this.#updated.delete(id)
    this.#updates.delete(id)
    return true
  }

  async #plan(provider: AgentProvider, executable: string): Promise<UpdatePlan> {
    const env = provider.config().env
    const paths = installPaths(executable)
    const channel = this.#channel(provider.id)
    const plan = resolveUpdatePlan({ provider: provider.id, paths, env, channel })
    if (plan.method !== 'pnpm') return plan
    const pnpmVersion = await readVersion('pnpm', env, 10_000)
    return resolveUpdatePlan({ provider: provider.id, paths, env, channel, pnpmVersion })
  }

  async #advise(
    provider: AgentProvider,
    status: ProviderStatus,
    refresh: boolean,
  ): Promise<ProviderVersionAdvisory | null> {
    if (!status.executable) return null
    if (provider.advise) return provider.advise(status)
    const plan = await this.#plan(provider, status.executable)
    if (!this.#enabled(provider.id)) return null
    const latest = await this.#latest.get(plan.latest, { fresh: refresh })
    return versionAdvisory(plan, status.version, latest)
  }

  async refresh(options: { refresh?: boolean } = {}) {
    const generation = this.#generation
    const providers = await this.list(options)
    if (generation === this.#generation) this.#publish({ type: 'providers', providers })
    return providers
  }

  relabel() {
    this.#generation++
    for (const provider of this.#providers.values()) provider.invalidate()
    void this.refresh().catch(() => {})
  }

  changed(provider: ProviderId) {
    this.#generation++
    if (!this.#enabled(provider)) this.#disabledAt.set(provider, this.#generation)
    this.#providers.get(provider)?.invalidate()
    void this.refresh().catch(() => {})
  }

  #setUpdate(provider: ProviderId, state: ProviderUpdateState) {
    this.#updates.set(provider, state)
    void this.refresh().catch(() => {})
  }

  isUpdating(provider: ProviderId) {
    return this.#running.has(provider)
  }

  async update(id: ProviderId): Promise<UpdateProviderResponse> {
    const provider = this.#providers.get(id)
    if (!provider) return { ok: false, error: copyOf(registryCopy).noProvider }
    if (!this.#enabled(id)) return { ok: false, error: disabledProblem(id) }
    if (this.#running.has(id)) return { ok: false, error: copyOf(registryCopy).updating(PROVIDER_NAMES[id]) }
    this.#running.add(id)
    try {
      const check = this.guard(id)
      const status = await provider.status()
      check()
      if (!status.executable) {
        this.#running.delete(id)
        return { ok: false, error: status.problem ?? copyOf(registryCopy).notInstalled(id) }
      }
      const custom = provider.updatePlan?.(status)
      if (custom?.automatic && custom.command) {
        void this.#run(provider, custom, status)
        return { ok: true }
      }
      const own = provider.advise?.(status)
      if (own !== undefined) {
        this.#running.delete(id)
        return {
          ok: false,
          error: own?.command
            ? copyOf(registryCopy).runToUpdate(own.command, PROVIDER_NAMES[id])
            : copyOf(registryCopy).updateWithTool(PROVIDER_NAMES[id]),
        }
      }
      const plan = await this.#plan(provider, status.executable)
      check()
      if (!plan.automatic || !plan.command) {
        this.#running.delete(id)
        return {
          ok: false,
          error: plan.display
            ? copyOf(registryCopy).installedWith(
                PROVIDER_NAMES[id],
                localized(INSTALL_METHOD_NAMES[plan.method]),
                plan.display,
              )
            : copyOf(registryCopy).unknownMethod(PROVIDER_NAMES[id]),
        }
      }
      void this.#run(provider, plan, status)
      return { ok: true }
    } catch (error) {
      this.#running.delete(id)
      return { ok: false, error: (error as Error).message }
    }
  }

  async #run(provider: AgentProvider, plan: UpdatePlan, before: UpdateTarget) {
    const id = provider.id
    const command = plan.command as NonNullable<UpdatePlan['command']>
    const startedAt = this.#now()
    const running = (message: string): ProviderUpdateState => ({
      status: 'running',
      message,
      output: null,
      startedAt,
      finishedAt: null,
    })
    this.#updated.delete(id)
    this.#setUpdate(id, running(copyOf(registryCopy).running(plan.display)))
    try {
      const result = await runUpdateCommand(command, {
        ...(this.#updateTimeoutMs ? { timeoutMs: this.#updateTimeoutMs } : {}),
        onProgress: (line) => this.#setUpdate(id, running(line)),
      })
      const output = commandOutput(result)
      if (result.timedOut || result.exitCode !== 0) {
        this.#updated.set(id, before)
        this.#setUpdate(id, {
          status: 'failed',
          message: failureMessage(result),
          output,
          startedAt,
          finishedAt: this.#now(),
        })
        return
      }
      this.#updates.set(id, running(copyOf(registryCopy).checkingVersion))
      provider.invalidate()
      if (!this.#enabled(id)) throw new Error(disabledProblem(id))
      const after = await provider.status({ refresh: true })
      const changed = Boolean(after.version && after.version !== before.version)
      if (changed) this.#bump(id)
      provider.invalidate()
      this.#updated.set(id, after)
      this.#setUpdate(id, {
        status: changed ? 'succeeded' : 'unchanged',
        message: changed ? copyOf(registryCopy).updated(after.version) : copyOf(registryCopy).unchanged,
        output,
        startedAt,
        finishedAt: this.#now(),
      })
    } catch (error) {
      this.#updated.set(id, before)
      this.#setUpdate(id, {
        status: 'failed',
        message: withDetail(copyOf(registryCopy).updateFailed, (error as Error).message),
        output: null,
        startedAt,
        finishedAt: this.#now(),
      })
    } finally {
      this.#running.delete(id)
    }
  }
}
