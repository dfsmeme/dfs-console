import { describe, expect, it } from 'vitest'
import type { MotionView, ShotListState, ShotView } from '../../../shared/api'
import { commentsText, commentWhere, snapshotPlans } from './comments'
import { issueCount, panelStarts } from './format'
import { designText, fillItems, fillText } from './hand-off'
import { relayCounts, relayNames, stripLayout, stripThumbWidth, tickStep } from './strip-layout'

function shot(id: string, number: number, lines: string[], panels: string[], extra: Partial<ShotView> = {}): ShotView {
  return {
    id,
    number,
    version: 1,
    by: 'agent',
    at: 0,
    lines,
    seconds: lines.length ? null : 2,
    voiceSeconds: null,
    panels,
    lineState: null,
    hasHtml: true,
    frame: 'k',
    refs: [],
    versions: 1,
    motions: [],
    blocks: null,
    unread: null,
    ...extra,
  }
}

function motion(id: string, from: number, to: number | null, extra: Partial<MotionView> = {}): MotionView {
  return {
    id,
    version: 1,
    by: 'agent',
    at: 0,
    from: `s${from}`,
    to: `s${to ?? from}`,
    span: to === null ? null : { from: from - 1, to: to - 1 },
    text: `${id} 的文字`,
    effect: null,
    versions: 1,
    unread: null,
    ...extra,
  }
}

function board(): ShotListState {
  return {
    projectId: 'prj',
    readOnlyReason: null,
    storyboardProblem: null,
    revision: 1,
    stamp: 1,
    version: 1,
    width: 1080,
    height: 1920,
    panels: [
      { id: 'p1', number: 1, name: '开场' },
      { id: 'p2', number: 2, name: '' },
    ],
    script: [
      { id: 'l1', text: '第一句。', panel: 'p1', take: null },
      { id: 'l2', text: '第二句，', panel: 'p1', take: null },
      { id: 'l3', text: '第三句。', panel: 'p2', take: null },
      { id: 'l4', text: '第四句。', panel: 'p2', take: null },
    ],
    uncovered: ['l4'],
    shots: [
      shot('s1', 1, ['l1'], ['p1'], { motions: ['m1'] }),
      shot('s2', 2, ['l2', 'l3'], ['p1', 'p2'], { motions: ['m1'] }),
      shot('s3', 3, [], [], { hasHtml: false, lineState: { lost: ['lx'], broken: null } }),
    ],
    motions: [motion('m1', 1, 2), motion('m2', 3, null)],
    seams: [
      { after: 's1', before: 's2', motions: ['m1'], relay: { kind: 'linked', names: ['卡'] } },
      { after: 's2', before: 's3', motions: [], relay: { kind: 'noFrame', names: [] } },
    ],
    relayProblem: null,
    engine: { project: null, problem: null },
    libraryError: null,
    owner: { undo: null, context: null, through: 0 },
  }
}

describe('镜头表上分镜的边界', () => {
  it('只在镜头开头就是这条分镜时画分隔线，跨进来的那条不另画', () => {
    const starts = panelStarts(board())
    expect([...starts.entries()].map(([shotId, panel]) => [shotId, panel.id])).toEqual([['s1', 'p1']])
  })
})

describe('要补全的地方', () => {
  it('没落进镜头的句、句子对不上的镜头、没盖住的接缝、范围对不上的动效都数进来', () => {
    const state = board()
    expect(issueCount(state)).toBe(4)
    const items = fillItems(state)
    expect(items).toHaveLength(4)
    expect(items[0]).toContain('l4')
    expect(items.join('\n')).toContain('第 2、3 个镜头之间')
    expect(items.join('\n')).toContain('m2')
    const text = fillText(state)
    expect(text.ok && text.text).toContain('shotlist-design')
  })
})

