import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ClimbCaptureRequest, ClimbCaptureResponse } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProjectSummary } from '../../shared/api.ts'
import type { ClimbIssue } from '../../shared/climbs.ts'
import { climbsAgentText } from '../agent-text/climbs/climbs.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { Orchestrator } from '../orchestrator/orchestrator.ts'
import { FakeProvider, type FakeSession, tempDir, until } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import type { WorktreeRecord } from '../worktrees.ts'
import { Climbs, NO_CHANGE, NOT_SAVED, parseCriteria, parseIssues } from './climbs.ts'
import { improveTask, type JudgedRound, recommend, reviewTask, stopReason } from './judge.ts'
import { callClimbTool, climbToolsFor, HILL_CLIMB_PREPARE, HILL_CLIMB_REVIEW } from './mcp.ts'
import type { ClimbTarget, ClimbTargetSource } from './targets.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

function issues(...severities: ClimbIssue['severity'][]): ClimbIssue[] {
  return severities.map((severity, index) => ({ severity, scope: '镜头 1.1', at: index, text: `问题 ${index}` }))
}

function judged(...rounds: ClimbIssue['severity'][][]): JudgedRound[] {
  return rounds.map((each, n) => ({ n, done: true, issues: issues(...each), failed: 0 }))
}

describe('停的条件', () => {
  it('只评了原样不停', () => {
    expect(stopReason(judged(['critical']), 5)).toBeNull()
  })

  it('改过的一轮没有严重的问题就停', () => {
    expect(stopReason(judged(['critical', 'major'], ['major', 'minor']), 5)).toBe('clean')
  })

  it('连续两轮严重和一般的问题没有变少就停', () => {
    expect(stopReason(judged(['critical', 'major'], ['critical', 'major'], ['critical', 'major', 'major']), 5)).toBe(
      'stalled',
    )
    expect(stopReason(judged(['critical', 'major', 'major'], ['critical', 'major'], ['critical', 'major']), 5)).toBe(
      null,
    )
  })

  it('用完轮数就停', () => {
    expect(stopReason(judged(['critical', 'major'], ['critical']), 1)).toBe('rounds')
  })
})

describe('推荐哪一轮', () => {
  it('问题最少的一轮，一样时取后面的，写比原样少几个', () => {
    expect(recommend(judged(['critical', 'major'], ['major'], ['major']))).toEqual({
      n: 2,
      reason: '严重 0、一般 1、建议 0，问题最少；量化检查没过 0 项；比原样少 1 个严重和一般的问题',
    })
  })

  it('原样最好时写明', () => {
    expect(recommend(judged(['minor'], ['major']))?.reason).toContain('改过的几轮都没有比原样好')
  })
})

describe('给改的一方和评审的话', () => {
  const context = {
    climbId: 'climb_1',
    result: 'commit' as const,
    title: '字的层级',
    targetName: '样片',
    pluginName: '剪辑',
    scope: ['镜头 4.2'],
    dimensions: ['UI 表现'],
    request: '字的层级清楚些',
    criteria: [{ text: '四角亮度不低于 12', dimension: 'ui', source: 'style' as const }],
    language: 'zh' as const,
  }

  it('改的一方拿到上一轮的严重和一般的问题和负责人的意见，不拿建议', () => {
    const text = improveTask(context, 2, { n: 1, issues: issues('critical', 'minor') }, [{ n: 1, text: '标题再大' }])
    expect(text).toContain('[严重] 镜头 1.1 · 0.00 秒：问题 0')
    expect(text).not.toContain('问题 1')
    expect(text).toContain('对第 1 轮：标题再大')
    expect(text).toContain('四角亮度不低于 12')
  })

  it('评审拿到标准、截帧的顺序和量化检查', () => {
    const text = reviewTask(context, 0, {
      frames: [{ label: '镜头 4.2 · 停住' }],
      content: null,
      report: '亮度【没过】',
      problem: null,
    })
    expect(text).toContain('原样的评审')
    expect(text).toContain('1. 镜头 4.2 · 停住')
    expect(text).toContain('亮度【没过】')
    expect(text).toContain('hill_climb_review')
  })

  it('另存建议的爬坡：改的一方拿到爬坡 ID 和这一轮的号码，评审拿到这一轮的样子和检查，不提截帧', () => {
    const proposal = { ...context, result: 'proposal' as const, targetName: '分镜', pluginName: '分镜' }
    const improve = improveTask(proposal, 2, null, [])
    expect(improve).toContain('climb_1 的第 2 轮')
    expect(improve).toContain('号码写 2')
    expect(improve).not.toContain('工作树')
    const review = reviewTask(proposal, 1, {
      frames: [],
      content: '第 1 条（p1）口播：你好',
      report: '口播都从文案原样取【过】',
      problem: null,
    })
    expect(review).toContain('这一轮的样子：\n第 1 条（p1）口播：你好')
    expect(review).toContain('检查：\n口播都从文案原样取【过】')
    expect(review).not.toContain('截帧')
  })

  it('问题的级别、标准的来源照规矩收', () => {
    expect(parseIssues([{ severity: '严重', text: '暗', at: 2 }])).toEqual([
      { severity: 'critical', scope: null, at: 2, text: '暗' },
    ])
    expect(parseIssues([{ severity: 'bad', text: 'x' }])).toContain('severity')
    expect(parseCriteria(['字要大', { text: '亮', dimension: 'x', source: 'style' }], ['ui'])).toEqual([
      { text: '字要大', dimension: null, source: 'rule' },
      { text: '亮', dimension: null, source: 'style' },
    ])
  })
})

