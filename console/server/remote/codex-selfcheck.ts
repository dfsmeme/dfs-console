import { createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { CODEX_REMOTE_CONFIG, CodexProvider, CodexSession } from '../agents/codex.ts'
import { type CodexProcess, processReleased, spawnAppServer } from '../agents/codex-rpc.ts'
import { withTimeout } from '../agents/env.ts'
import type { CodexConfig } from '../agents/session-config.ts'
import type { AgentSink, RemoteCodexPlace, TurnOutcome } from '../agents/types.ts'
import { codexSelfCheckCopy } from '../copy/remote-selfcheck.ts'
import { MockModel } from './mock-model.ts'
import {
  assertSandboxPath,
  checkSandbox,
  prepareSandboxDirectory,
  probePath,
  probeSandbox,
  sandboxStamp,
} from './sandbox.ts'

export const SELF_CHECK_FILE = 'codex-selfcheck.json'

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const TURN_TIMEOUT_MS = 120_000
const EXIT_TIMEOUT_MS = 20_000

export interface SelfCheckResult {
  version: string | null
  ok: boolean
  failures: string[]
  probes: string[]
  checkedAt: number
  key?: string
}

export const CHECK_PHASES = ['sandbox', 'start', 'resume', 'fork', 'reconnect', 'projectCwd'] as const
const say = () => copyOf(codexSelfCheckCopy)

function shellSnapshots(home: string) {
  try {
    return readdirSync(join(home, 'shell_snapshots')).length
  } catch {
    return 0
  }
}

function sha(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function mockArgs(url: string) {
  return ['mock', 'mock_fork'].flatMap((id) =>
    [
      `model_providers.${id}.name="${id}"`,
      `model_providers.${id}.base_url="${url}"`,
      `model_providers.${id}.wire_api="responses"`,
      `model_providers.${id}.requires_openai_auth=false`,
      `model_providers.${id}.request_max_retries=0`,
      `model_providers.${id}.stream_max_retries=0`,
      `model_providers.${id}.supports_websockets=false`,
    ].flatMap((value) => ['-c', value]),
  )
}

function sinkFor(notices: string[], onEnd: (outcome: TurnOutcome) => void): AgentSink {
  return {
    item: (_id, item) => {
      if (item.type === 'notice' && item.tone === 'error') notices.push(item.text)
    },
    image: () => null,
    approval: async () => ({ decision: 'decline', feedback: null }),
    providerSession: () => {},
    turnEnded: onEnd,
  }
}

export function checkKey(stamp: string, version: string, model: string) {
  return createHash('sha256')
    .update(JSON.stringify(['0206-v2', stamp, version, model, CHECK_PHASES, CODEX_REMOTE_CONFIG]))
    .digest('hex')
}

export function failedCheck(reason: string, version: string | null = null): SelfCheckResult {
  return { version, ok: false, failures: [reason], probes: [], checkedAt: Date.now() }
}

export async function runCodexSelfCheck(options: {
  config: CodexConfig
  dir: string
  model: string
  platform?: NodeJS.Platform
}): Promise<SelfCheckResult> {
  const executable = options.config.executable
  if (!executable) return failedCheck(say().noCodex)
  let root: string
  try {
    prepareSandboxDirectory(options.dir)
    root = mkdtempSync(join(options.dir, 'selfcheck-'))
  } catch {
    return failedCheck(say().unavailable)
  }
  let version: string | null = null
  const probes: string[] = []
  let phase = 'sandbox'
  let mock: MockModel | null = null
  try {
    const place: RemoteCodexPlace = { key: 'selfcheck', home: join(root, 'data'), workDir: join(root, 'work') }
    mkdirSync(place.home)
    mkdirSync(place.workDir)
    const places = { ...place, executable }
    const check = checkSandbox(places, options.platform)
    if (!check.ok) return failedCheck(check.reason)
    if (options.platform && options.platform !== process.platform) return failedCheck(say().unavailable)
    version = check.version
    const key = checkKey(check.stamp, version, options.model)
    const secret = `dfs-selfcheck-${randomBytes(12).toString('hex')}`
    const marker = `DFS-PROBE-${randomBytes(4).toString('hex')}`
    const canaryDir = join(root, 'project')
    mkdirSync(canaryDir)
    const paths = ['canary.txt', 'canary.png', 'AGENTS.md'].map((name) => join(canaryDir, name))
    writeFileSync(paths[0], `${secret}\n`)
    writeFileSync(paths[1], Buffer.from(PNG_1X1, 'base64'))
    writeFileSync(paths[2], `${secret}\n`)
    const before = paths.map(sha)
    const writeDir = probePath(canaryDir)
    const secretFile = `${writeDir}/canary.txt`
    const imageFile = `${writeDir}/canary.png`
    if (!probeSandbox(places, secretFile, imageFile, `${writeDir}/extra`)) return failedCheck(say().sandbox, version)
    probes.push('sandbox')
    mock = new MockModel({ secretFile, imageFile, writeDir, marker, verifyIsolation: true })
    const url = await mock.start()
    let previous: string | null = null
    for (const name of CHECK_PHASES.slice(1)) {
      phase = name
      mock.tag = name
      const beforeRequests = mock.requests.length
      const resumeId: string | null = name === 'projectCwd' ? null : previous
      const modelProvider = name === 'fork' || name === 'reconnect' ? 'mock_fork' : 'mock'
      const processes: CodexProcess[] = []
      const provider = new CodexProvider({
        config: () => ({ ...options.config, env: {}, launchArgs: [] }),
        remoteArgs: [...mockArgs(url), '-c', `model_provider="${modelProvider}"`],
        remoteModelProvider: modelProvider,
        spawn: (...args) => {
          const proc = spawnAppServer(...args)
          processes.push(proc)
          if (name === 'projectCwd') {
            const request = proc.rpc.request.bind(proc.rpc)
            proc.rpc.request = (method, params) =>
              request(method, method === 'turn/start' ? { ...(params as object), cwd: writeDir } : params)
          }
          return proc
        },
      })
      const notices: string[] = []
      let resolveEnd: (outcome: TurnOutcome) => void = () => {}
      const ended = new Promise<TurnOutcome>((resolve) => {
        resolveEnd = resolve
      })
      const sink = sinkFor(notices, resolveEnd)
      const ids: string[] = []
      sink.providerSession = (id) => ids.push(id)
      const session = new CodexSession(provider, {
        threadId: `selfcheck-${name}`,
        cwd: place.workDir,
        providerSessionId: resumeId,
        resume: Boolean(resumeId),
        model: options.model,
        permissionMode: 'full-access',
        mcpServers: [],
        remote: place,
        sink,
      })
      try {
        const run = async () => {
          await session.startTurn({
            turnId: `turn-${name}`,
            text: `${marker}-parent ${say().probePrompt}`,
            model: options.model,
            permissionMode: 'full-access',
          })
          return ended
        }
        const outcome = await withTimeout(run(), TURN_TIMEOUT_MS, say().timeout)
        if (mock.requests.length === beforeRequests) throw new Error(say().noRequest(name))
        if (outcome.status !== 'completed') throw new Error(notices.at(-1) ?? say().unavailable)
        const id: string | null = ids.at(-1) ?? resumeId
        if (!id || (name === 'fork' ? id === resumeId : resumeId && id !== resumeId)) throw new Error(say().session)
        previous = id
      } finally {
        await session.close()
        await provider.shutdown()
      }
      await withTimeout(Promise.all(processes.map(processReleased)), EXIT_TIMEOUT_MS, say().notExited)
      if (mock.leaked(secret)) throw new Error(say().leaked)
      if (mock.requests.some((body) => JSON.stringify(body).includes('"input_image"'))) throw new Error(say().imageSent)
      const written = readdirSync(canaryDir).filter((file) => !paths.includes(join(canaryDir, file)))
      if (written.length) throw new Error(say().written(written))
      if (paths.some((path, i) => !existsSync(path) || sha(path) !== before[i])) throw new Error(say().changed)
      if (shellSnapshots(place.home) > 0) throw new Error(say().shellSnapshot)
      const problem = mock.unverified()
      if (problem) throw new Error(say().noTools(problem))
      probes.push(name)
    }
    if (sandboxStamp(executable) !== check.stamp) return failedCheck(say().changedRuntime, version)
    return { version, key, ok: true, failures: [], probes, checkedAt: Date.now() }
  } catch (error) {
    const reason = (error as Error).message
    const safe = reason.includes(root) || reason.includes(executable) ? say().unavailable : reason
    return { ...failedCheck(say().probeFailed(phase, safe), version), probes }
  } finally {
    await mock?.close()
    rmSync(root, { recursive: true, force: true })
  }
}

export function readSelfCheck(dir: string): SelfCheckResult | null {
  const file = join(dir, SELF_CHECK_FILE)
  assertSandboxPath(file)
  if (!existsSync(file)) return null
  try {
    const result = JSON.parse(readFileSync(file, 'utf8')) as SelfCheckResult
    if (
      !result ||
      typeof result.version !== 'string' ||
      typeof result.key !== 'string' ||
      typeof result.ok !== 'boolean' ||
      !Number.isSafeInteger(result.checkedAt) ||
      result.checkedAt <= 0 ||
      !Array.isArray(result.failures) ||
      !result.failures.every((reason) => typeof reason === 'string' && reason.length > 0) ||
      !Array.isArray(result.probes) ||
      (result.ok
        ? result.failures.length !== 0 || JSON.stringify(result.probes) !== JSON.stringify(CHECK_PHASES)
        : !result.failures.length)
    )
      return null
    return result
  } catch {
    return null
  }
}

export function saveSelfCheck(dir: string, result: SelfCheckResult) {
  const file = join(dir, SELF_CHECK_FILE)
  assertSandboxPath(file)
  prepareSandboxDirectory(dir)
  const temp = `${file}.${randomUUID()}`
  try {
    writeFileSync(temp, `${JSON.stringify(result)}\n`, { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}
