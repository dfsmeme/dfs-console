import type { HostClimb, HostClimbRound } from '@dfs/contracts'
import { ASSET_A, cleanTempDirs } from '@dfs/plugin-server/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClimbProposalsResponse, ClimbProposalsView, ClimbsResponse } from '../shared/climb.ts'
import { createApp } from './app.ts'
import { adopt, type ClimbBase, itemsOf, parseDraft, scopePanels, voiceCheck } from './climb-plan.ts'
import { ClimbProposals, NOT_IMPROVER, parseEdits } from './climb-service.ts'
import { StoryboardTools, TOOL } from './mcp.ts'
import { owner, panelOf, type Setup, setup } from './testing.ts'
import { emptyUsedIds } from './used-ids.ts'

const SCRIPT = '第一句。第二句。第三句。第四句。'
const IMPROVER = 'thr_improver'
const TURN = { threadId: IMPROVER, turnId: 'turn_1' }

function board(s: Setup) {
  owner(s, [
    { op: 'update_board', script: SCRIPT },
    {
      op: 'add_panels',
      panels: [
        { id: 'a', lines: ['第一句。', '第二句。'], visual: '甲', materials: [{ what: '录屏甲' }] },
        { id: 'b', lines: ['第三句。'], visual: '乙' },
        { id: 'c', lines: ['第四句。'], visual: '丙' },
      ],
    },
  ])
}

function round(n: number, status: HostClimbRound['status'], issues: HostClimbRound['issues'] = null): HostClimbRound {
  return {
    n,
    status,
    commit: null,
    changes: null,
    frames: [],
    report: null,
    failed: 0,
    issues,
    review: null,
    note: null,
  }
}

class FakeClimbs {
  available = true
  climbs: HostClimb[] = []
  async list() {
    return this.climbs
  }
  set(status: HostClimb['status'], rounds: HostClimbRound[], recommended: number | null = null) {
    this.climbs = [
      {
        id: 'clm_1',
        title: '理一遍',
        target: 'storyboard',
        status,
        threadId: 'thr_parent',
        improverThreadId: IMPROVER,
        link: '/p/x?card=1',
        rounds,
        recommended,
      },
    ]
  }
}

const SPLIT = [
  {
    id: 'a',
    lines: ['第一句。'],
    visual: '甲一',
    why: '一条一个主语',
  },
  { from: ['a'], lines: ['第二句。'], visual: '甲二', materials: [{ what: '截图乙' }] },
  { id: 'b', lines: ['第三句。'], visual: '乙' },
  { id: 'c', lines: ['第四句。'], visual: '丙' },
]

function capture(n: number) {
  return { root: '/', scope: [], dimensions: [], waitSeconds: 0, climbId: 'clm_1', round: n }
}

let s: Setup
let host: FakeClimbs
let climbs: ClimbProposals

beforeEach(() => {
  s = setup()
  board(s)
  host = new FakeClimbs()
  climbs = new ClimbProposals({ service: s.service, db: s.db, host, now: () => 5 })
})

afterEach(() => cleanTempDirs())

function baseOf(scope: string[] = []): ClimbBase {
  const panels = structuredClone(scopePanels(s.service.board, scope))
  return { scope: panels.map((panel) => panel.id), panels }
}

function drafts(input: unknown, base = baseOf()) {
  const parsed = parseDraft(input, base, new Set(s.service.board.panels.map((panel) => panel.id)))
  if (typeof parsed === 'string') throw new Error(parsed)
  return parsed
}

