import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TypecheckStatus } from '../shared/api.ts'
import { classify, MAX_DIAGNOSTICS, NO_TSC, parseTscOutput, type RunOutput, TypeChecker } from './typecheck.ts'

describe('解析 tsc 的输出', () => {
  it('取出文件、行、列、错误码和信息', () => {
    const output = [
      "src/Root.tsx(17,70): error TS2322: Type 'string' is not assignable to type 'number'.",
      "src/timeline.ts(8,14): error TS2322: Type 'number' is not assignable to type 'string'.",
    ].join('\n')
    expect(parseTscOutput(output)).toEqual([
      {
        file: 'src/Root.tsx',
        line: 17,
        column: 70,
        code: 'TS2322',
        message: "Type 'string' is not assignable to type 'number'.",
      },
      {
        file: 'src/timeline.ts',
        line: 8,
        column: 14,
        code: 'TS2322',
        message: "Type 'number' is not assignable to type 'string'.",
      },
    ])
  })

  it('缩进的续行接到上一条信息后面', () => {
    const output = [
      "src/a.ts(3,7): error TS2322: Type '{ a: number; }' is not assignable to type 'B'.",
      "  Object literal may only specify known properties, and 'a' does not exist in type 'B'.",
      '    deeper detail',
      "src/b.ts(1,1): error TS1005: ';' expected.",
    ].join('\r\n')
    const [first, second] = parseTscOutput(output)
    expect(first.message).toBe(
      "Type '{ a: number; }' is not assignable to type 'B'.\nObject literal may only specify known properties, and 'a' does not exist in type 'B'.\n  deeper detail",
    )
    expect(second).toMatchObject({ file: 'src/b.ts', line: 1, column: 1, code: 'TS1005' })
  })

  it('文件名里有括号和空格', () => {
    expect(parseTscOutput("src/my (old) scene.tsx(2,3): error TS2304: Cannot find name 'x'.")[0]).toMatchObject({
      file: 'src/my (old) scene.tsx',
      line: 2,
      column: 3,
    })
  })

  it('没有位置的全局错误', () => {
    expect(parseTscOutput("error TS5058: The specified path does not exist: 'nope.json'.")).toEqual([
      {
        file: null,
        line: null,
        column: null,
        code: 'TS5058',
        message: "The specified path does not exist: 'nope.json'.",
      },
    ])
  })

  it('去掉颜色，忽略别的行', () => {
    const esc = String.fromCharCode(27)
    const output = `Version 7.0.2\n${esc}[96msrc/a.ts${esc}[0m(1,2): error TS2304: Cannot find name 'y'.\n\nFound 1 error.`
    expect(parseTscOutput(output)).toEqual([
      { file: 'src/a.ts', line: 1, column: 2, code: 'TS2304', message: "Cannot find name 'y'." },
    ])
  })
})

describe('判断结果', () => {
  it('退出码 0、没有错误算通过', () => {
    expect(classify({ exitCode: 0, output: '' })).toEqual({ kind: 'passed' })
  })

  it('有错误时列出来，太多只留前面的', () => {
    const lines = Array.from({ length: MAX_DIAGNOSTICS + 3 }, (_, i) => `src/a.ts(${i + 1},1): error TS1: x`)
    const outcome = classify({ exitCode: 2, output: lines.join('\n') })
    expect(outcome).toMatchObject({ kind: 'errors', total: MAX_DIAGNOSTICS + 3 })
    expect(outcome.kind === 'errors' && outcome.diagnostics.length).toBe(MAX_DIAGNOSTICS)
  })

  it('非零退出又解析不出错误，算没跑完，留下输出', () => {
    expect(classify({ exitCode: 1, output: 'panic: something\n' })).toEqual({
      kind: 'crashed',
      message: 'panic: something',
    })
    expect(classify({ exitCode: null, output: '' })).toEqual({ kind: 'crashed', message: 'tsc 退出码 null' })
  })
})

