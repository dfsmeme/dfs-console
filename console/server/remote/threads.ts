import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { copyOf, type Language } from '@dfs/contracts'
import type { ProjectSummary, ProviderId, RemoteProjectView, TurnPatch, UndoResponse } from '../../shared/api.ts'
import { remoteBridgeText } from '../agent-text/remote/bridge.ts'
import type { CodexProvider } from '../agents/codex.ts'
import type { RemoteCodexPlace } from '../agents/types.ts'
import { codexCopy } from '../copy/agents/codex.ts'
import { remoteCopy } from '../copy/remote.ts'
import { codexSelfCheckCopy } from '../copy/remote-selfcheck.ts'
import { remoteThreadsCopy } from '../copy/remote-threads.ts'
import type { AgentMcpServer } from '../plugins/agent-tools.ts'
import { ProjectError } from '../projects.ts'
import type { RemoteThreadSource, RemoteTurnChanges } from '../threads/conversations.ts'
import type { ThreadRecord } from '../threads/store.ts'
import { parseRemoteProjectId, type RemoteBridge, remoteProjectId } from './bridge.ts'
import {
  checkKey,
  failedCheck,
  readSelfCheck,
  runCodexSelfCheck,
  type SelfCheckResult,
  saveSelfCheck,
} from './codex-selfcheck.ts'
import { assertSandboxPath, checkSandbox, prepareSandboxDirectory, sandboxStamp } from './sandbox.ts'
import { delegatedPrefix } from './task-protocol.ts'
import type { RemoteUndoResult } from './writes.ts'

const SELF_CHECK_MODEL = 'gpt-6.2-sol'

export interface RemoteThreadsOptions {
  dir: string
  bridge: RemoteBridge
  servers: (threadId: string, projectId: string, language: Language) => AgentMcpServer[]
  codex: Pick<CodexProvider, 'config' | 'codexTestLogin' | 'remoteLoginProblem'>
  model?: () => string
  platform?: NodeJS.Platform
  selfCheck?: typeof runCodexSelfCheck
}

const say = () => copyOf(remoteThreadsCopy)

export class RemoteThreads implements RemoteThreadSource {
  readonly #options: RemoteThreadsOptions
  #checking: { key: string; promise: Promise<SelfCheckResult> } | null = null
  #passed: string | null = null

  constructor(options: RemoteThreadsOptions) {
    this.#options = options
  }

  summaries(projects: readonly RemoteProjectView[]): ProjectSummary[] {
    return projects.map((view) => {
      const machine = projects.some((other) => other.peerId !== view.peerId && other.peerName === view.peerName)
        ? `${view.peerName} · ${view.fingerprint}`
        : view.peerName
      const id = remoteProjectId(view.peerId, view.projectId)
      return {
        id,
        name: `${machine} / ${view.name}`,
        title: view.title ? `${machine} / ${view.title}` : null,
        dir: '',
        openedAt: null,
        problem: null,
        remote: {
          machine,
          generation: view.generation,
          closedThreads: this.#options.bridge.closedThreads(id),
          fingerprint: view.fingerprint,
          status: view.status,
          scopes: view.scopes,
        },
      }
    })
  }

  owns(projectId: string) {
    return parseRemoteProjectId(projectId) !== null
  }