class FakeTargets implements ClimbTargetSource {
  captures: ClimbCaptureRequest[] = []
  pending = 0
  empty = 0
  readonly target: ClimbTarget = {
    plugin: 'editor',
    pluginName: '剪辑',
    declaration: {
      target: 'video',
      name: '样片',
      result: 'commit',
      dimensions: [
        { id: 'ui', name: 'UI 表现' },
        { id: 'motion', name: '动效' },
      ],
      scope: 'api/climb/scope',
      capture: 'api/climb/capture',
    },
  }

  list() {
    return [this.target]
  }

  find(target: string) {
    return target === 'video' ? this.target : null
  }

  async scope() {
    return { items: [{ id: 'p4_s2', label: '镜头 4.2', group: '镜头', detail: null }], problem: null }
  }

  async capture(_projectId: string, _target: ClimbTarget, request: ClimbCaptureRequest): Promise<ClimbCaptureResponse> {
    this.captures.push(request)
    if (this.pending > 0) {
      this.pending -= 1
      return { done: false, progress: '查到 3 秒' }
    }
    if (this.target.declaration.result === 'proposal') {
      const empty = (request.round ?? 0) > 0 && this.empty > 0
      if (empty) this.empty -= 1
      return {
        done: true,
        frames: [],
        report: '口播都从文案原样取【过】',
        failed: 0,
        problem: null,
        content: empty ? '' : `第 ${request.round} 轮的分镜`,
        empty,
      }
    }
    return {
      done: true,
      frames: [{ label: '镜头 4.2 · 停住', at: 1.5, scope: '镜头 4.2', mimeType: 'image/jpeg', data: 'AAAA' }],
      report: '亮度【过】',
      failed: 0,
      problem: null,
    }
  }
}

class FakeWorktrees {
  commits = 0
  removed: string[] = []
  provisioned: string[] = []
  readonly base: string

  constructor(base: string) {
    this.base = base
  }

  projectDir(projectId: string) {
    return join(this.base, projectId)
  }

  async create(input: { projectId: string; owner: string; from: string }) {
    const root = join(this.base, input.projectId, input.owner)
    mkdirSync(root, { recursive: true })
    const record: WorktreeRecord = {
      owner: input.owner,
      branch: `dfs/${input.owner}`,
      root,
      dir: root,
      base: 'base0000',
      from: input.from,
    }
    return { record, pending: 0 }
  }

  async provision(_projectId: string, _from: string, root: string) {
    this.provisioned.push(root)
    return 1
  }

  unchanged = 0

  async commitAll() {
    if (this.unchanged > 0) {
      this.unchanged -= 1
      return { commit: `commit${this.commits}`, files: [] }
    }
    this.commits += 1
    return { commit: `commit${this.commits}`, files: ['video/index.html'] }
  }

  async contains(_dir: string, commit: string) {
    return commit === 'commit1'
  }

  async checkout() {
    return true
  }

  async removeDir(_projectId: string, root: string) {
    this.removed.push(root)
  }

  async remove(_projectId: string, record: { root: string }) {
    this.removed.push(record.root)
    return []
  }
}

