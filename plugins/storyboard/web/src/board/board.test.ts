import { describe, expect, it } from 'vitest'
import type { PanelView, ShotView, StoryboardState } from '../../../shared/api'
import { stageMarks } from './build-status'
import { type Comment, commentsText, contentText, snapshotPlans } from './comments'
import { designText } from './design'
import {
  clock,
  findShot,
  linesOfText,
  missingIn,
  missingItems,
  neighbour,
  neighbourShot,
  panelTitle,
  shotTitle,
} from './format'
import { playRequest, watchRequest } from './play-request'
import { refCard } from './ref-card'
import { VersionChain } from './versions'

function shot(id: string, patch: Partial<ShotView> = {}): ShotView {
  return {
    id,
    number: '1.1',
    version: 1,
    picture: '4-ab12cd',
    by: 'agent',
    at: 0,
    lines: [],
    motion: '',
    transition: '',
    hasHtml: true,
    frame: 'f',
    refs: [],
    versions: 1,
    build: null,
    design: { status: 'designed', changes: [], details: [] },
    ...patch,
  }
}

function panel(id: string, patch: Partial<PanelView> = {}, at = 0): PanelView {
  return {
    id,
    name: '',
    version: 1,
    by: 'agent',
    at: 0,
    lines: [{ id: `${id}_1`, text: `${id} 的口播` }],
    seconds: null,
    visual: '',
    style: { styleIds: [], notes: '' },
    layers: [],
    materials: [],
    usedRefs: [],
    notes: '',
    refs: [],
    versions: 1,
    build: null,
    design: { status: 'designed', changes: [], details: [] },
    uncovered: [],
    shots: [shot(`${id}_s1`, { number: `${at + 1}.1`, lines: [`${id}_1`] })],
    ...patch,
  }
}

const panels = [panel('hub1', { name: '神经中枢' }, 0), panel('hub2', {}, 1), panel('end1', {}, 2)]
const box = { x: 1, y: 2, width: 3, height: 4 }
const comment = (id: number, target: string, withBox = true): Comment => ({
  id,
  targets: [target],
  spot: withBox ? { node: 3, name: '左栏大字', text: '5.5', tag: '<div data-name="左栏大字">', box } : null,
  text: `第 ${id} 条\n换行`,
})