  #view(projectId: string) {
    const key = parseRemoteProjectId(projectId)
    const view = key ? this.#options.bridge.project(key) : null
    if (!view) throw new ProjectError(404, say().unknown)
    return view
  }

  resolve(projectId: string) {
    const view = this.#view(projectId)
    return { id: projectId, name: `${view.peerName} / ${view.title || view.name}`, dir: this.#sessionsDir() }
  }

  #sessionsDir() {
    return join(this.#options.dir, 'sessions')
  }

  #sessionRoot(threadId: string) {
    if (!/^[a-zA-Z0-9_-]+$/.test(threadId)) throw new ProjectError(409, copyOf(remoteCopy).sandboxLink)
    return join(this.#sessionsDir(), threadId)
  }

  place(threadId: string): RemoteCodexPlace {
    const root = this.#sessionRoot(threadId)
    const place = { key: threadId, home: join(root, 'codex-home'), workDir: join(root, 'work') }
    try {
      prepareSandboxDirectory(place.home)
      prepareSandboxDirectory(place.workDir)
    } catch (error) {
      throw new ProjectError(409, (error as Error).message)
    }
    return { ...place, isolation: (executable) => this.#isolation(executable) }
  }

  servers(threadId: string, projectId: string, language: Language) {
    return this.#options.servers(threadId, projectId, language)
  }

  scopes(projectId: string) {
    const key = parseRemoteProjectId(projectId)
    const view = key && this.#options.bridge.project(key)
    const questions = key && this.#options.bridge.delegated?.canAsk(key.peerId)
    return view && { scopes: view.scopes, blockedPlugins: JSON.stringify([view.pluginIssues ?? [], !!questions]) }
  }

  instructions(projectId: string, language: Language) {
    const view = this.#view(projectId)
    return remoteBridgeText[language].instructions(
      view.peerName,
      view.title || view.name,
      view.scopes.includes('edit'),
      view.peerId.startsWith(delegatedPrefix),
    )
  }

  regranted(projectId: string, language: Language) {
    return remoteBridgeText[language].regranted(this.instructions(projectId, language))
  }

  async turnChanges(thread: ThreadRecord, turnId: string) {
    return (await this.#options.bridge.turnOp(
      thread.projectId,
      'turn.changes',
      { turn: turnId },
      thread.id,
    )) as RemoteTurnChanges
  }

  async turnPatch(thread: ThreadRecord, turnId: string, path: string): Promise<TurnPatch> {
    const result = (await this.#options.bridge.turnOp(
      thread.projectId,
      'turn.patch',
      { turn: turnId, path },
      thread.id,
    )) as {
      path: string
      patch: string
    }
    return { path: result.path, patch: result.patch, binary: false, truncated: false }
  }

  async undo(thread: ThreadRecord, turnId: string, confirmed: boolean): Promise<UndoResponse> {
    const result = (await this.#options.bridge.turnOp(
      thread.projectId,
      'turn.undo',
      { turn: turnId, confirmed },
      thread.id,
    )) as RemoteUndoResult
    if (result.ok) return result
    return { ok: false, error: result.error, conflicts: [], ...(result.confirm ? { confirm: result.confirm } : {}) }
  }

  forget(threadId: string) {
    assertSandboxPath(this.#sessionsDir())
    rmSync(this.#sessionRoot(threadId), { recursive: true, force: true })
  }

  #isolation(executable: string) {
    const { codex, platform, dir } = this.#options
    if (codex.codexTestLogin) throw new Error(copyOf(codexCopy).testLocalOnly)
    const runtime = sandboxStamp(executable, platform)
    const saved = readSelfCheck(dir)
    if (
      codex.config().executable !== executable ||
      !saved?.ok ||
      !saved.version ||
      !this.#passed ||
      this.#passed !== saved.key ||
      this.#passed !== checkKey(runtime, saved.version, this.#options.model?.() ?? SELF_CHECK_MODEL)
    )
      throw new Error(copyOf(codexCopy).remoteRuntimeChanged)
    return this.#passed
  }

  async selfCheck(force = false): Promise<SelfCheckResult> {
    const { codex, dir, platform } = this.#options
    if (codex.codexTestLogin) return failedCheck(copyOf(codexCopy).testLocalOnly)
    const config = codex.config()
    const executable = config.executable
    if (!executable) return failedCheck(say().noCodex)
    const model = this.#options.model?.() ?? SELF_CHECK_MODEL
    const home = join(dir, 'sandbox-check', 'home')
    const workDir = join(dir, 'sandbox-check', 'work')
    try {
      prepareSandboxDirectory(home)
      prepareSandboxDirectory(workDir)
      const runtime = checkSandbox({ executable, home, workDir }, platform)
      if (!runtime.ok) {
        this.#passed = null
        return failedCheck(runtime.reason)
      }
      const { stamp, version } = runtime
      const key = checkKey(stamp, version, model)
      if (this.#checking?.key === key) return this.#checking.promise
      const saved = readSelfCheck(dir)
      if (!force && saved?.key === key && saved.version === version) {
        this.#passed = saved.ok ? key : null
        return saved
      }
      this.#passed = null
      const run = this.#options.selfCheck ?? runCodexSelfCheck
      const promise: Promise<SelfCheckResult> = run({ config, dir: join(dir, 'selfcheck'), model, platform })
        .then((result) => {
          if (
            this.#checking?.promise !== promise ||
            codex.codexTestLogin ||
            codex.config().executable !== executable ||
            platform !== this.#options.platform ||
            (this.#options.model?.() ?? SELF_CHECK_MODEL) !== model ||
            stamp !== sandboxStamp(executable, platform) ||
            (result.ok && (result.version !== version || result.key !== key))
          )
            return failedCheck(copyOf(codexSelfCheckCopy).changedRuntime)
          saveSelfCheck(dir, { ...result, key, version })
          const verified = readSelfCheck(dir)
          if (verified?.key !== key || verified.version !== version)
            return failedCheck(copyOf(codexSelfCheckCopy).unavailable)
          this.#passed = verified.ok ? key : null
          return verified
        })
        .catch(() => failedCheck(copyOf(codexSelfCheckCopy).unavailable))
        .finally(() => {
          if (this.#checking?.promise === promise) this.#checking = null
        })
      this.#checking = { key, promise }
      return promise
    } catch {
      this.#passed = null
      return failedCheck(copyOf(codexSelfCheckCopy).unavailable)
    }
  }

  blocked(projectId: string, threadId?: string): string | null {
    if (this.#options.codex.codexTestLogin) return copyOf(codexCopy).testLocalOnly
    const view = this.#view(projectId)
    if (view.status === 'revoked' || (threadId && this.#options.bridge.closedThread(threadId)))
      return say().revoked(view.peerName)
    if (view.status === 'expired') return say().expired(view.peerName)
    if (view.status !== 'online') return copyOf(remoteCopy).offline(view.peerName)
    if (!view.scopes.includes('read')) return copyOf(remoteCopy).scopeMissing(copyOf(remoteCopy).scopeNames.read)
    return this.#options.codex.remoteLoginProblem()
  }

  async ready(provider: ProviderId, projectId?: string): Promise<string | null> {
    if (this.#options.codex.codexTestLogin) return copyOf(codexCopy).testLocalOnly
    if (provider !== 'codex') return say().codexOnly
    const problem = () => (projectId ? this.blocked(projectId) : this.#options.codex.remoteLoginProblem())
    const blocked = problem()
    if (blocked) return blocked
    const result = await this.selfCheck()
    if (!result.ok) return say().selfCheckFailed(result.version, result.failures.join(say().separator))
    return problem()
  }
}