let db: Database
let data: ReturnType<typeof tempDir>
let provider: FakeProvider
let conversations: Conversations
let climbs: Climbs
let targets: FakeTargets
let worktrees: FakeWorktrees

function projectList(): ProjectSummary[] {
  return [{ id: PROJECT, name: PROJECT, title: null, dir: `/work/${PROJECT}`, openedAt: 0, problem: null }]
}

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
  provider = new FakeProvider()
  conversations = new Conversations({
    db,
    hub: new EventHub(),
    providers: [provider],
    projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: `/work/${id}` }) as never },
  })
  const orchestrator = new Orchestrator({
    conversations,
    projects: { list: projectList },
    providers: async () => [await provider.status()],
  })
  conversations.orchestration = orchestrator
  targets = new FakeTargets()
  worktrees = new FakeWorktrees(join(data.dir, 'worktrees'))
  climbs = new Climbs({
    db,
    conversations,
    orchestrator,
    worktrees: worktrees as never,
    targets,
    media: {
      save: (image) => ({ hash: 'a'.repeat(64), mimeType: image.mimeType, caption: image.caption }),
      path: () => null,
    },
    publish: () => {},
    sleep: async () => {},
  })
})

afterEach(async () => {
  await conversations.shutdown()
  db.close()
  data.remove()
})

function sessionOf(threadId: string) {
  return until(() => provider.sessions.filter((each) => each.ctx.threadId === threadId).at(-1) as FakeSession)
}

function reply(session: FakeSession, text: string) {
  session.ctx.sink.item(`msg:${text}:${session.turns.length}`, { type: 'assistant', text, streaming: false })
  session.ctx.sink.turnEnded({ status: 'completed' })
}

async function parent() {
  const thread = await conversations.create(PROJECT, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text: '爬坡',
  })
  reply(await sessionOf(thread.id), '好')
  return thread
}

function cards(threadId: string) {
  return conversations.store
    .threadItems(threadId)
    .flatMap(({ item }) => (item.type === 'card' ? [{ params: item.params, title: item.title, key: item.key }] : []))
}

async function prepared() {
  const thread = await parent()
  const climb = await climbs.prepare(thread.id, {
    dimensions: ['ui', 'nope'],
    scope: ['p4_s2'],
    maxRounds: 2,
    request: '字的层级清楚些',
    criteria: [{ text: '四角亮度不低于 12', source: 'style', dimension: 'ui' }],
  })
  return { thread, climb }
}

async function review(n: number, found: ClimbIssue['severity'][]) {
  const reviewerId = await until(() => climbs.store.round(climbsId, n)?.reviewerId ?? undefined)
  const session = await sessionOf(reviewerId)
  await climbs.review(reviewerId, { issues: issues(...found), summary: '还行' })
  reply(session, '')
  return session
}

let climbsId = ''

