import { describe, expect, it } from 'vitest'
import { diffSummary, foldContext, lineDiff, unifiedDiff } from './text-diff.ts'

describe('两版文字的差别', () => {
  it('按行比，改了的一行标出改的字', () => {
    const lines = lineDiff('一\n短 1.4 秒。\n三\n', '一\n短 1.2 秒。\n三\n四\n') ?? []
    expect(lines.map((line) => [line.kind, line.text, line.before, line.after])).toEqual([
      ['same', '一', 1, 1],
      ['removed', '短 1.4 秒。', 2, null],
      ['added', '短 1.2 秒。', null, 2],
      ['same', '三', 3, 3],
      ['added', '四', null, 4],
    ])
    expect(lines[1]?.parts?.filter((part) => part.changed).map((part) => part.text)).toEqual(['4'])
    expect(lines[2]?.parts?.filter((part) => part.changed).map((part) => part.text)).toEqual(['2'])
    expect(lineDiff('完全不同的一行', '另一句话')?.[0]?.parts).toBeNull()
  })

  it('末尾没有换行的最后一行，后面接了新行也还是同一行', () => {
    expect(lineDiff('一\n- 二', '一\n- 二\n\n三')?.map((line) => [line.kind, line.text])).toEqual([
      ['same', '一'],
      ['same', '- 二'],
      ['added', ''],
      ['added', '三'],
    ])
  })

  it('离改动远的相同行折起来', () => {
    const before = Array.from({ length: 20 }, (_, at) => `第 ${at} 行`).join('\n')
    const after = before.replace('第 10 行', '第十行')
    const blocks = foldContext(lineDiff(before, after) ?? [])
    expect(blocks.map((block) => [block.kind, block.lines.length])).toEqual([
      ['fold', 7],
      ['lines', 8],
      ['fold', 6],
    ])
  })

  it('给助手的是统一格式的 diff', () => {
    expect(unifiedDiff('a.md', 'x\n', 'y\n', '第 1 版', '第 2 版')).toContain('--- a.md\t第 1 版\n+++ a.md\t第 2 版')
  })

  it('数删加的行和折起后显示几行', () => {
    const before = Array.from({ length: 20 }, (_, at) => `第 ${at} 行`).join('\n')
    const after = before.replace('第 10 行', '第十行')
    expect(diffSummary(lineDiff(before, after) ?? [])).toEqual({ removed: 1, added: 1, rows: 10 })
    expect(diffSummary(lineDiff('', '一\n二') ?? [])).toEqual({ removed: 0, added: 2, rows: 2 })
  })
})
