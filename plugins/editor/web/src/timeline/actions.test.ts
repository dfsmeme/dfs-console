import { describe, expect, it } from 'vitest'
import { clipHandoff, clipPhrases, describeReference, insertPhrase, loopsText } from './actions'
import { matchPanels } from './panels'
import type { ReferenceContext } from './references'

const brief = (id: string, name: string) => ({ id, name, voiceover: '', visual: '' })

const tap: ReferenceContext = {
  kind: 'audio',
  sound: false,
  path: 'intro/fx/tap.wav',
  at: { file: 'remotion/src/intro/sound.tsx', line: 136, column: 11 },
  outerAt: { file: 'remotion/src/intro/sound.tsx', line: 135, column: 9 },
  from: 796,
  to: 856,
  fps: 30,
  fileFrom: 0,
  fileTo: 2,
  fileHold: 0,
  loops: null,
  panels: matchPanels([{ code: 'A3', from: 700, to: 900, note: null }], {
    panels: [brief('A3', '一个人跑完')],
    shots: [],
    motions: [],
    shotsProblem: null,
  }),
  occurrence: null,
  others: 0,
  asset: null,
  filesIn: 'public',
}

const header = [
  '剪辑时间线上选中的这段音频：',
  '- 文件：public 里的 intro/fx/tap.wav',
  '- 代码位置：remotion/src/intro/sound.tsx:136，外层的 <Sequence> 在 remotion/src/intro/sound.tsx:135',
  '- 在片子里：26.53 – 28.53 秒（第 796–855 帧，共 2 秒）',
  '- 所在的分镜：第 1 条 一个人跑完（A3）',
  '- 用的是文件的 0.00 – 2.00 秒',
]

describe('交给助手的话：先写清是哪一段', () => {
  it('文件、代码位置、起止、所在的分镜、用了文件的哪一段', () => {
    expect(describeReference(tap)).toEqual(header)
  })

  it('视频里的声音、认不出代码位置、同一行挂了几次、跨几条分镜、循环', () => {
    const lines = describeReference({
      ...tap,
      kind: 'video',
      sound: true,
      path: 'intro/film.mp4',
      at: null,
      outerAt: null,
      occurrence: { index: 2, total: 5 },
      loops: 1.5,
      panels: matchPanels(
        [
          { code: 'F', from: 0, to: 10, note: null },
          { code: 'G', from: 10, to: 20, note: null },
        ],
        { panels: [brief('F', '成片')], shots: [], motions: [], shotsProblem: null },
      ),
    })
    expect(lines[0]).toBe('剪辑时间线上选中的这段视频里的声音：')
    expect(lines).toContain('- 代码位置：没认出来，按文件名在代码里找')
    expect(lines).toContain(
      '- 这一行在片子里挂了 5 次，这是第 2 次（多半在循环或公用的组件里，文件和起止可能来自传给它的数据）',
    )
    expect(lines).toContain('- 所在的分镜：第 1 条 成片（F） 至 G（不在分镜中）（2 段）')
    expect(lines).toContain('- 用的是文件的 0.00 – 2.00 秒，循环 1.50 次')
    expect(describeReference({ ...tap, kind: 'video', fileHold: 0.8 })).toContain(
      '- 用的是文件的 0.00 – 2.00 秒（放到文件结尾），之后定格 0.80 秒（停在文件最后一帧）',
    )
  })

  it('循环次数是整数就写整数，不是整数保留两位', () => {
    expect(loopsText(14.605263157894736)).toBe('14.61')
    expect(loopsText(1.5)).toBe('1.50')
    expect(loopsText(3)).toBe('3')
    expect(loopsText(2.9999999)).toBe('3')
  })

  it('来自素材库的文件带上素材 ID', () => {
    const lines = describeReference({
      ...tap,
      kind: 'video',
      path: 'assets/r01.mov',
      asset: {
        id: 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9',
        name: 'r01.mov',
        path: 'remotion/public/assets/r01.mov',
        manifest: 'remotion/src/assets.json',
      },
    })
    expect(lines).toContain(
      '- 素材库：素材「r01.mov」（素材 ID ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9），素材清单 remotion/src/assets.json 里放在 remotion/public/assets/r01.mov；换文件按素材 ID 来（add_asset）',
    )
    expect(lines.some((line) => line.includes('切片'))).toBe(false)
  })
})