describe('一次爬坡', () => {
  it('准备：只收认得的维度、范围带名字、改的一方用父会话的助手，建成待开始', async () => {
    const { climb } = await prepared()
    climbsId = climb.id
    expect(climb.status).toBe('draft')
    expect(climb.settings.dimensions).toEqual(['ui'])
    expect(climb.scopeLabels).toEqual({ p4_s2: '镜头 4.2' })
    expect(climb.settings.improver).toMatchObject({ provider: 'claude', model: 'haiku' })
    expect(cards(climb.threadId)).toEqual([{ params: {}, title: climb.title, key: climb.id }])
  })

  it('先评原样，再一轮改、截帧、评，没有严重的问题就停，留下每轮的提交和问题', async () => {
    const { climb } = await prepared()
    climbsId = climb.id
    targets.pending = 1
    await climbs.start(climb.id)
    expect(worktrees.provisioned).toHaveLength(1)
    const reviewer = await review(0, ['critical', 'major'])
    expect(reviewer.turns[0]?.text).toContain('四角亮度不低于 12')
    expect(reviewer.turns[0]?.text).toContain('字的层级清楚些')
    expect(reviewer.turns[0]?.images).toHaveLength(1)
    const improver = await sessionOf(climb.improverId)
    expect(improver.turns[0]?.text).toContain('[严重] 镜头 1.1')
    expect(improver.ctx.cwd).toBe(join(data.dir, 'worktrees', PROJECT, climb.improverId))
    reply(improver, '把标题放大了')
    await review(1, ['major'])
    await climbs.idle(climb.id)
    const view = await climbs.view(climb.id)
    expect(view.status).toBe('stopped')
    expect(view.stopReason).toBe('clean')
    expect(view.rounds.map((round) => [round.n, round.status, round.commit, round.counts?.critical])).toEqual([
      [0, 'done', 'base0000', 1],
      [1, 'done', 'commit1', 0],
    ])
    expect(view.rounds[1]?.changes).toBe('把标题放大了')
    expect(view.recommended?.n).toBe(1)
    expect(cards(climb.threadId).filter((card) => card.params.part === 'summary')).toHaveLength(1)
    expect(targets.captures[0]).toMatchObject({ scope: ['p4_s2'], dimensions: ['ui'] })
  })

  it('改、评的会话只看到自己那份工具', async () => {
    const { climb } = await prepared()
    climbsId = climb.id
    await climbs.start(climb.id)
    const reviewerId = await until(() => climbs.store.round(climb.id, 0)?.reviewerId ?? undefined)
    expect(climbToolsFor(climbs, reviewerId, []).map((tool) => tool.name)).toEqual([HILL_CLIMB_REVIEW])
    expect(climbToolsFor(climbs, climb.threadId, []).map((tool) => tool.name)).toContain(HILL_CLIMB_PREPARE)
    expect(await callClimbTool(climbs, reviewerId, HILL_CLIMB_PREPARE, {})).toBeNull()
    await climbs.stop(climb.id)
  })

  it('改的一方没改文件：提醒一次，还是没改就停下写原因', async () => {
    const { climb } = await prepared()
    climbsId = climb.id
    worktrees.unchanged = 2
    await climbs.start(climb.id)
    await review(0, ['critical'])
    const improver = await sessionOf(climb.improverId)
    reply(improver, '改好了')
    await until(() => improver.turns.length === 2)
    expect(improver.turns[1]?.text).toBe(climbsAgentText.zh.noChanges)
    reply(improver, '改好了')
    await climbs.idle(climb.id)
    const view = await climbs.view(climb.id)
    expect(view).toMatchObject({ status: 'stopped', stopReason: 'failed', error: NO_CHANGE() })
    expect(view.rounds[1]?.changes).toBe('改好了')
  })

  it('负责人停下：在跑的会话停下，写负责人停下，出总结', async () => {
    const { climb } = await prepared()
    climbsId = climb.id
    await climbs.start(climb.id)
    await review(0, ['critical'])
    await sessionOf(climb.improverId)
    const stopped = await climbs.stop(climb.id)
    expect(stopped.status).toBe('stopped')
    expect(stopped.stopReason).toBe('owner')
    expect(climbs.store.round(climb.id, 1)?.status).toBe('interrupted')
    expect(cards(climb.threadId).filter((card) => card.params.part === 'summary')).toHaveLength(1)
  })

  it('工作台重启：在跑的写已中断，接着跑时从没做完的那一步接上，带上还没交的意见', async () => {
    const { climb } = await prepared()
    climbsId = climb.id
    await climbs.start(climb.id)
    await review(0, ['critical'])
    const improver = await sessionOf(climb.improverId)
    climbs.recover()
    expect(climbs.store.get(climb.id)?.status).toBe('interrupted')
    expect(climbs.store.round(climb.id, 1)?.status).toBe('interrupted')
    reply(improver, '改了一半')
    await climbs.idle(climb.id)
    climbs.note(climb.id, 0, '字一起进场')
    await climbs.resume(climb.id)
    await until(() => improver.turns.length === 2)
    expect(improver.turns[1]?.text).toContain('接着改完')
    expect(improver.turns[1]?.text).toContain('对原样：字一起进场')
    reply(improver, '改完了')
    await review(1, ['critical', 'major'])
    await until(() => improver.turns.length === 3)
    reply(improver, '又改了')
    await review(2, ['critical'])
    await climbs.idle(climb.id)
    expect((await climbs.view(climb.id)).stopReason).toBe('rounds')
  })

  it('意见交给下一轮改的一方；挑一轮发消息给父会话，合回后能删掉工作树', async () => {
    const { thread, climb } = await prepared()
    climbsId = climb.id
    await climbs.start(climb.id)
    await review(0, ['critical'])
    const improver = await sessionOf(climb.improverId)
    reply(improver, '改了')
    await review(1, ['critical'])
    await until(() => improver.turns.length === 2 || undefined)
    expect(improver.turns[1]?.text).not.toContain('负责人的意见')
    await climbs.stop(climb.id)
    climbs.note(climb.id, 1, '标题再大')
    expect(climbs.store.round(climb.id, 1)?.note).toBe('标题再大')
    await expect(climbs.pick(climb.id, 0)).rejects.toThrow('只能挑改过')
    await climbs.pick(climb.id, 1)
    const owner = await sessionOf(thread.id)
    expect(owner.turns.at(-1)?.text).toContain('commit1')
    const view = await climbs.view(climb.id)
    expect(view.merged).toBe(1)
    reply(owner, '合好了')
    const closed = await climbs.close(climb.id)
    expect(closed.status).toBe('closed')
    expect(worktrees.removed).toContain(join(data.dir, 'worktrees', PROJECT, climb.improverId))
  })
})

