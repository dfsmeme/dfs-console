import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { EngineProject } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AgentFrames, type AgentFramesDeps, GRAB_LIMIT, settleAt, shotTargets } from './agent-frames.ts'
import type { ShotGroup } from './checks/shots.ts'
import type { GrabRequest } from './frames/grabber.ts'

function group(number: string, from: number, to: number, panel = 1): ShotGroup {
  return {
    key: `shot:${number}`,
    code: `shot:s${number}`,
    kind: 'shot',
    title: `第 ${number} 个镜头`,
    short: number,
    panelId: `p${panel}`,
    shotId: `s${number}`,
    number,
    panels: [{ id: `p${panel}`, number: panel }],
    from,
    to,
  }
}

const groups = [group('1', 0, 3), group('2', 3, 3.6), group('3', 3.6, 8, 2)]

describe('镜头停住的那一刻', () => {
  it('镜头结束前 0.5 秒，不到 1 秒的镜头取中间', () => {
    expect(settleAt(groups[0] as ShotGroup, 8)).toBe(2.5)
    expect(settleAt(groups[1] as ShotGroup, 8)).toBe(3.3)
    expect(settleAt({ from: 7, to: 8 }, 8)).toBe(7.5)
  })

  it('第几个镜头、第几条分镜都能认，认不出时列出能截的', () => {
    const found = shotTargets(groups, 8, ['第 1 条', '3'])
    expect(found.ok && found.targets).toEqual([
      { seconds: 2.5, shot: '第 1 个镜头' },
      { seconds: 3.3, shot: '第 2 个镜头' },
      { seconds: 7.5, shot: '第 3 个镜头' },
    ])
    const missing = shotTargets(groups, 8, ['9'])
    expect(missing.ok).toBe(false)
    expect(!missing.ok && missing.error).toContain('能查的：第 1 个镜头（s1）')
  })
})

let repoDir: string
let worktreeDir: string
let asked: string[]
let deps: AgentFramesDeps
let grabs: { root: string | null; request: GrabRequest }[]
let discovered: (string | null)[]
let released: string[]
const remotion: EngineProject = { engine: 'remotion', dir: 'video' }

beforeEach(() => {
  repoDir = mkdtempSync(path.join(tmpdir(), 'editor-grab-'))
  worktreeDir = path.join(repoDir, 'wt')
  asked = []
  mkdirSync(path.join(worktreeDir, 'video', 'node_modules'), { recursive: true })
  grabs = []
  discovered = []
  released = []
  deps = {
    repoDir,
    project: () => remotion,
    worktree: async (threadId) => {
      asked.push(threadId)
      return { ok: true, dir: threadId === 'thr_wt' ? worktreeDir : null }
    },
    remotion: async (root) => ({
      grab: async (request) => {
        grabs.push({ root, request })
        return {
          ok: true,
          composition: { id: 'Main', width: 1080, height: 1920, fps: 30, durationInFrames: 240 },
          frames: request.targets.map((target) => {
            const frame = Math.floor(('seconds' in target ? target.seconds : 0) * 30)
            return frame === 99
              ? { frame, ok: false as const, target, error: '第 3.3 秒：boom' }
              : { frame, ok: true as const, jpeg: new Uint8Array([frame]), width: 540, height: 960 }
          }),
        }
      },
    }),
    discover: async (_project, root) => {
      discovered.push(root)
      return { ok: true, groups, duration: 8 }
    },
    maxSide: () => 720,
    workDir: path.join(repoDir, 'cache'),
    used: (root) => released.push(root),
  }
})

afterEach(() => rmSync(repoDir, { recursive: true, force: true }))