describe('交给助手的意见', () => {
  it('镜头和动效一起时写明是哪几个，动效带上范围和挂的效果', () => {
    const state = board()
    state.motions[0] = motion('m1', 1, 2, { effect: { id: 'e1', name: 'card-story', missing: false } })
    expect(commentWhere(state, ['s2', 'm1'], 'zh')).toBe('第 2 个镜头和动效 m1')
    const composed = commentsText(
      [
        { id: 1, targets: ['m1'], text: '这一整段走得太碎', effect: { id: 'e1', name: 'card-story' } },
        { id: 2, targets: ['s2'], text: '字再大一点', spot: null },
      ],
      state,
      ['s2'],
    )
    expect(composed.ok).toBe(true)
    if (!composed.ok) return
    expect(composed.text).toContain('动效 m1（第 1–2 个镜头）')
    expect(composed.text).toContain('挂着效果《card-story》')
    expect(composed.text).toContain('effect-reference')
    expect(composed.text).toContain('图 1 是第 2 个镜头')
  })

  it('意见对着的镜头删了就不填', () => {
    const composed = commentsText([{ id: 1, targets: ['gone'], text: 'x' }], board(), [])
    expect(composed.ok).toBe(false)
  })

  it('截图只截有关键帧的镜头，框上标第几条意见', () => {
    const plans = snapshotPlans(
      [
        { id: 1, targets: ['s3'], text: 'a' },
        {
          id: 2,
          targets: ['s1'],
          text: 'b',
          spot: { node: 1, name: '标题', text: '', tag: '<h1>', box: { x: 1, y: 2, width: 3, height: 4 } },
        },
      ],
      board(),
    )
    expect(plans).toEqual([{ shot: 's1', boxes: [{ x: 1, y: 2, width: 3, height: 4, label: '2' }] }])
  })
})

describe('重画关键帧', () => {
  it('按镜头表的顺序写第几个和 ID', () => {
    const text = designText(board(), ['s2', 's1'])
    expect(text.ok && text.text).toContain('第 1、2 个镜头')
  })
})

describe('镜头带', () => {
  it('每个镜头按时长排：有口播按 voiceSeconds，没口播按秒数，都没有的按 1.5 秒并标估的', () => {
    const state = board()
    state.shots = [
      shot('s1', 1, ['l1'], ['p1'], { voiceSeconds: 2 }),
      shot('s2', 2, ['l2', 'l3'], ['p1', 'p2'], { voiceSeconds: 4 }),
      shot('s3', 3, [], [], { seconds: null }),
      shot('s4', 4, [], [], { seconds: 3 }),
    ]
    const layout = stripLayout(state)
    expect(layout.shots.map((entry) => [entry.start, entry.seconds, entry.estimated])).toEqual([
      [0, 2, false],
      [2, 4, false],
      [6, 1.5, true],
      [7.5, 3, false],
    ])
    expect(layout.total).toBe(10.5)
    expect(fillItems(state)).toContain('第 3 个镜头（s3）没有口播也没写秒数，写上 seconds')
  })

  it('分镜从第一句所在的镜头画到最后一句所在的镜头，跨两条的镜头两块各占一半；后面没口播的镜头空着', () => {
    const state = board()
    state.shots = [
      shot('s1', 1, ['l1'], ['p1'], { voiceSeconds: 2 }),
      shot('s2', 2, ['l2', 'l3'], ['p1', 'p2'], { voiceSeconds: 4 }),
      shot('s3', 3, [], [], { seconds: 2 }),
    ]
    expect(stripLayout(state).panels.map((panel) => [panel.id, panel.start, panel.end])).toEqual([
      ['p1', 0, 4],
      ['p2', 4, 6],
    ])
  })

  it('动效从第一个镜头盖到最后一个，重叠的另起一行；范围坏了的另列', () => {
    const state = board()
    state.motions = [motion('m1', 1, 2), motion('m2', 2, 2), motion('m3', 3, 3), motion('m4', 1, null)]
    const layout = stripLayout(state)
    expect(layout.motions.map((band) => [band.motion.id, band.lane, band.long])).toEqual([
      ['m1', 0, true],
      ['m2', 1, false],
      ['m3', 0, false],
    ])
    expect(layout.lanes).toBe(2)
    expect(layout.lost.map((item) => item.id)).toEqual(['m4'])
  })

  it('接力数、断开数和要描边的名字都按接缝的判断来；截图只取几档宽，刻度按缩放挑', () => {
    const seams = [
      { after: 's1', before: 's2', motions: ['m1'], relay: { kind: 'linked' as const, names: ['卡'] } },
      { after: 's2', before: 's3', motions: ['m1'], relay: { kind: 'unrelayed' as const, names: [] } },
      { after: 's3', before: 's4', motions: [], relay: { kind: 'apart' as const, names: [] } },
    ]
    expect(relayCounts(seams)).toEqual({ linked: 1, unrelayed: 1 })
    expect([...(relayNames(seams).get('s2') ?? [])]).toEqual(['卡'])
    expect([40, 56, 57, 100, 400].map((width) => stripThumbWidth(width, 1080))).toEqual([112, 112, 224, 224, 720])
    expect(stripThumbWidth(400, 600)).toBe(600)
    expect([100, 30, 2].map(tickStep)).toEqual([1, 2, 30])
  })
})