describe('意见填进对话', () => {
  it('写明哪个镜头、点的是什么、附图是哪个镜头，红框的号码对得上', () => {
    const comments = [comment(1, 'hub1_s1'), comment(2, 'end1_s1', false), comment(3, 'hub1_s1')]
    const plans = snapshotPlans(comments, panels)
    expect(plans).toEqual([
      {
        shot: 'hub1_s1',
        boxes: [
          { ...box, label: '1' },
          { ...box, label: '3' },
        ],
      },
      { shot: 'end1_s1', boxes: [] },
    ])
    const composed = commentsText(comments, panels, ['hub1_s1', 'end1_s1'])
    if (!composed.ok) throw new Error(composed.error)
    expect(composed.title).toBe('分镜意见 · 镜头 1.1 · 3 条')
    expect(composed.text).toContain(
      '1. 第 1 条的第 1 个镜头 1.1（镜头 ID hub1_s1），关键帧上的 左栏大字（<div data-name="左栏大字">，文字「5.5」）：\n   第 1 条\n   换行\n   现在：对应口播「hub1 的口播」；有关键帧；它的第 1 条：口播「hub1 的口播」；1 个镜头',
    )
    expect(composed.text).toContain('2. 第 3 条的第 1 个镜头 3.1（镜头 ID end1_s1）：')
    expect(composed.text).toContain('图 1 是镜头 1.1，图 2 是镜头 3.1')
    expect(composed.text).toContain('skill『拆粗分镜』（storyboard-rough）的「改分镜」')
    expect(composed.text).not.toContain('update_shot')
  })

  it('粗分镜：一条或几条一起写一句，带上第几条和现在的内容，不附图、不提关键帧', () => {
    const rough = [
      panel('a', {
        lines: [
          { id: 'a1', text: '你看我这个文件夹里' },
          { id: 'a2', text: '现在有100多个产品图' },
        ],
        visual: '切到访达的文件夹',
        materials: [
          {
            id: 'm1',
            what: '文件夹截图',
            ref: { kind: 'file', path: 'f.png' },
            state: null,
            segment: null,
            doubt: '',
            segmentProblem: null,
            media: null,
          },
          {
            id: 'm2',
            what: '录一段打开文件夹',
            ref: null,
            state: null,
            segment: null,
            doubt: '',
            segmentProblem: null,
            media: null,
          },
        ],
        notes: '快',
        shots: [],
      }),
      panel('b', { shots: [] }),
      panel('c', { shots: [] }),
    ]
    const comments: Comment[] = [
      { id: 1, targets: ['a', 'c'], spot: null, text: '并成一条' },
      { id: 2, targets: ['b'], spot: null, text: '删掉' },
    ]
    expect(snapshotPlans(comments, rough)).toEqual([])
    const composed = commentsText(comments, rough, [])
    if (!composed.ok) throw new Error(composed.error)
    expect(composed.title).toBe('分镜意见 · 第 1、3 条 · 2 条')
    expect(composed.text).toContain('1. 第 1、3 条一起：\n   并成一条')
    expect(composed.text).toContain(
      '   第 1 条分镜（分镜 ID a）现在：口播「你看我这个文件夹里 现在有100多个产品图」；画面描述「切到访达的文件夹」；配图素材：文件夹截图、录一段打开文件夹（暂无）；备注「快」；暂无镜头',
    )
    expect(composed.text).toContain('2. 第 2 条分镜（分镜 ID b）：\n   删掉\n   现在：口播「b 的口播」')
    expect(composed.text).not.toContain('look_at_keyframes')
    expect(composed.text).not.toContain('附图')
  })

  it('挑了参照效果的意见写上"参照效果《名字》"和 ID，开头点名 skill『参照效果』；没挑的不提效果库', () => {
    const effect = { id: 'eff_01KCEFFECT0000000000000000', name: 'card-story' }
    const picked = commentsText([{ id: 1, targets: ['hub1_s1'], spot: null, text: '讲得平', effect }], panels, [])
    if (!picked.ok) throw new Error(picked.error)
    expect(picked.text).toContain(
      `1. 第 1 条的第 1 个镜头 1.1（镜头 ID hub1_s1）：\n   讲得平\n   参照效果《card-story》（效果 ID ${effect.id}）\n   现在：`,
    )
    expect(picked.text).toContain('skill『参照效果』（effect-reference）')
    const plain = commentsText([{ id: 1, targets: ['hub1_s1'], spot: null, text: '讲得平' }], panels, [])
    if (!plain.ok) throw new Error(plain.error)
    expect(plain.text).not.toMatch(/效果/)
  })

  it('粗分镜和镜头一起写一句；说粗分镜时它画好的镜头写明没附图', () => {
    const comments: Comment[] = [{ id: 1, targets: ['hub1', 'hub2_s1'], spot: null, text: '拆开' }]
    const composed = commentsText(comments, panels, [])
    if (!composed.ok) throw new Error(composed.error)
    expect(composed.title).toBe('分镜意见 · 第 1 条和镜头 2.1 · 1 条')
    expect(composed.text).toContain('1. 第 1 条和镜头 2.1 一起：')
    expect(composed.text).toContain('镜头 1.1、2.1 的关键帧没有附图，用 look_at_keyframes 看')
  })

  it('超过四个的只附四张，没附的写明；一张都截不到也能填', () => {
    const many = [1, 2, 3, 4, 5].map((n) => panel(`s${n}`, {}, n - 1))
    const comments = many.map((item, index) => comment(index + 1, `${item.id}_s1`))
    expect(snapshotPlans(comments, many)).toHaveLength(4)
    const text = (snapshots: string[]) => {
      const composed = commentsText(comments, many, snapshots)
      return composed.ok ? composed.text : composed.error
    }
    expect(text(['s1_s1', 's2_s1', 's3_s1', 's4_s1'])).toContain('镜头 5.1 的关键帧没有附图')
    expect(text([])).toContain('镜头 1.1、2.1、3.1、4.1、5.1 的关键帧没有附图，用 look_at_keyframes 看')
    expect(commentsText([comment(1, 'gone')], many, [])).toMatchObject({ ok: false })
  })
})