describe('交给助手的卡片：这一块是哪一块，负责人的话照原样', () => {
  it('标题写种类、文件名和在片子里的起止，卡片全文写清这一块，负责人的话放进输入框', () => {
    const handoff = clipHandoff({ ...tap, path: 'intro/film.mp4' }, '  提前 0.5 秒，调小一点\n换成 m03  ')
    expect(handoff.title).toBe('音频 · film.mp4 · 26.53–28.53 秒')
    const lines = handoff.text.split('\n')
    expect(lines[0]).toBe('[负责人在剪辑的时间线上选中了这一块，写了要怎么改，见负责人的话]')
    expect(lines.slice(1, 1 + header.length)).toEqual(
      header.map((line) => line.replace('intro/fx/tap.wav', 'intro/film.mp4')),
    )
    expect(handoff.text).toContain('find_assets')
    expect(lines.at(-1)).toBe('- 负责人没说别处的，只改这一处')
    expect(handoff.draft).toBe('提前 0.5 秒，调小一点\n换成 m03')
  })

  it('同一行挂了几次、同一个文件别处也在用时，写明没说的不动', () => {
    const handoff = clipHandoff({ ...tap, occurrence: { index: 3, total: 4 }, others: 5 }, '删掉这段')
    expect(handoff.text.split('\n').at(-1)).toBe(
      '- 负责人没说别处的，只改这一处，同一行挂上的另外 3 次不动，同一个文件在片子里的另外 5 处引用不动',
    )
  })

  it('HyperFrames 工程：文件写明在哪个工程目录里，代码位置是工程里的 HTML；视频的声音写明', () => {
    const frame = {
      ...tap,
      kind: 'video' as const,
      sound: true,
      filesIn: 'HyperFrames 工程 video/',
      at: { file: 'video/index.html', line: 12, column: 5 },
      outerAt: null,
    }
    const handoff = clipHandoff(frame, '调大一点')
    expect(handoff.title).toBe('视频声音 · tap.wav · 26.53–28.53 秒')
    expect(handoff.text).toContain('- 文件：HyperFrames 工程 video/ 里的 intro/fx/tap.wav')
    expect(handoff.text).toContain('- 代码位置：video/index.html:12')
  })
})

describe('快捷短语只往框里插字', () => {
  it('有这六个', () => {
    expect(clipPhrases()).toEqual(['提前 0.5 秒', '推后 0.5 秒', '音量调小一点', '音量调大一点', '删除这段', '换成……'])
  })

  it('插在光标处，前面有字时用逗号隔开，光标停在插进去的字后面', () => {
    expect(insertPhrase('', 0, 0, '调小一点')).toEqual({ text: '调小一点', caret: 4 })
    expect(insertPhrase('开头', 2, 2, '提前 0.5 秒')).toEqual({ text: '开头，提前 0.5 秒', caret: 11 })
    expect(insertPhrase('开头，', 3, 3, '删掉这段')).toEqual({ text: '开头，删掉这段', caret: 7 })
    expect(insertPhrase('ab', 1, 1, '调大一点')).toEqual({ text: 'a，调大一点b', caret: 6 })
    expect(insertPhrase('选中的字', 0, 4, '调大一点')).toEqual({ text: '调大一点', caret: 4 })
  })

  it('"换成……"插的是"换成"，后面由负责人接着写', () => {
    expect(insertPhrase('调小一点。', 5, 5, '换成……')).toEqual({ text: '调小一点。换成', caret: 7 })
  })
})
