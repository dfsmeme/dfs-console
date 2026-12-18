import { describe, expect, it } from 'vitest'
import { HANDOFF_CARD_LIMIT, type PickInfo } from '../../../shared/api'
import {
  addHandoff,
  composerAddition,
  FALLBACK_TITLE_MAX,
  type HandoffDraft,
  handoffDraft,
  hasDraftLine,
  imageBudget,
  isHandoffCompose,
  outgoingMessage,
  refillCards,
  removeDraftLine,
  shownCards,
  stackNotes,
  textAfterSend,
} from './handoff'
import { appendComposerText } from './view-bridge'

const PICK: PickInfo = {
  composition: { id: 'Main', width: 1920, height: 1080, fps: 30, durationInFrames: 300 },
  frame: 45,
  target: { name: 'Title', kind: 'element', at: { file: 'remotion/src/hook.tsx', line: 3, column: 1 } },
  components: [],
  text: '投流',
  box: null,
}

const IMAGE = { data: 'aGk=', mimeType: 'image/png' as const }

function image(name: string) {
  return { data: name, mimeType: 'image/png' as const }
}

describe('视图填进输入框的内容', () => {
  it('只有一段话时照旧接进输入框，带标题、截图或选中信息时是一张卡片', () => {
    expect(isHandoffCompose({ text: '换成 m02' })).toBe(false)
    expect(isHandoffCompose({ text: 'a', title: '审片批注 · C8' })).toBe(true)
    expect(isHandoffCompose({ text: 'a', images: [IMAGE] })).toBe(true)
    expect(isHandoffCompose({ text: 'a', pick: PICK })).toBe(true)
  })

  it('卡片带着标题、全文、截图、选中信息、交接 ID 和放进输入框的那句', () => {
    expect(
      handoffDraft(
        { text: ' 审片批注：C8\n批注 ', title: '审片批注 · C8', images: [IMAGE], handoff: 'review-1', draft: ' 改 ' },
        'k1',
      ),
    ).toEqual({
      key: 'k1',
      title: '审片批注 · C8',
      text: '审片批注：C8\n批注',
      images: [IMAGE],
      pick: null,
      handoff: 'review-1',
      draft: '改',
    })
  })

  it('没给标题时用选中的东西，或者全文的第一行', () => {
    expect(handoffDraft({ text: '改小', pick: PICK }, 'k').title).toBe('Title「投流」')
    const long = '长'.repeat(FALLBACK_TITLE_MAX + 5)
    expect(handoffDraft({ text: `${long}\n第二行`, images: [IMAGE] }, 'k').title).toBe(
      `${'长'.repeat(FALLBACK_TITLE_MAX)}…`,
    )
  })

  it('卡片的 draft 放进输入框，卡片里是全文；没带 draft 的卡片不往输入框里放字', () => {
    const swap = {
      text: '选中的这段视频：film.mp4',
      title: '换素材 · film.mp4 → m03.mp4',
      draft: ' 把这段换成 m03.mp4 ',
    }
    expect(composerAddition(swap)).toBe('把这段换成 m03.mp4')
    expect(handoffDraft(swap, 'k').text).toBe('选中的这段视频：film.mp4')
    expect(composerAddition({ text: 'x', title: '卡片' })).toBe('')
    expect(composerAddition({ text: '换成 m02' })).toBe('换成 m02')
    expect(composerAddition({ text: '换成 m02', draft: '快一点' })).toBe('换成 m02\n快一点')
  })
})

function card(key: string, extra: Partial<HandoffDraft> = {}): HandoffDraft {
  return {
    key,
    title: `审片批注 · ${key}`,
    text: `审片批注：${key}`,
    images: [],
    pick: null,
    handoff: null,
    draft: '',
    ...extra,
  }
}