describe('做设计和走到哪一步', () => {
  it('做设计：写明哪几条、现在的内容、已有的镜头，指向规矩的「做设计」，设计待更新的写改了什么', () => {
    const rough = panel('a', { shots: [], design: { status: 'rough', changes: [], details: [] }, visual: '真人' })
    const stale = panel(
      'b',
      {
        shots: [shot('b_s1', { number: '2.1', lines: ['b_1'], transition: '硬切' }), shot('b_s2', { number: '2.2' })],
        design: { status: 'stale', changes: ['镜头 2.1的口播'], details: ['镜头 2.1，口播：「旧」 → 「新」'] },
      },
      1,
    )
    const all = [rough, stale, panel('c', {}, 2)]
    const composed = designText([rough, stale], all, new Map([['b', new Set(['b_s2'])]]))
    expect(composed).toMatchObject({ ok: true, title: '设计 · 第 1、2 条 · 2 条' })
    const text = composed.ok ? composed.text : ''
    expect(text).toContain('第 1 条分镜 a（粗稿）')
    expect(text).toContain('画面描述：真人\n暂无镜头')
    expect(text).toContain('第 2 条分镜 b（设计待更新）')
    expect(text).toContain('- 镜头 2.1 b_s1（已设计）对应口播：b 的口播；过渡：硬切')
    expect(text).toContain('- 镜头 2.2 b_s2（已设计，这次要改）')
    expect(text).toContain('这次只重画标着"这次要改"的镜头')
    expect(text).toContain('- 镜头 2.1，口播：「旧」 → 「新」')
    expect(text).toContain('先读 skill『做设计』（storyboard-design）')
    expect(text).not.toMatch(/每一句都落在一个镜头上|look_at_keyframes/)
  })

  it('走到哪一步的气泡：写这一步的意思，待更新时列出改动', () => {
    const stale = {
      status: 'stale' as const,
      version: 1,
      at: 1,
      changes: ['镜头 1.1的风格'],
      details: [],
    }
    const [mark] = stageMarks(panel('a', { build: stale }))
    expect([mark?.label, mark?.note('panel'), mark?.changes]).toEqual([
      '画面待更新',
      '样片做好以后，下面几处有改动',
      ['镜头 1.1的风格'],
    ])
    const [rough] = stageMarks(panel('a', { design: { status: 'rough', changes: [], details: [] } }))
    expect([rough?.note('shot'), rough?.changes]).toEqual(['还没有关键帧', []])
  })

  it('走到哪一步：粗稿、已设计、已制作；设计待更新另外标出', () => {
    const labels = (patch: Partial<PanelView>) => stageMarks(panel('a', patch)).map((mark) => mark.label)
    const built = { status: 'built' as const, version: 1, at: 1, changes: [], details: [] }
    expect(labels({ design: { status: 'rough', changes: [], details: [] } })).toEqual(['粗稿'])
    expect(labels({})).toEqual(['已设计'])
    expect(labels({ build: built })).toEqual(['已制作'])
    const stale = { design: { status: 'stale' as const, changes: ['口播'], details: [] } }
    expect(labels(stale)).toEqual(['设计待更新'])
    expect(labels({ ...stale, build: { ...built, status: 'stale' } })).toEqual(['画面待更新', '设计待更新'])
  })
})

describe('镜头', () => {
  it('叫法是第几条的第几个镜头；前一个后一个跨过粗分镜', () => {
    const found = findShot(panels, 'hub2_s1')
    expect(found && shotTitle(found)).toBe('第 2 条的第 1 个镜头')
    expect([neighbourShot(panels, 'hub2_s1', 1), neighbourShot(panels, 'hub1_s1', -1)]).toEqual(['end1_s1', null])
  })
})

describe('显示', () => {
  it('还缺的：还没有的、不在了的，同一个只列一次，写明是哪几条', () => {
    const gone = { ref: 'project:a.png', label: 'a.png', missing: '项目里没有：a.png' }
    const todo = {
      id: 'm1',
      what: '录一段',
      ref: null,
      state: null,
      segment: null,
      doubt: '',
      segmentProblem: null,
      media: null,
    }
    const items = missingItems({
      panels: [
        panel('a', {
          materials: [
            todo,
            {
              id: 'm2',
              what: '',
              ref: { kind: 'file', path: 'a.png' },
              state: gone,
              segment: null,
              doubt: '',
              segmentProblem: null,
              media: null,
            },
          ],
          usedRefs: [gone, { ref: 'project:b.png', label: 'b.png', missing: null }],
        }),
        panel('b', { materials: [todo], usedRefs: [gone] }),
      ],
    } as Pick<StoryboardState, 'panels'>)
    expect(items.map((item) => [item.what, item.target, item.panels.map((found) => found.id)])).toEqual([
      ['录一段', { kind: 'material', id: 'm1' }, ['a', 'b']],
      ['项目里没有：a.png', { kind: 'ref', ref: 'project:a.png' }, ['a', 'b']],
    ])
    expect(items.map((item) => [item.name, item.gone])).toEqual([
      ['录一段', false],
      ['a.png', true],
    ])
    const onlyB = missingItems({
      panels: [panel('a', { materials: [todo], usedRefs: [] }), panel('b', { materials: [], usedRefs: [gone] })],
    } as Pick<StoryboardState, 'panels'>)
    expect(missingIn(onlyB, 'b').map((item) => item.key)).toEqual(['ref:project:a.png'])
    expect(missingIn(onlyB, null)).toHaveLength(2)
  })

  it('口播一行一句，空行不算；前一条后一条；没名字写第几条', () => {
    expect(linesOfText(' 一 \n\n二\n')).toEqual(['一', '二'])
    expect([neighbour(panels, 'hub2', 1), neighbour(panels, 'hub1', -1), neighbour(panels, 'end1', 1)]).toEqual([
      'end1',
      null,
      null,
    ])
    expect([panelTitle(panels, 'hub1'), panelTitle(panels, 'hub2'), panelTitle(panels, 'x')]).toEqual([
      '1 神经中枢',
      '第 2 条',
      'x',
    ])
  })

  it('今天的只写时刻', () => {
    const at = new Date(2026, 11, 2, 9, 5).getTime()
    expect(clock(at, at + 1000)).toBe('09:05')
    expect(clock(at, at + 48 * 3600_000)).toBe('12 月 2 日 09:05')
  })
})