describe('一轮的结果分成几处建议', () => {
  it('拆开：沿用原 ID 的和拆出来的是一处，没动的不列', () => {
    const base = baseOf()
    const items = itemsOf(base, drafts(SPLIT, base))
    expect(items).toEqual([{ key: 'a', kind: 'split', moved: false, originals: ['a'], proposals: ['a', 'n1'] }])
  })

  it('合并和挪动分开列，挪动的写明', () => {
    const base = baseOf()
    const items = itemsOf(
      base,
      drafts(
        [
          { id: 'c', lines: ['第四句。'], visual: '丙' },
          { id: 'a', from: ['a', 'b'], lines: ['第一句。', '第二句。', '第三句。'], visual: '甲乙' },
        ],
        base,
      ),
    )
    expect(items.map((item) => [item.key, item.kind, item.moved])).toEqual([
      ['c', 'move', true],
      ['a+b', 'merge', false],
    ])
  })

  it('沿用的条、素材没写的字段照原来的，不算改动', () => {
    const base = baseOf()
    const material = panelOf(s, 'a').materials[0]?.id
    const items = itemsOf(base, drafts([{ id: 'a', materials: [{ id: material }] }, { id: 'b' }, { id: 'c' }], base))
    expect(items).toEqual([])
  })

  it('不在范围里的 ID 说清楚', () => {
    const base = baseOf(['a'])
    expect(parseDraft([{ id: 'b', lines: ['第三句。'] }], base, new Set(['a', 'b', 'c']))).toContain(
      '不在这次爬坡的范围里',
    )
  })

  it('采纳拆开：原来的句 ID、录音段和素材跟着走，新的一条接在后面', () => {
    const take = { assetId: ASSET_A, start: 2, end: 3.5 }
    const said = panelOf(s, 'a').lines.map((line, at) => (at === 1 ? { ...line, take } : line))
    owner(s, [{ op: 'update_panel', id: 'a', lines: said }])
    const base = baseOf()
    const all = drafts(SPLIT, base)
    const before = panelOf(s, 'a').lines.map((line) => line.id)
    const adoption = adopt(s.service.board, all, itemsOf(base, all), {}, emptyUsedIds())
    if (typeof adoption === 'string') throw new Error(adoption)
    owner(s, adoption.ops, '采纳')
    const order = s.service.board.panels.map((panel) => panel.id)
    const added = adoption.mapping.n1 as string
    expect(order).toEqual(['a', added, 'b', 'c'])
    expect(panelOf(s, 'a').lines.map((line) => line.id)).toEqual([before[0]])
    expect(panelOf(s, added).lines.map((line) => line.id)).toEqual([before[1]])
    expect(panelOf(s, added).lines[0]?.take).toEqual(take)
    expect(panelOf(s, added).materials.map((material) => material.what)).toEqual(['截图乙'])
  })

  it('改了字、丢了句子拦住采纳', () => {
    const base = baseOf()
    const all = drafts(
      [
        { id: 'a', lines: ['第一句话。', '第二句。'], visual: '甲' },
        { id: 'b', lines: [], visual: '乙' },
        { id: 'c', lines: ['第四句。'], visual: '丙' },
      ],
      base,
    )
    const adoption = adopt(s.service.board, all, itemsOf(base, all), {}, emptyUsedIds())
    if (typeof adoption === 'string') throw new Error(adoption)
    const check = voiceCheck(SCRIPT, s.service.board, adoption.board, new Set(['a', 'b']), (id) => id)
    expect(check.altered).toEqual(['a的口播「第一句话。」不在文案里'])
    expect(check.lost).toEqual(['第三句。'])
  })
})

