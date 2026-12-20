import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type CodexProcess, JsonLineRpc, stderrTail } from './codex-rpc.ts'
import { folderStamp, handshake, StartupError } from './startup.ts'

const FAST = { quietMs: 120, maxMs: 2_000, preparingMs: 40, pollMs: 10, respawnMs: 20 }

interface Script {
  initializeAfterMs?: number | null
  stderr?: [number, string][]
  exitAfterMs?: number | null
  exitOnEnd?: number | null
  exitOnTerminate?: boolean
}

function fake(script: Script) {
  const log: string[] = []
  const chunks: string[] = []
  const listeners = new Set<(chunk: string) => void>()
  let exit = (_detail: string) => {}
  let gone = false
  const exited = new Promise<string>((resolve) => {
    exit = (detail) => {
      if (gone) return
      gone = true
      rpc.close(new Error(`exited: ${detail}`))
      log.push('exit')
      resolve(stderrTail(chunks))
    }
  })
  let pending: ((line: string) => void) | null = null
  const rpc: JsonLineRpc = new JsonLineRpc(
    (line) => {
      const message = JSON.parse(line) as { id: number; method: string }
      if (message.method !== 'initialize' || script.initializeAfterMs === null) return
      pending = () => rpc.receive(JSON.stringify({ id: message.id, result: { ok: true } }))
      setTimeout(() => !gone && pending?.(''), script.initializeAfterMs ?? 0)
    },
    { notification: () => {}, request: async () => ({}) },
  )
  for (const [at, text] of script.stderr ?? []) {
    setTimeout(() => {
      if (gone) return
      chunks.push(text)
      for (const listener of listeners) listener(text)
    }, at)
  }
  if (script.exitAfterMs != null) setTimeout(() => exit('1'), script.exitAfterMs)
  const process: CodexProcess = {
    rpc,
    exited,
    kill: () => {
      log.push('kill')
      exit('SIGKILL')
    },
    tail: (lines) => stderrTail(chunks, lines),
    onOutput: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    end: () => {
      log.push('end')
      if (script.exitOnEnd != null) setTimeout(() => exit('0'), script.exitOnEnd)
    },
    terminate: () => {
      log.push('terminate')
      if (script.exitOnTerminate) exit('SIGTERM')
    },
  }
  return { process, log }
}

const initialize = (process: CodexProcess) => process.rpc.request('initialize', {})