describe('输入框上方叠着几张卡片', () => {
  it(`新来的接在后面，不替换旧的；满 ${HANDOFF_CARD_LIMIT} 张就不收`, () => {
    let cards: HandoffDraft[] = []
    for (let index = 0; index < HANDOFF_CARD_LIMIT; index++) {
      cards = addHandoff(cards, card(`c${index}`)) ?? cards
    }
    expect(cards.map((entry) => entry.key)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4'])
    expect(addHandoff(cards, card('c9'))).toBeNull()
  })

  it('交接 ID 和已有的一张相同时在原处换成新的，满了也收', () => {
    const cards = ['a', 'b', 'c', 'd', 'e'].map((key) => card(key, { handoff: `h-${key}` }))
    const replaced = addHandoff(cards, card('b2', { handoff: 'h-b', title: '新的' }))
    expect(replaced?.map((entry) => entry.key)).toEqual(['a', 'b2', 'c', 'd', 'e'])
    expect(addHandoff([card('x')], card('y'))?.map((entry) => entry.key)).toEqual(['x', 'y'])
  })

  it('两张以上写明一起发；放满了、截图超出一条消息的上限时说清楚', () => {
    expect(stackNotes([card('a')])).toEqual([])
    expect(stackNotes([card('a'), card('b')])).toEqual([{ tone: 'muted', text: '2 张卡片' }])
    const full = ['a', 'b', 'c', 'd', 'e'].map((key) => card(key, { images: key === 'a' ? [] : [IMAGE, IMAGE] }))
    expect(stackNotes(full).map((note) => note.tone)).toEqual(['warning', 'warning'])
    expect(stackNotes(full)[1]?.text).toBe('截图共 8 张，超出上限，只发送最新的 4 张')
  })
})

describe('删掉卡片时一起删掉它带进输入框的那句', () => {
  it('没改过就删掉那一行，别的行留着', () => {
    let text = appendComposerText('', '标题字小一点')
    text = appendComposerText(text, '把这段换成 m02.mp4')
    expect(removeDraftLine(text, '标题字小一点')).toBe('把这段换成 m02.mp4')
    expect(removeDraftLine(text, '把这段换成 m02.mp4')).toBe('标题字小一点')
    expect(removeDraftLine(`先看看\n${text}\n再说`, '标题字小一点')).toBe('先看看\n把这段换成 m02.mp4\n再说')
  })

  it('改过了就不动；只算整行，不删一行里的一部分', () => {
    expect(removeDraftLine('标题字小一点点', '标题字小一点')).toBe('标题字小一点点')
    expect(removeDraftLine('把标题字小一点', '标题字小一点')).toBe('把标题字小一点')
    expect(removeDraftLine('别的', '')).toBe('别的')
    expect(hasDraftLine('a\n改小\nb', '改小')).toBe(true)
    expect(hasDraftLine('a 改小', '改小')).toBe(false)
  })

  it('一样的两句只删后面那句', () => {
    expect(removeDraftLine('改小\n中间\n改小', '改小')).toBe('改小\n中间')
  })
})

describe('按发送时发出去的消息', () => {
  it('没有卡片时只发写的话；什么都没有就不发', () => {
    expect(outgoingMessage([], '  ')).toBeNull()
    expect(outgoingMessage([], ' 改小 ')).toEqual({ message: { text: '改小' }, handoffs: [] })
  })

  it('一张卡片：截图和选中信息跟着卡片走，交接 ID 发出后告诉视图', () => {
    const review = card('C8', { images: [IMAGE], handoff: 'review-1' })
    expect(outgoingMessage([review], ' 先改第一条 ')).toEqual({
      message: { text: '先改第一条', cards: [{ title: review.title, text: review.text, images: [IMAGE] }] },
      handoffs: ['review-1'],
    })
    expect(outgoingMessage([review], '  ')?.message.text).toBe('')
  })

  it('几张卡片一起发；输入框里还原样留着的那句标成这张卡片的要求', () => {
    const pick = card('pick', { title: '选中 · 投流', pick: PICK, images: [IMAGE], draft: '标题字小一点' })
    const swap = card('swap', { title: '换素材', draft: '换成 m02' })
    const review = card('C8', { handoff: 'review-1' })
    const out = outgoingMessage([pick, swap, review], '标题字小一点\n换成 m02 吧')
    expect(out?.handoffs).toEqual(['review-1'])
    expect(out?.message.cards).toEqual([
      { title: '选中 · 投流', text: pick.text, pick: PICK, images: [IMAGE], request: '标题字小一点' },
      { title: '换素材', text: swap.text },
      { title: review.title, text: review.text },
    ])
  })

  it('截图加起来超过一条消息的上限时只带最新的，没带的数写在卡片上', () => {
    const cards = [
      card('a', { images: [image('a1'), image('a2')] }),
      card('b', { images: [image('b1'), image('b2')] }),
      card('c', { images: [image('c1'), image('c2'), image('c3')] }),
    ]
    expect(imageBudget(cards)).toEqual([
      { kept: [], omitted: 2 },
      { kept: [image('b2')], omitted: 1 },
      { kept: [image('c1'), image('c2'), image('c3')], omitted: 0 },
    ])
    expect(
      outgoingMessage(cards, '')?.message.cards?.map((entry) => [entry.images?.length ?? 0, entry.omittedImages]),
    ).toEqual([
      [0, 2],
      [1, 1],
      [3, undefined],
    ])
  })

  it('发出去以后，发送期间又填进来的话留着', () => {
    expect(textAfterSend('改小', '改小')).toBe('改小')
    expect(textAfterSend('改小\n换成 m02', '改小')).toBe('换成 m02')
    expect(textAfterSend('别的', '改小')).toBe('别的')
  })
})

describe('会话里显示成卡片的消息', () => {
  it('几张卡片各带自己的截图和选中信息', () => {
    const shot = { hash: 'h', mimeType: 'image/png', caption: null }
    expect(
      shownCards({
        type: 'user',
        text: '先改',
        cards: [
          { title: 't', text: 'x', pick: PICK, images: [shot] },
          { title: 'u', text: 'y', omittedImages: 2 },
        ],
      }),
    ).toEqual({
      cards: [
        { key: 'card-0', title: 't', text: 'x', pick: PICK, images: [shot], omittedImages: 0 },
        { key: 'card-1', title: 'u', text: 'y', pick: null, images: [], omittedImages: 2 },
      ],
      words: '先改',
    })
  })

  it('以前只带一张卡片的消息照样显示，截图和选中信息在消息上', () => {
    const shot = { hash: 'h', mimeType: 'image/png', caption: null }
    expect(
      shownCards({ type: 'user', text: '先改', card: { title: 't', text: 'x' }, pick: PICK, images: [shot] }),
    ).toEqual({
      cards: [{ key: 'card-0', title: 't', text: 'x', pick: PICK, images: [shot], omittedImages: 0 }],
      words: '先改',
    })
  })

  it('以前直接发出去的审片批注也收成卡片，标题是第一行', () => {
    const text = '审片批注：C8 选题（共 1 场）\n合成 Main'
    expect(shownCards({ type: 'user', text })).toEqual({
      cards: [{ key: 'card-0', title: '审片批注：C8 选题（共 1 场）', text, pick: null, images: [], omittedImages: 0 }],
      words: '',
    })
    expect(shownCards({ type: 'user', text: '把投流改小' })).toBeNull()
  })
})

it('引用来源从草稿到已发卡保留，老卡的交接标识和正文不能当位置', () => {
  const source = { window: 'storyboard', params: { panel: 'p3' } } as const
  const compose = { title: 'test', text: 'panel=p4', handoff: 'panel-p4' }
  const draft = handoffDraft({ ...compose, source }, 'first')
  const legacy = handoffDraft(compose, 'old')
  const sent = outgoingMessage([draft, legacy], '')
  expect(sent?.message.cards?.[0]?.source).toEqual(source)
  expect(sent?.message.cards?.[1]?.source).toBeUndefined()
  const shown = shownCards({ type: 'user', text: '', cards: [{ ...compose, source }, compose] })
  expect(shown?.cards.map((card) => card.source)).toEqual([source, undefined])
})

it('缩略图从草稿到已发卡保留，不算截图；旧卡没有就不带', () => {
  const preview = { icon: 'palette', thumb: '/plugins/styles/api/styles/sty_1/shown-cover?v=2' }
  const compose = { title: '风格 · 暗夜', text: '风格库里的风格「暗夜」', handoff: 'style-sty_1' }
  const draft = handoffDraft({ ...compose, preview }, 'first')
  const sent = outgoingMessage([draft, handoffDraft(compose, 'old')], '')
  expect(sent?.message.cards?.[0]?.preview).toEqual(preview)
  expect(sent?.message.cards?.[0]?.images).toBeUndefined()
  expect(sent?.message.cards?.[1]?.preview).toBeUndefined()
  const shown = shownCards({ type: 'user', text: '', cards: [{ ...compose, preview }, compose] })
  expect(shown?.cards.map((card) => card.preview)).toEqual([preview, undefined])
})

describe('填回输入框时带上素材卡片（0203）', () => {
  const base = { key: 'card-0', pick: null, images: [], omittedImages: 0 }
  it('有素材来源的、正文里有素材 ID 的旧卡片带回去，别的卡片不带', () => {
    const id = 'ast_01JD0000000000000000000001'
    expect(
      refillCards([
        { ...base, title: '新', text: '正文', source: { window: 'assets', params: { asset: id } } },
        { ...base, title: '旧', text: `- 素材 ID：${id}` },
        { ...base, title: '分镜', text: '第 3 个分镜', source: { window: 'storyboard', params: { panel: 'p3' } } },
      ]),
    ).toEqual([
      { title: '新', text: '正文', source: { window: 'assets', params: { asset: id } } },
      { title: '旧', text: `- 素材 ID：${id}` },
    ])
  })
})