describe('分镜的爬坡', () => {
  async function started(rounds = [round(0, 'done'), round(1, 'improving')]) {
    host.set('running', [round(0, 'capturing')])
    const zero = await climbs.capture(capture(0))
    host.set('running', rounds)
    return zero
  }

  it('评原样：存下范围的原样，给评审的是文字和检查', async () => {
    const zero = await started()
    expect(zero.done && zero.content).toContain('第 1 个分镜（a）')
    expect(zero.done && zero.report).toContain('【过】')
    const empty = await climbs.capture(capture(1))
    expect(empty.done && empty.empty).toBe(true)
  })

  it('别的工作台的远程会话在爬坡进行时照常写分镜，但不能替改的一方存一轮', async () => {
    await started()
    const remote = new StoryboardTools(s.service, { threadId: 'remote:peer_x:thr_y', turnId: 't' }, climbs)
    const changed = await remote.call(TOOL.updatePanel, {
      panel: 'a',
      version: panelOf(s, 'a').version,
      visual: '远程改',
    })
    expect(changed.isError).toBeUndefined()
    const saved = await remote.call(TOOL.saveClimbRound, { climb: 'clm_1', round: 1, panels: SPLIT })
    expect(saved.isError).toBe(true)
  })

  it('改的一方不能写分镜，存一轮返回检查；别的会话照常写', async () => {
    await started()
    const tools = new StoryboardTools(s.service, TURN, climbs)
    const refused = await tools.call(TOOL.updatePanel, { panel: 'a', version: 1, visual: '改' })
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain(NOT_IMPROVER())
    const read = await tools.call(TOOL.getClimbRound, { climb: 'clm_1' })
    expect(JSON.parse((read.content[0] as { text: string }).text).round).toBe(0)
    const saved = await tools.call(TOOL.saveClimbRound, { climb: 'clm_1', round: 1, panels: SPLIT })
    expect(saved.isError).toBeUndefined()
    const body = JSON.parse((saved.content[0] as { text: string }).text)
    expect(body.changes).toEqual(['第 1 个分镜拆成 2 个分镜'])
    expect(body.checks).not.toContain('没过')
    const wrongRound = await tools.call(TOOL.saveClimbRound, { climb: 'clm_1', round: 2, panels: SPLIT })
    expect(JSON.stringify(wrongRound.content)).toContain('round 写 1')
    const other = new StoryboardTools(s.service, { threadId: 'thr_other', turnId: 't' }, climbs)
    const changed = await other.call(TOOL.updatePanel, { panel: 'a', version: panelOf(s, 'a').version, visual: '改' })
    expect(changed.isError).toBeUndefined()
    const captured = await climbs.capture(capture(1))
    expect(captured.done && captured.content).toContain('（n1）')
  })

  it('停下以后按条列出、采纳成新的一版、不要的能恢复；重开还在', async () => {
    await started()
    await climbs.save(IMPROVER, 'clm_1', 1, [
      ...SPLIT.slice(0, 2),
      { id: 'b', lines: ['第三句。'], visual: '乙改', why: '写清楚' },
      SPLIT[3],
    ])
    host.set(
      'stopped',
      [round(0, 'done', [{ severity: 'major', scope: 'a', at: null, text: '两个主语' }]), round(1, 'done', [])],
      1,
    )
    const view = await climbs.proposals('clm_1', null)
    expect(view.round).toBe(1)
    expect(view.items.map((item) => [item.key, item.label])).toEqual([
      ['a', '第 1 个分镜拆成 2 个分镜'],
      ['b', '第 2 个分镜'],
    ])
    const [split, changed] = view.items as [ClimbProposalsView['items'][0], ClimbProposalsView['items'][0]]
    expect(split.before.map((issue) => issue.text)).toEqual(['两个主语'])
    expect(split.why).toEqual(['一条一个主语'])
    expect(split.proposals.map((panel) => panel.number)).toEqual([1, 2])
    expect(changed.originals[0]?.visual).toBe('乙')
    expect((await climbs.list()).climbs[0]?.pending).toBe(2)

    const first = await climbs.adopt('', 'clm_1', 1, ['a'], {})
    expect(first.ok).toBe(true)
    const numbered = await climbs.proposals('clm_1', 1)
    expect(numbered.items.find((item) => item.key === 'b')?.proposals[0]?.number).toBe(3)
    const written = await climbs.adopt('', 'clm_1', 1, ['b'], parseEdits({ b: { visual: '乙再改' } }))
    expect(written.ok).toBe(true)
    expect(panelOf(s, 'b').visual).toBe('乙再改')
    const reopened = new ClimbProposals({ service: s.service, db: s.db, host })
    const after = await reopened.proposals('clm_1', 1)
    expect(after.items.map((item) => item.decision)).toEqual(['adopted', 'adopted'])
    expect(after.items[1]?.originals[0]?.visual).toBe('乙')
    expect(after.items[0]?.originals.map((panel) => panel.lines.length)).toEqual([2])
    expect((await reopened.list()).climbs[0]?.pending).toBe(0)
    expect(s.service.board.panels).toHaveLength(4)
    expect(s.service.versions('b').length).toBeGreaterThan(1)
  })

  it('不要的能恢复，全部采纳只采没处理的', async () => {
    await started()
    await climbs.save(IMPROVER, 'clm_1', 1, [
      ...SPLIT.slice(0, 2),
      { id: 'b', lines: ['第三句。'], visual: '乙改' },
      SPLIT[3],
    ])
    host.set('stopped', [round(0, 'done', []), round(1, 'done', [])], 1)
    await climbs.reject('clm_1', 1, ['a'])
    const all = await climbs.adopt('', 'clm_1', 1, null, {})
    expect(all.ok).toBe(true)
    expect(s.service.board.panels).toHaveLength(3)
    await climbs.restore('clm_1', 1, ['a'])
    expect((await climbs.list()).climbs[0]?.pending).toBe(1)
    await climbs.adopt('', 'clm_1', 1, null, {})
    expect(s.service.board.panels).toHaveLength(4)
  })

  it('采纳拆开时新的一条避开删过的编号，撤销采纳后再采纳也不接用', async () => {
    owner(s, [{ op: 'add_panels', panels: [{ name: '临时', notes: '临时备注' }] }])
    expect(panelOf(s, 'p1').notes).toBe('临时备注')
    owner(s, [{ op: 'remove_panel', id: 'p1' }])
    await started()
    await climbs.save(IMPROVER, 'clm_1', 1, SPLIT)
    host.set('stopped', [round(0, 'done', []), round(1, 'done', [])], 1)
    expect((await climbs.adopt('', 'clm_1', 1, ['a'], {})).ok).toBe(true)
    expect(s.service.board.panels.map((panel) => panel.id)).toEqual(['a', 'p2', 'b', 'c'])
    expect(s.service.versions('p2')).toHaveLength(1)
    expect(s.service.undo('').ok).toBe(true)
    expect((await climbs.adopt('', 'clm_1', 1, ['a'], {})).ok).toBe(true)
    expect(s.service.board.panels.map((panel) => panel.id)).toEqual(['a', 'p3', 'b', 'c'])
  })

  it('撤销采纳以后这几处回到待定', async () => {
    await started()
    await climbs.save(IMPROVER, 'clm_1', 1, [
      ...SPLIT.slice(0, 2),
      { id: 'b', lines: ['第三句。'], visual: '乙改' },
      SPLIT[3],
    ])
    host.set('stopped', [round(0, 'done', []), round(1, 'done', [])], 1)
    await climbs.adopt('', 'clm_1', 1, ['a'], {})
    await climbs.adopt('', 'clm_1', 1, ['b'], {})
    expect(s.service.undo('').ok).toBe(true)
    expect(panelOf(s, 'b').visual).toBe('乙')
    const view = await climbs.proposals('clm_1', 1)
    expect(view.items.map((item) => item.decision)).toEqual(['adopted', null])
    expect((await climbs.adopt('', 'clm_1', 1, ['b'], {})).ok).toBe(true)
    expect(panelOf(s, 'b').visual).toBe('乙改')
  })

  it('改了字的建议采纳不了', async () => {
    await started()
    await climbs.save(IMPROVER, 'clm_1', 1, [
      { id: 'a', lines: ['第一句话。', '第二句。'], visual: '甲' },
      { id: 'b', lines: ['第三句。'], visual: '乙' },
      { id: 'c', lines: ['第四句。'], visual: '丙' },
    ])
    host.set('stopped', [round(0, 'done', []), round(1, 'done', [])], 1)
    const view = await climbs.proposals('clm_1', null)
    expect(view.items[0]?.blocked).toContain('不在文案里')
    await expect(climbs.adopt('', 'clm_1', 1, ['a'], {})).rejects.toThrow('没有采纳')
  })

  it('接口：列表、按条看、采纳', async () => {
    await started()
    await climbs.save(IMPROVER, 'clm_1', 1, SPLIT)
    host.set('stopped', [round(0, 'done', []), round(1, 'done', [])], 1)
    const app = createApp({ service: s.service, library: s.library, media: s.media, climbs })
    const listed = (await (await app.request('/api/climbs')).json()) as ClimbsResponse
    expect(listed.climbs[0]?.pending).toBe(1)
    const view = (await (await app.request('/api/climbs/clm_1')).json()) as ClimbProposalsResponse
    expect(view.ok).toBe(true)
    const adopted = await app.request('/api/climbs/clm_1/adopt', {
      method: 'POST',
      body: JSON.stringify({ round: 1, all: true }),
    })
    expect(((await adopted.json()) as { ok: boolean }).ok).toBe(true)
    expect(s.service.board.panels).toHaveLength(4)
    const bad = await app.request('/api/climb/capture', { method: 'POST', body: '{}' })
    expect(bad.status).toBe(400)
  })
})