describe('起子进程并握手', () => {
  beforeEach(() => {
    vi.useFakeTimers().setTimerTickMode('nextTimerAsync')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('很快回应：不算准备中', async () => {
    const { process } = fake({ initializeAfterMs: 5 })
    let preparing = 0
    const started = await handshake({
      spawn: () => process,
      request: initialize,
      onPreparing: () => preparing++,
      timing: FAST,
    })
    expect(started.result).toEqual({ ok: true })
    expect(preparing).toBe(0)
  })

  it('回应慢但 stderr 一直在写：一直等，过了几下算准备中，只报一次', async () => {
    const stderr: [number, string][] = []
    for (let at = 20; at < 400; at += 60) stderr.push([at, `backfill progress ${at}\n`])
    const { process, log } = fake({ initializeAfterMs: 420, stderr })
    let preparing = 0
    const started = await handshake({
      spawn: () => process,
      request: initialize,
      onPreparing: () => preparing++,
      timing: FAST,
    })
    expect(started.result).toEqual({ ok: true })
    expect(preparing).toBe(1)
    expect(log).not.toContain('kill')
  })

  it('stderr 一声不出，但状态库在写：照样等', async () => {
    let writes = 0
    const timer = setInterval(() => writes++, 30)
    const { process } = fake({ initializeAfterMs: 400 })
    const started = await handshake({
      spawn: () => process,
      request: initialize,
      activity: () => String(writes),
      timing: FAST,
    }).finally(() => clearInterval(timer))
    expect(started.result).toEqual({ ok: true })
  })

  it('stderr 写着回填日志：马上算准备中', async () => {
    const { process } = fake({ initializeAfterMs: 60, stderr: [[5, 'state db backfill is running at /x\n']] })
    let preparing = 0
    await handshake({
      spawn: () => process,
      request: initialize,
      preparing: (chunk) => /backfill/.test(chunk),
      onPreparing: () => preparing++,
      timing: { ...FAST, preparingMs: 10_000 },
    })
    expect(preparing).toBe(1)
  })

  it('完全没动静超过时限：判失败，先关 stdin、不硬杀，详情带 stderr 最后几行', async () => {
    const { process, log } = fake({
      initializeAfterMs: null,
      stderr: [[1, 'WARNING: one\nlast words\n']],
      exitOnEnd: 10,
    })
    const error = await handshake({ spawn: () => process, request: initialize, timing: FAST }).catch((e) => e)
    expect(error).toBeInstanceOf(StartupError)
    expect(error.why).toBe('quiet')
    expect(error.tail).toContain('last words')
    await error.settled
    expect(log).toEqual(['end', 'exit'])
  })

  it('关了 stdin 还没动静：再温和地停（SIGTERM）', async () => {
    const { process, log } = fake({ initializeAfterMs: null, exitOnTerminate: true })
    const error = await handshake({ spawn: () => process, request: initialize, timing: FAST }).catch((e) => e)
    await error.settled
    expect(log).toEqual(['end', 'terminate', 'exit'])
  })

  it('温和地停也停不下（Windows 不加 /F）：不再等它，下一个能接着起', async () => {
    const { process, log } = fake({ initializeAfterMs: null })
    const error = await handshake({ spawn: () => process, request: initialize, timing: FAST }).catch((e) => e)
    await error.settled
    expect(log).toEqual(['end', 'terminate'])
  })

  it('在动也最多等到上限', async () => {
    const stderr: [number, string][] = []
    for (let at = 10; at < 600; at += 20) stderr.push([at, 'busy\n'])
    const { process } = fake({ initializeAfterMs: null, stderr, exitOnEnd: 5 })
    const error = await handshake({
      spawn: () => process,
      request: initialize,
      timing: { ...FAST, maxMs: 200 },
    }).catch((e) => e)
    expect(error.why).toBe('tooLong')
  })

  it('进程自己退了：和超时走同一条路，带 stderr', async () => {
    const { process } = fake({ initializeAfterMs: null, stderr: [[1, 'Error: boom\n']], exitAfterMs: 20 })
    const error = await handshake({ spawn: () => process, request: initialize, timing: FAST }).catch((e) => e)
    expect(error).toBeInstanceOf(StartupError)
    expect(error.why).toBe('exited')
    expect(error.tail).toBe('Error: boom')
  })

  it('因为等别人的租约退出：算准备中，隔一会儿再起，拿到租约就就绪', async () => {
    const busy = (n: number) =>
      fake({
        initializeAfterMs: null,
        stderr: [
          [1, `state db backfill is running at /h; waiting up to 30s (${n})\n`],
          [15, 'Error: timed out waiting for state db backfill at /h after 30s (status: running)\n'],
        ],
        exitAfterMs: 20,
      })
    const runs = [busy(1), busy(2), fake({ initializeAfterMs: 5 })]
    let spawned = 0
    let preparing = 0
    const started = await handshake({
      spawn: () => runs[spawned++].process,
      request: initialize,
      again: (tail) => /timed out waiting for state db backfill/.test(tail),
      onPreparing: () => preparing++,
      timing: FAST,
    })
    expect(spawned).toBe(3)
    expect(preparing).toBe(1)
    expect(started.result).toEqual({ ok: true })
  })

  it('等别人的租约超过上限：失败，原话在 tail 里', async () => {
    const error = await handshake({
      spawn: () =>
        fake({ initializeAfterMs: null, stderr: [[1, 'timed out waiting for state db backfill\n']], exitAfterMs: 10 })
          .process,
      request: initialize,
      again: () => true,
      timing: { ...FAST, maxMs: 80 },
    }).catch((e) => e)
    expect(error.why).toBe('exited')
    expect(error.tail).toContain('timed out waiting for state db backfill')
  })
})

describe('目录的动静', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('文件变了，戳就变；目录不在是 null', () => {
    dir = mkdtempSync(join(tmpdir(), 'dfs-stamp-'))
    writeFileSync(join(dir, 'state_5.sqlite-wal'), 'a')
    const before = folderStamp(dir)
    writeFileSync(join(dir, 'state_5.sqlite-wal'), 'ab')
    expect(folderStamp(dir)).not.toBe(before)
    expect(folderStamp(join(dir, 'missing'))).toBeNull()
  })
})
