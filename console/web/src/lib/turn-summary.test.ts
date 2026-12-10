import { describe, expect, it } from 'vitest'
import { shortSummary, turnHeadline } from './turn-summary'

describe('插件那一句的短写法', () => {
  it('插件给的新写法原样用，没给时写改了插件名', () => {
    expect(shortSummary({ name: '分镜', summary: '加了 12 条分镜' })).toBe('加了 12 条分镜')
    expect(shortSummary({ name: '分镜', summary: null })).toBe('修改分镜')
  })

  it('以前逐条列出的写法按条目数出种类和数目', () => {
    const items = [
      '第 1 条分镜 flower_01「截图交给 AI 团队」（这一轮加的）',
      '第 2 条分镜 flower_02「七条内容背后的工作」（这一轮加的）',
      '第 3 条分镜 hub「旧」',
      '第 4 条分镜 gone「删的」（这一轮删的）',
      '第 2 条分镜 hub2「神经中枢」在 remotion 的标记（这一轮标的）',
      '整份的风格和画幅',
    ]
    expect(
      shortSummary({
        name: '分镜',
        summary: '分镜里的 第 1 条分镜 flower_01「截图交给 AI 团队」（这一轮加的）、…',
        items,
      }),
    ).toBe('添加 2 条分镜，修改 1 条分镜，删除 1 条分镜，标记 1 条分镜已制作，修改整份分镜的风格和画幅')
    expect(shortSummary({ name: '分镜', summary: '分镜里的 分镜的顺序', items: ['分镜的顺序'] })).toBe('调整分镜顺序')
  })

  it('条目截断了或没有条目时数不出，写改了插件名', () => {
    expect(shortSummary({ name: '分镜', summary: '分镜里的 A、B', items: ['第 1 条分镜 a「很长的名字…'] })).toBe(
      '修改分镜',
    )
    expect(shortSummary({ name: '分镜', summary: '分镜里的 A', items: ['A（这一轮加的）', '还有 3 项'] })).toBe(
      '修改分镜',
    )
    expect(shortSummary({ name: '分镜', summary: '分镜里的 A 开场、B' })).toBe('修改分镜')
  })

  it('上一版"分镜里加了 12 条"的写法换成名词带在数目后面', () => {
    expect(
      shortSummary({ name: '分镜', summary: '分镜里加了 16 条、改了 2 条，标了 1 条已做，改了整份的风格和画幅' }),
    ).toBe('添加 16 条分镜，修改 2 条分镜，标记 1 条分镜已制作，修改整份分镜的风格和画幅')
    expect(shortSummary({ name: '分镜', summary: '分镜里调了顺序' })).toBe('调整分镜顺序')
    expect(shortSummary({ name: '分镜', summary: '分镜里改了 hub1' })).toBe('修改分镜')
  })

  it('标题拼插件的短句和文件数，不写这一轮、不写插件名', () => {
    expect(turnHeadline(2, [{ name: '分镜', summary: '加了 12 条分镜' }])).toBe('加了 12 条分镜，修改 2 个文件')
    expect(turnHeadline(3, [])).toBe('修改 3 个文件')
    expect(turnHeadline(0, [{ name: '分镜', summary: null }])).toBe('修改分镜')
  })
})
