import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { EngineProject } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CheckJob, CheckJobRequest } from '../checks/manager.ts'
import type { RunOutcome } from '../checks/run.ts'
import { type ClimbCaptureDeps, ClimbCaptures } from './capture.ts'

const PROJECT: EngineProject = { engine: 'hyperframes', dir: '.' }

let work: string
let submitted: CheckJobRequest[]
let released: string[]
let outcome: RunOutcome
let stillsAt: number[][]

function job(request: CheckJobRequest): CheckJob {
  return {
    key: 'k',
    request,
    state: 'done',
    progress: '查完了',
    queuedAt: 0,
    startedAt: 0,
    finishedAt: 0,
    revision: null,
    outcome,
    done: Promise.resolve(outcome),
  }
}

function captures(overrides: Partial<ClimbCaptureDeps> = {}) {
  return new ClimbCaptures({
    target: () => PROJECT,
    checks: {
      submit: async (request) => {
        submitted.push(request)
        return { job: job(request), reused: false }
      },
      wait: async () => {},
    },
    stills: async (_project, _root, seconds) => {
      stillsAt.push([...seconds])
      return { ok: true, images: seconds.map(() => ({ data: new Uint8Array([1, 2, 3]), mimeType: 'image/jpeg' })) }
    },
    release: async (root) => {
      released.push(root)
    },
    workDir: work,
    ...overrides,
  })
}

beforeEach(() => {
  work = mkdtempSync(path.join(tmpdir(), 'climb-'))
  submitted = []
  released = []
  stillsAt = []
  outcome = {
    ok: true,
    text: '镜头 1.1：亮度 过',
    failed: 1,
    groups: [{ kind: 'shot', short: '1.1', title: '镜头 1.1（p1_s1）', from: 0, to: 2 }],
    duration: 2,
  }
})

afterEach(() => rmSync(work, { recursive: true, force: true }))

describe('爬坡的截帧和检查', () => {
  it('在给的目录里按维度查、按范围截帧，交回图和报告', async () => {
    const result = await captures().request({
      root: '/w/r1',
      scope: ['s1'],
      dimensions: ['motion'],
      waitSeconds: 5,
    })
    expect(submitted[0]).toMatchObject({ root: '/w/r1', dir: '.', shots: ['s1'], kinds: ['motion'] })
    expect(stillsAt).toEqual([[1]])
    expect(result).toEqual({
      done: true,
      frames: [{ label: '镜头 1.1 · 1 秒', at: 1, scope: '镜头 1.1', mimeType: 'image/jpeg', data: 'AQID' }],
      report: '镜头 1.1：亮度 过',
      failed: 1,
      problem: null,
    })
    expect(released).toEqual(['/w/r1'])
  })

  it('没查完先回进度，同样的请求接着等；交回之后再要重新跑', async () => {
    let finish: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      finish = resolve
    })
    const slow = captures({
      stills: async (_project, _root, seconds) => {
        await gate
        return { ok: true, images: seconds.map(() => ({ data: new Uint8Array([1]), mimeType: 'image/jpeg' })) }
      },
    })
    const request = { root: '/w/r1', scope: [], dimensions: ['ui'], waitSeconds: 0 }
    expect(await slow.request(request)).toMatchObject({ done: false })
    finish()
    expect(await slow.request({ ...request, waitSeconds: 5 })).toMatchObject({ done: true })
    expect(await slow.request({ ...request, waitSeconds: 5 })).toMatchObject({ done: true })
    expect(submitted).toHaveLength(2)
  })

  it('检查没跑成时写明原因，不截帧', async () => {
    outcome = { ok: false, error: '片子里找不到 9.9' }
    const result = await captures().request({ root: '/w/r1', scope: ['9.9'], dimensions: ['ui'], waitSeconds: 5 })
    expect(result).toMatchObject({ done: true, frames: [], failed: null, problem: '量化检查没跑成：片子里找不到 9.9' })
    expect(stillsAt).toEqual([])
  })

  it('没有工程时直接说', async () => {
    const result = await captures({ target: () => null }).request({
      root: '/w/r1',
      scope: [],
      dimensions: ['ui'],
      waitSeconds: 1,
    })
    expect(result).toMatchObject({ done: true, problem: '项目里没有 Remotion 或 HyperFrames 工程' })
  })
})