describe('另存建议的爬坡', () => {
  it('不开工作树：改和评在发起的会话的目录里，评审拿到插件给的这一轮的样子，不能挑一轮', async () => {
    targets.target.declaration.result = 'proposal'
    const { climb } = await prepared()
    climbsId = climb.id
    await climbs.start(climb.id)
    expect(worktrees.provisioned).toHaveLength(0)
    expect(climbs.store.get(climb.id)?.worktree).toBeNull()
    const first = await review(0, ['critical'])
    expect(first.ctx.cwd).toBe(`/work/${PROJECT}`)
    expect(first.turns[0]?.text).toContain('这一轮的样子：\n第 0 轮的分镜')
    const improver = await sessionOf(climb.improverId)
    expect(improver.ctx.cwd).toBe(`/work/${PROJECT}`)
    expect(improver.turns[0]?.text).toContain(`${climb.id} 的第 1 轮`)
    reply(improver, '把第 3 条拆成两条')
    const second = await review(1, ['major'])
    expect(second.turns[0]?.text).toContain('第 1 轮的分镜')
    await climbs.idle(climb.id)
    const view = await climbs.view(climb.id)
    expect(view).toMatchObject({ status: 'stopped', stopReason: 'clean', target: { result: 'proposal' } })
    expect(view.rounds.map((round) => [round.n, round.commit, round.content, round.changes])).toEqual([
      [0, null, '第 0 轮的分镜', null],
      [1, null, '第 1 轮的分镜', '把第 3 条拆成两条'],
    ])
    expect(targets.captures.map((capture) => [capture.climbId, capture.round, capture.root])).toEqual([
      [climb.id, 0, `/work/${PROJECT}`],
      [climb.id, 1, `/work/${PROJECT}`],
    ])
    await expect(climbs.pick(climb.id, 1)).rejects.toThrow('逐条采纳')
    const [hosted] = await climbs.host(PROJECT)
    expect(hosted?.improverThreadId).toBe(climb.improverId)
    expect(hosted?.rounds[1]?.review).toBe('还行')
  })

  it('改的一方没存下结果：提醒一次，还是没有就停下写原因', async () => {
    targets.target.declaration.result = 'proposal'
    targets.empty = 2
    const { climb } = await prepared()
    climbsId = climb.id
    await climbs.start(climb.id)
    await review(0, ['critical'])
    const improver = await sessionOf(climb.improverId)
    reply(improver, '改好了')
    await until(() => improver.turns.length === 2)
    expect(improver.turns[1]?.text).toBe(climbsAgentText.zh.noResult)
    reply(improver, '存了')
    await climbs.idle(climb.id)
    const view = await climbs.view(climb.id)
    expect(view).toMatchObject({ status: 'stopped', stopReason: 'failed', error: NOT_SAVED() })
    expect(view.rounds[1]?.changes).toBe('存了')
  })

  it('接着跑时不要工作树', async () => {
    targets.target.declaration.result = 'proposal'
    const { climb } = await prepared()
    climbsId = climb.id
    await climbs.start(climb.id)
    await review(0, ['critical'])
    const improver = await sessionOf(climb.improverId)
    climbs.recover()
    reply(improver, '改了一半')
    await climbs.idle(climb.id)
    await climbs.resume(climb.id)
    await until(() => improver.turns.length === 2)
    expect(improver.turns[1]?.text).toContain('接着改完')
    reply(improver, '改完了')
    await review(1, ['minor'])
    await climbs.idle(climb.id)
    expect((await climbs.view(climb.id)).stopReason).toBe('clean')
  })
})
