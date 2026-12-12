import { describe, expect, it } from 'vitest'
import { momentHandoff, momentTitle } from '@/editor/moment'
import { pickHandoff } from '@/pick/selection'
import { matchPanels, momentAt } from '@/timeline/panels'
import { elementName, elementRefs, frameLayers, parsePickReply, toCompositionBox } from './frame-pick'

const composition = { id: 'index.html', width: 1920, height: 1080, fps: 30, durationInFrames: 540 }
const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const element = (given: Record<string, unknown>) => ({
  tag: 'DIV',
  id: null,
  cls: null,
  name: null,
  composition: null,
  host: false,
  file: null,
  selector: null,
  before: 0,
  index: 0,
  rect: rect(0, 0, 10, 10),
  text: '',
  ...given,
})

const reply = parsePickReply({
  root: rect(0, 0, 960, 540),
  chain: [
    element({ tag: 'B', index: 0, rect: rect(100, 100, 50, 20), text: '深一层' }),
    element({ tag: 'SPAN', index: 1 }),
    element({ cls: 'card', selector: '.card', before: 2, index: 3, name: '第三张卡', file: 'cards.html' }),
    element({
      tag: 'SECTION',
      composition: 'ai_spread',
      host: true,
      file: 'cards.html',
      selector: '#ai_spread',
      id: 'ai_spread',
    }),
    element({ tag: 'MAIN', composition: 'main', id: 'root', selector: '#root' }),
  ],
})

describe('HyperFrames 点中的那一串', () => {
  it('收守卫的回话时核对格式，丢掉不对的', () => {
    expect(reply?.chain.map((entry) => entry.tag)).toEqual(['b', 'span', 'div', 'section', 'main'])
    expect(parsePickReply({ root: rect(0, 0, 1, 1), chain: [{ tag: 'div' }] })?.chain).toEqual([])
    expect(parsePickReply({ chain: [] })).toBeNull()
  })

  it('交给服务端的位置线索：文件、选择器、前面几个同名的、没选择器的往里数', () => {
    if (!reply) throw new Error('没解析出来')
    expect(elementRefs(reply.chain)).toEqual([
      { file: null, tag: 'b', selector: null, before: 0, anchor: 2, path: [1, 0] },
      { file: null, tag: 'span', selector: null, before: 0, anchor: 2, path: [1] },
      { file: 'cards.html', tag: 'div', selector: '.card', before: 2, anchor: 3, path: [3] },
      { file: null, tag: 'section', selector: '#ai_spread', before: 0, anchor: 4, path: [0] },
      { file: null, tag: 'main', selector: '#root', before: 0, anchor: null, path: [] },
    ])
  })

  it('名字、框换到合成的像素、所在的合成从里到外', () => {
    if (!reply) throw new Error('没解析出来')
    const at = { file: 'video/cards.html', line: 4, column: 3 }
    const layers = frameLayers(reply, [null, null, at, null, null], composition)
    expect(layers.map((layer) => layer.name)).toEqual([
      '<b>',
      '<span>',
      '<div.card>',
      '<section#ai_spread>',
      '<main#root>',
    ])
    expect(layers[0]?.box).toEqual({ x: 200, y: 200, width: 100, height: 40 })
    expect(layers[0]?.text).toBe('深一层')
    expect(layers[2]?.label).toBe('第三张卡')
    expect(layers[2]?.at).toEqual(at)
    expect(layers[0]?.components.map((component) => component.name)).toEqual(['合成 ai_spread', '合成 main'])
    expect(elementName({ tag: 'div', id: null, cls: null, composition: 'outro' })).toBe('<div> 合成 outro')
    expect(toCompositionBox(rect(-50, 0, 100, 10), rect(0, 0, 1920, 1080), composition)).toEqual({
      x: 0,
      y: 0,
      width: 50,
      height: 10,
    })
  })
})

describe('交给助手的卡片带第几个镜头和时间点', () => {
  const panels = matchPanels([{ code: 'ai_spread', from: 270, to: 360, note: null }], {
    panels: [
      { id: 'p1', name: '开场', voiceover: '', visual: '' },
      { id: 'p2', name: '查资料', voiceover: '', visual: '' },
    ],
    shots: [{ id: 'ai_spread', number: 5, lines: [], voiceover: '', panels: ['p2'], seconds: null }],
    motions: [],
    shotsProblem: null,
  })
  const moment = momentAt(panels, 300, 30)

  it('点中一处的卡片：标题后面写镜头，说明里写所在和时间', () => {
    const pick = {
      composition,
      frame: 300,
      target: { kind: 'element' as const, name: '<div.card>', at: null },
      components: [],
      text: null,
      box: null,
    }
    const params = pickHandoff({ name: '<div.card>', label: null, text: 'Notion AI' }, ' 慢一点 ', pick, null, moment)
    expect(params.title).toBe('选中 · <div.card>「Notion AI」 · 第 5 个镜头')
    expect(params.text).toBe(
      [
        '选中 · <div.card>「Notion AI」 · 第 5 个镜头',
        '所在：第 5 个镜头（镜头 ID ai_spread，第 2 条 查资料）',
        '时间：0:10.00（第 300 帧）',
      ].join('\n'),
    )
    expect(params.draft).toBe('慢一点')
  })

  it('添加批注：没点中也带时间点、镜头和截图', () => {
    expect(momentTitle(moment, 30)).toBe('此刻 · 第 5 个镜头 · 0:10.00')
    const image = { data: 'abc', mimeType: 'image/jpeg' as const }
    const params = momentHandoff(moment, composition, '节奏太平', image)
    expect(params.title).toBe('此刻 · 第 5 个镜头 · 0:10.00')
    expect(params.text).toContain('所在：第 5 个镜头（镜头 ID ai_spread，第 2 条 查资料）')
    expect(params.text).toContain('合成：index.html')
    expect(params.images).toEqual([image])
    expect(params.draft).toBe('节奏太平')
    expect(momentHandoff(momentAt([], 0, 30), composition, 'x', null).text).toContain('截图没截出来')
  })
})