describe('助手截帧', () => {
  it('只给秒时不找镜头；分批交给截帧进程，用设置的长边', async () => {
    const result = await new AgentFrames(deps).grab({ composition: null, seconds: [0, 1, 2], shots: [] }, 'thr_main')
    expect(discovered).toEqual([])
    expect(grabs.map((grab) => grab.request.targets.length)).toEqual([2, 1])
    expect(grabs.every((grab) => grab.root === null && grab.request.maxSide === 720)).toBe(true)
    expect(result.ok && result.frames.map((frame) => [frame.seconds, frame.shot, frame.result.frame])).toEqual([
      [0, null, 0],
      [1, null, 30],
      [2, null, 60],
    ])
    expect(result.ok && result.worktree).toBe(null)
  })

  it('别的工作台的会话远程截帧时不问这台工作台要工作目录，截的是项目本身', async () => {
    const result = await new AgentFrames(deps).grab(
      { composition: null, seconds: [1], shots: [] },
      'remote:peer_x:thr_y',
    )
    expect(asked).toEqual([])
    expect(result.ok && result.worktree).toBe(null)
    expect(grabs.every((grab) => grab.root === null)).toBe(true)
  })

  it('给了镜头时找镜头，秒也写上在哪个镜头；某一张出错不影响别的', async () => {
    const result = await new AgentFrames(deps).grab({ composition: null, seconds: [4], shots: ['2', '3'] }, null)
    expect(discovered).toEqual([null])
    if (!result.ok) throw new Error(result.error)
    expect(result.frames.map((frame) => [frame.seconds, frame.shot, frame.result.ok])).toEqual([
      [4, '第 3 个镜头', true],
      [3.3, '第 2 个镜头', false],
      [7.5, '第 3 个镜头', true],
    ])
  })

  it('爬坡工作树里的会话截工作树里的那一份', async () => {
    const result = await new AgentFrames(deps).grab({ composition: null, seconds: [1], shots: ['1'] }, 'thr_wt')
    expect(discovered).toEqual([worktreeDir])
    expect(grabs.every((grab) => grab.root === worktreeDir)).toBe(true)
    expect(result.ok && result.worktree).toBe(worktreeDir)
    expect(released).toEqual([worktreeDir])
  })

  it('工作树里没有项目目录、没接依赖、问不到工作目录时整次报错', async () => {
    deps.worktree = async () => ({ ok: true, dir: path.join(repoDir, 'gone') })
    const gone = await new AgentFrames(deps).grab({ composition: null, seconds: [1], shots: [] }, 'thr_x')
    expect(!gone.ok && gone.error).toContain('里没有工程目录 video')
    rmSync(path.join(worktreeDir, 'video', 'node_modules'), { recursive: true })
    deps.worktree = async () => ({ ok: true, dir: worktreeDir })
    const bare = await new AgentFrames(deps).grab({ composition: null, seconds: [1], shots: [] }, 'thr_wt')
    expect(!bare.ok && bare.error).toContain('没有 node_modules')
    deps.worktree = async () => ({ ok: false, error: '会话不存在' })
    const lost = await new AgentFrames(deps).grab({ composition: null, seconds: [1], shots: [] }, 'thr_x')
    expect(lost).toEqual({ ok: false, error: '会话不存在' })
  })

  it('镜头展开后超过上限时说明', async () => {
    deps.discover = async () => ({
      ok: true,
      groups: Array.from({ length: GRAB_LIMIT }, (_, index) => group(`${index + 1}`, index, index + 1)),
      duration: GRAB_LIMIT,
    })
    const result = await new AgentFrames(deps).grab({ composition: null, seconds: [0], shots: ['第 1 条'] }, null)
    expect(!result.ok && result.error).toContain(`一次最多截 ${GRAB_LIMIT} 张，这次要 ${GRAB_LIMIT + 1} 张`)
    expect(grabs).toEqual([])
  })

  it.each(['web', 'hyperframes'] as const)('%s 工程不收合成', async (engine) => {
    deps.project = () => ({ engine, dir: 'video' })
    const result = await new AgentFrames(deps).grab({ composition: 'Main', seconds: [1], shots: [] }, null)
    expect(!result.ok && result.error).toContain('只有 index.html 一条片子')
  })
})
