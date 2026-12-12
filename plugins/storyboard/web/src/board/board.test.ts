import { VersionChain } from '@dfs/ui/lib/versions'
import { describe, expect, it } from 'vitest'
import type { PanelView, StoryboardState } from '../../../shared/api'
import { type Comment, commentsText, contentText } from './comments'
import { designText } from './design'
import { clock, linesOfText, missingIn, missingItems, neighbour, panelTitle } from './format'
import { playRequest } from './play-request'
import { refCard } from './ref-card'

function panel(id: string, patch: Partial<PanelView> = {}): PanelView {
  return {
    id,
    name: '',
    version: 1,
    by: 'agent',
    at: 0,
    lines: [{ id: `${id}_1`, text: `${id} 的口播` }],
    visual: '',
    materials: [],
    notes: '',
    versions: 1,
    unread: null,
    ...patch,
  }
}

const panels = [panel('hub1', { name: '神经中枢' }), panel('hub2'), panel('end1')]

describe('意见填进对话', () => {
  it('一条或几条一起写一句，带上第几条和现在的内容，不附图、不提关键帧', () => {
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
      }),
      panel('b'),
      panel('c'),
    ]
    const comments: Comment[] = [
      { id: 1, targets: ['a', 'c'], text: '并成一条' },
      { id: 2, targets: ['b'], text: '删掉' },
    ]
    const composed = commentsText(comments, rough)
    if (!composed.ok) throw new Error(composed.error)
    expect(composed.title).toBe('分镜意见 · 第 1、3 条 · 2 条')
    expect(composed.text).toContain('1. 第 1、3 条一起：\n   并成一条')
    expect(composed.text).toContain(
      '   第 1 条分镜（分镜 ID a）现在：口播「你看我这个文件夹里 现在有100多个产品图」；画面描述「切到访达的文件夹」；配图素材：文件夹截图、录一段打开文件夹（暂无）；备注「快」',
    )
    expect(composed.text).toContain('2. 第 2 条分镜（分镜 ID b）：\n   删掉\n   现在：口播「b 的口播」')
    expect(composed.text).toContain('skill『拆分镜』（storyboard-rough）的「改分镜」')
    expect(composed.text).not.toMatch(/look_at_keyframes|附图|镜头|粗分镜/)
    expect(commentsText([{ id: 1, targets: ['gone'], text: 'x' }], rough)).toMatchObject({ ok: false })
  })

  it('挑了参照效果的意见写上"参照效果《名字》"和 ID，开头点名 skill『参照效果』；没挑的不提效果库', () => {
    const effect = { id: 'eff_01KCEFFECT0000000000000000', name: 'card-story' }
    const picked = commentsText([{ id: 1, targets: ['hub1'], text: '讲得平', effect }], panels)
    if (!picked.ok) throw new Error(picked.error)
    expect(picked.text).toContain(`   讲得平\n   参照效果《card-story》（效果 ID ${effect.id}）\n   现在：`)
    expect(picked.text).toContain('skill『参照效果』（effect-reference）')
    const plain = commentsText([{ id: 1, targets: ['hub1'], text: '讲得平' }], panels)
    if (!plain.ok) throw new Error(plain.error)
    expect(plain.text).not.toMatch(/效果/)
  })
})

describe('做设计', () => {
  it('写明哪几条和现在的内容，交给镜头表的 skill『做设计』', () => {
    const picked = [panel('a', { visual: '真人' }), panels[1] as PanelView]
    const all = [picked[0] as PanelView, ...panels]
    const composed = designText(picked, all)
    expect(composed).toMatchObject({ ok: true, title: '设计 · 第 1、3 条 · 2 条' })
    const text = composed.ok ? composed.text : ''
    expect(text).toContain('画面描述：真人')
    expect(text).toContain('shotlist-design')
    expect(text).not.toMatch(/storyboard-design|look_at_keyframes|add_shots|粗分镜/)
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
        }),
        panel('b', {
          materials: [
            todo,
            {
              id: 'm3',
              what: '',
              ref: { kind: 'file', path: 'a.png' },
              state: gone,
              segment: null,
              doubt: '',
              segmentProblem: null,
              media: null,
            },
          ],
        }),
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
      panels: [
        panel('a', { materials: [todo] }),
        panel('b', {
          materials: [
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
        }),
      ],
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
})

describe('引用到对话的卡片', () => {
  it('分镜写第几条、ID、口播和 get_panels，交接 ID 按种类和 ID；认不出的 ID 没有卡片', () => {
    const card = refCard(panels, 'hub1')
    expect(card).toMatchObject({ kind: 'panel', title: '分镜 · 1 神经中枢', handoff: 'panel-hub1' })
    expect(card?.text.split('\n')).toEqual([
      '分镜表里的第 1 条「神经中枢」',
      '- ID：hub1',
      '- 口播：hub1 的口播',
      '要看全文用 get_panels，panels 里写这个 ID',
    ])
    expect(refCard(panels, 'nope')).toBeNull()
  })
})