describe('自己接着写不算冲突', () => {
  it('自己写过的版本接到最新，别人写的接不上', () => {
    const chain = new VersionChain()
    chain.advance('hub1', 3, 5)
    chain.advance('hub1', 5, 6)
    expect(chain.latest('hub1', 3)).toBe(6)
    expect(chain.latest('hub2', 3)).toBe(3)
    expect(chain.latest('hub1', 4)).toBe(4)
  })
})

describe('配图素材的一段', () => {
  const ASSET = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAB'
  const segmentOf = (patch: Partial<PanelView['materials'][number]> = {}): PanelView['materials'][number] => ({
    id: 'r1',
    what: '打开相册',
    ref: { kind: 'asset', assetId: ASSET },
    state: { ref: `asset:${ASSET}`, label: '04.mp4', missing: null },
    segment: { start: 239, end: 260 },
    doubt: '',
    segmentProblem: null,
    media: null,
    ...patch,
  })

  it('交给助手的内容写出起止，存疑跟在后面', () => {
    const text = contentText(panel('a', { materials: [segmentOf({ doubt: '也可能是 12:10 那段' })] }))
    expect(text).toContain('配图素材：打开相册 3:59.0–4:20.0（21.0 秒）（存疑：也可能是 12:10 那段）')
  })

  it('素材库里的素材点了在素材窗口里播这一段，工程里的文件、不在了的不能点', () => {
    expect(playRequest(segmentOf())).toEqual({ plugin: 'assets', params: { asset: ASSET, from: '239', to: '260' } })
    expect(playRequest(segmentOf({ segment: null }))).toEqual({ plugin: 'assets', params: { asset: ASSET } })
    expect(
      playRequest(segmentOf({ state: { ref: `asset:${ASSET}`, label: '04.mp4', missing: '素材库里没有了：04.mp4' } })),
    ).toBeNull()
    expect(playRequest(segmentOf({ ref: { kind: 'file', path: 'a.mp4' }, segment: null }))).toBeNull()
  })

  it('镜头在剪辑里看：只带镜头 ID；没有镜头时只开剪辑', () => {
    expect(watchRequest('p4_s2')).toEqual({ plugin: 'editor', params: { shot: 'p4_s2' } })
    expect(watchRequest(null)).toEqual({ plugin: 'editor', params: {} })
  })
})

describe('引用到对话的卡片', () => {
  it('粗分镜写第几条、ID、口播、镜头和 get_panels，交接 ID 按种类和 ID', () => {
    const card = refCard(panels, 'hub1')
    expect(card).toMatchObject({ kind: 'panel', title: '分镜 · 1 神经中枢', handoff: 'panel-hub1' })
    expect(card?.text.split('\n')).toEqual([
      '分镜表里的第 1 条「神经中枢」',
      '- ID：hub1',
      '- 口播：hub1 的口播',
      '- 镜头：1.1',
      '要看全文用 get_panels，panels 里写这个 ID',
    ])
  })

  it('镜头写在第几条、ID、自己的口播；认不出的 ID 没有卡片', () => {
    const card = refCard(panels, 'hub2_s1')
    expect(card).toMatchObject({ kind: 'shot', title: '镜头 · 2.1', handoff: 'shot-hub2_s1' })
    expect(card?.text).toContain('分镜表里第 2 条的镜头 2.1')
    expect(card?.text).toContain('- 口播：hub2 的口播')
    expect(refCard(panels, 'nope')).toBeNull()
  })
})
