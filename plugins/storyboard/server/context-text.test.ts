import { describe, expect, it } from 'vitest'
import { diffSummary } from './context-text.ts'

const panel = (name: string, order = 0) => ({ name, order })

describe('撤销用的一句话总结', () => {
  it('只写种类和数目，名词带上分镜，不以插件名开头', () => {
    expect(
      diffSummary({
        'panel:a': { before: null, after: panel('新') },
        'panel:b': { before: null, after: panel('新二') },
        'panel:c': { before: panel('旧'), after: null },
        'shot:s1': { before: null, after: { lines: [] } },
        'shot:s2': { before: { motion: '一' }, after: { motion: '二' } },
        'build:d:remotion': { before: null, after: { version: 1 } },
        board: { before: { width: 1080 }, after: { width: 720 } },
      }),
    ).toBe('添加 2 条分镜，删除 1 条分镜，添加 1 个镜头，修改 1 个镜头，标记 1 个镜头已制作，修改画幅')
  })

  it('整份写出改的是文案、风格还是画幅', () => {
    expect(diffSummary({ board: { before: { script: '一' }, after: { script: '二' } } })).toBe('修改文案')
    expect(diffSummary({ board: { before: { style: 1, script: '一' }, after: { style: 2, script: '二' } } })).toBe(
      '修改整份的风格和文案',
    )
  })

  it('只换了顺序的那几条不算改；只剩顺序时写调了顺序', () => {
    expect(
      diffSummary({
        'panel:a': { before: panel('一', 0), after: panel('一', 1) },
        'panel:b': { before: panel('二', 1), after: panel('二改', 0) },
      }),
    ).toBe('修改 1 条分镜')
    expect(diffSummary({ board: { before: { order: 1 }, after: { order: 2 } } })).toBe('调整分镜顺序')
  })

  it('数不出种类时写改了分镜', () => {
    expect(diffSummary({})).toBe('修改分镜')
  })
})