interface PendingRun {
  resolve: (output: RunOutput) => void
  signal: AbortSignal
}

function harness(options: { tsc?: string | null } = {}) {
  const runs: PendingRun[] = []
  const statuses: TypecheckStatus[] = []
  const run = vi.fn(
    (_tsc: string, _cwd: string, signal: AbortSignal) =>
      new Promise<RunOutput>((resolve) => {
        runs.push({ resolve, signal })
      }),
  )
  const checker = new TypeChecker({
    cwd: '/tmp/project',
    locate: () => (options.tsc === undefined ? '/tmp/project/node_modules/.bin/tsc' : options.tsc),
    run,
    now: () => Date.now(),
    onStatus: (status) => statuses.push(status),
  })
  return { checker, runs, run, statuses }
}

describe('后台类型检查的调度', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('文件变了防抖 1 秒才跑', async () => {
    const { checker, run } = harness()
    checker.schedule()
    await vi.advanceTimersByTimeAsync(900)
    checker.schedule()
    await vi.advanceTimersByTimeAsync(900)
    expect(run).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(100)
    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0].slice(0, 2)).toEqual(['/tmp/project/node_modules/.bin/tsc', '/tmp/project'])
  })

  it('同一时刻只跑一个，跑的时候又变了就跑完再跑一次', async () => {
    const { checker, runs, run, statuses } = harness()
    checker.check()
    expect(checker.status().running).toBe(true)
    checker.schedule()
    await vi.advanceTimersByTimeAsync(1000)
    checker.check()
    expect(run).toHaveBeenCalledTimes(1)
    runs[0].resolve({ exitCode: 2, output: 'src/a.ts(1,1): error TS2304: x' })
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(2)
    runs[1].resolve({ exitCode: 0, output: '' })
    await checker.whenIdle()
    expect(run).toHaveBeenCalledTimes(2)
    const final = statuses[statuses.length - 1]
    expect(final.running).toBe(false)
    expect(final.last?.outcome).toEqual({ kind: 'passed' })
  })

  it('结果推给页面：开始时 running，结束时带上结果和用时', async () => {
    const { checker, runs, statuses } = harness()
    checker.check()
    expect(statuses[0]).toMatchObject({ available: true, running: true, last: null })
    await vi.advanceTimersByTimeAsync(400)
    runs[0].resolve({ exitCode: 2, output: 'src/a.ts(1,1): error TS2304: x' })
    await checker.whenIdle()
    const final = statuses[statuses.length - 1]
    expect(final.running).toBe(false)
    expect(final.last?.durationMs).toBe(400)
    expect(final.last?.outcome).toMatchObject({ kind: 'errors', total: 1 })
  })

  it('没有 tsc 时说明原因，不跑', async () => {
    const { checker, run, statuses } = harness({ tsc: null })
    checker.check()
    await checker.whenIdle()
    expect(run).not.toHaveBeenCalled()
    expect(statuses[statuses.length - 1]).toMatchObject({
      available: false,
      unavailableReason: NO_TSC(),
      running: false,
    })
  })

  it('跑的时候抛错算没跑完', async () => {
    const run = vi.fn(() => Promise.reject(new Error('spawn EACCES')))
    const checker = new TypeChecker({ cwd: '/tmp/p', locate: () => '/tmp/p/tsc', run })
    checker.check()
    await checker.whenIdle()
    expect(checker.status().last?.outcome).toEqual({ kind: 'crashed', message: 'spawn EACCES' })
  })

  it('关掉时停掉正在跑的，不再调度', async () => {
    const { checker, runs, run } = harness()
    checker.check()
    checker.schedule()
    checker.close()
    expect(runs[0].signal.aborted).toBe(true)
    runs[0].resolve({ exitCode: null, output: '' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(run).toHaveBeenCalledTimes(1)
    expect(checker.status().last).toBeNull()
  })
})
